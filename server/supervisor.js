/*
 * Cally supervisor: runs the Cally server and keeps it up to date with GitHub.
 *
 * Every few minutes it asks GitHub for the latest commit of the repository. When
 * there is a new one it downloads the code into DATA_DIR/app/<sha>, checks it,
 * and restarts the server on the new code. Screens reload by themselves when
 * they see the new version. If new code crashes right after starting, the
 * supervisor goes back to the code built into the image and skips that commit.
 *
 * Only the app code (server/ and public/) is updated this way. Changes to the
 * Dockerfile or to this file need a new image (bump the Umbrel app version).
 *
 * Env:
 *   AUTO_UPDATE=false              turn updating off entirely
 *   UPDATE_REPO=owner/name         default viberific/Cally
 *   UPDATE_BRANCH=branch           default: the repository's default branch
 *   UPDATE_INTERVAL_SECONDS=300
 */
'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { promisify } = require('util');
const execFileP = promisify(execFile);

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const APP_ROOT = path.join(DATA_DIR, 'app');
const CURRENT_FILE = path.join(APP_ROOT, 'current.json');
const STATUS_FILE = path.join(APP_ROOT, 'status.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const BUNDLED = { sha: process.env.BUILD_SHA || 'bundled', dir: path.resolve(__dirname, '..') };
const REPO = process.env.UPDATE_REPO || 'viberific/Cally';
const BRANCH = process.env.UPDATE_BRANCH || 'HEAD';
const INTERVAL = Math.max(60, Number(process.env.UPDATE_INTERVAL_SECONDS) || 300) * 1000;
const ENABLED = process.env.AUTO_UPDATE !== 'false';
const SHA = /^[0-9a-f]{40}$/;

const log = (...a) => console.log('[updater]', ...a);
fs.mkdirSync(APP_ROOT, { recursive: true });

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
function writeJSON(f, v) { const t = `${f}.tmp`; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); }
const isApp = (dir) => fs.existsSync(path.join(dir, 'server', 'server.js')) && fs.existsSync(path.join(dir, 'public', 'index.html'));

const status = {
  enabled: ENABLED, repo: REPO, branch: BRANCH === 'HEAD' ? 'default branch' : BRANCH,
  bundled: BUNDLED.sha, current: null, currentDate: null,
  latest: null, latestDate: null, latestMessage: null,
  lastCheck: null, lastUpdate: null, lastError: null, bad: [],
  ...(readJSON(STATUS_FILE) || {}),
};
status.enabled = ENABLED;

let current = BUNDLED;
const saved = readJSON(CURRENT_FILE);
if (saved && SHA.test(saved.sha) && saved.sha !== BUNDLED.sha && !status.bad.includes(saved.sha) && isApp(path.join(APP_ROOT, saved.sha))) {
  current = { sha: saved.sha, dir: path.join(APP_ROOT, saved.sha), date: saved.date };
}
function setCurrent(c) {
  current = c;
  status.current = c.sha;
  status.currentDate = c.date || null;
  if (c === BUNDLED) { try { fs.unlinkSync(CURRENT_FILE); } catch { /* none */ } }
  else writeJSON(CURRENT_FILE, { sha: c.sha, date: c.date || null });
  writeStatus();
}
function writeStatus() { try { writeJSON(STATUS_FILE, status); } catch (e) { log('could not write status', e.message); } }
setCurrent(current);

/* ---------- child process ---------- */
let child = null, startedAt = 0, stopping = false, crashes = 0;

function start() {
  startedAt = Date.now();
  log(`starting server ${current.sha.slice(0, 7)}${current === BUNDLED ? ' (built in)' : ''}`);
  child = spawn(process.execPath, [path.join(current.dir, 'server', 'server.js')], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, APP_VERSION: current.sha, DATA_DIR },
  });
  child.on('message', (m) => { if (m && m.type === 'check') check(true); });
  child.on('exit', onExit);
}

function onExit(code, signal) {
  child = null;
  if (stopping) return;
  const quick = Date.now() - startedAt < 20000;
  if (quick && current !== BUNDLED) {
    log(`server ${current.sha.slice(0, 7)} crashed on startup; going back to the built-in version`);
    status.bad = [...new Set([...status.bad, current.sha])].slice(-20);
    status.lastError = `Version ${current.sha.slice(0, 7)} failed to start, so Cally went back to the built-in version.`;
    setCurrent(BUNDLED);
  }
  crashes = quick ? crashes + 1 : 0;
  const delay = Math.min(30000, 1000 * 2 ** Math.min(crashes, 5));
  log(`server exited (${signal || code}); restarting in ${delay / 1000}s`);
  setTimeout(start, delay);
}

function restart() {
  if (!child) return start();
  const c = child;
  c.removeListener('exit', onExit);
  c.once('exit', () => { child = null; start(); });
  c.kill('SIGTERM');
  setTimeout(() => { try { c.kill('SIGKILL'); } catch { /* gone */ } }, 5000).unref();
}

/* ---------- updating ---------- */
let checking = false, etag = null;

function autoUpdateSetting() {
  const s = readJSON(STATE_FILE);
  return !(s && s.data && s.data.settings && s.data.settings.autoUpdate === false);
}

async function download(sha) {
  const final = path.join(APP_ROOT, sha);
  if (isApp(final)) return final;
  const tmpDir = path.join(APP_ROOT, `tmp-${sha}`);
  const tarball = path.join(APP_ROOT, `${sha}.tar.gz`);
  try {
    const r = await fetch(`https://codeload.github.com/${REPO}/tar.gz/${sha}`, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`Download failed (${r.status})`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 100 * 1024 * 1024) throw new Error('Download is unexpectedly large');
    await fsp.writeFile(tarball, buf);
    await fsp.rm(tmpDir, { recursive: true, force: true });
    await fsp.mkdir(tmpDir, { recursive: true });
    await execFileP('tar', ['-xzf', tarball, '-C', tmpDir]);
    const [top] = await fsp.readdir(tmpDir);
    const src = path.join(tmpDir, top || '');
    if (!top || !isApp(src)) throw new Error('Downloaded code is missing server/server.js or public/index.html');
    // Refuse code with syntax errors before switching to it.
    const files = [
      ...(await fsp.readdir(path.join(src, 'server'))).filter((f) => f.endsWith('.js')).map((f) => path.join(src, 'server', f)),
      ...(await fsp.readdir(path.join(src, 'public', 'js'))).filter((f) => f.endsWith('.js')).map((f) => path.join(src, 'public', 'js', f)),
    ];
    for (const f of files) {
      try { await execFileP(process.execPath, ['--check', f]); }
      catch (e) { throw new Error(`Syntax error in ${path.relative(src, f)}`); }
    }
    await fsp.rm(final, { recursive: true, force: true });
    await fsp.rename(src, final);
    return final;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(tarball, { force: true }).catch(() => {});
  }
}

async function cleanup() {
  for (const f of await fsp.readdir(APP_ROOT)) {
    if (SHA.test(f) && f !== current.sha) await fsp.rm(path.join(APP_ROOT, f), { recursive: true, force: true }).catch(() => {});
  }
}

async function check(manual = false) {
  if (checking || !ENABLED) return;
  if (!manual && !autoUpdateSetting()) return;
  checking = true;
  status.lastCheck = new Date().toISOString();
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'cally-updater', ...(etag && !manual ? { 'If-None-Match': etag } : {}) },
      signal: AbortSignal.timeout(20000),
    });
    if (r.status === 304) { status.lastError = null; return; }
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub rate limit reached; will try again later' : `GitHub answered ${r.status}`);
    const j = await r.json();
    const sha = j.sha;
    if (!SHA.test(sha)) throw new Error('Unexpected answer from GitHub');
    status.latest = sha;
    status.latestDate = j.commit && j.commit.committer && j.commit.committer.date;
    status.latestMessage = ((j.commit && j.commit.message) || '').split('\n')[0].slice(0, 140);

    if (sha !== current.sha && !status.bad.includes(sha)) {
      if (sha === BUNDLED.sha) setCurrent(BUNDLED);
      else {
        log(`new version ${sha.slice(0, 7)}: ${status.latestMessage}`);
        const dir = await download(sha);
        setCurrent({ sha, dir, date: status.latestDate });
      }
      status.lastUpdate = new Date().toISOString();
      restart();
      cleanup().catch(() => {});
    }
    status.lastError = null;
    etag = r.headers.get('etag');
  } catch (e) {
    const code = e.cause && e.cause.code;
    status.lastError = e.message === 'fetch failed' || e.name === 'TimeoutError'
      ? `Couldn't reach GitHub${code ? ` (${code})` : ''}. Is the Umbrel online?`
      : e.message;
    log('check failed:', status.lastError);
  } finally {
    checking = false;
    writeStatus();
  }
}

/* ---------- boot ---------- */
start();
if (ENABLED) {
  log(`watching github.com/${REPO} (${status.branch}) every ${INTERVAL / 1000}s`);
  setTimeout(() => check(), 15000);
  setInterval(() => check(), INTERVAL);
} else {
  log('automatic updates are off (AUTO_UPDATE=false)');
}

const shutdown = () => {
  stopping = true;
  if (!child) process.exit(0);
  child.once('exit', () => process.exit(0));
  child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
