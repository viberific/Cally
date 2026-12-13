/*
 * Cally server: serves the web app and stores the family's data on disk so that
 * every screen (wall display, phones, laptops) shares one calendar.
 *
 * No dependencies. Config via env:
 *   PORT      (default 3000)
 *   DATA_DIR  (default ./data)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { importRecipe } = require('./recipe-import');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const IMAGE_DIR = path.join(DATA_DIR, 'images'); // recipe pictures
const UPDATE_STATUS_FILE = path.join(DATA_DIR, 'app', 'status.json');
const APP_VERSION = process.env.APP_VERSION || 'dev';
const MAX_STATE_BYTES = 10 * 1024 * 1024;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
};

/* ---------- state ---------- */
let doc = { version: 0, data: null, updatedAt: null };

function loadState() {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  try {
    doc = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    console.log(`Loaded state v${doc.version} from ${STATE_FILE}`);
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('Could not read state file, starting empty:', e.message);
  }
}

// Serialize writes so concurrent requests can't interleave.
let writeChain = Promise.resolve();
function persist() {
  const snapshot = JSON.stringify(doc);
  writeChain = writeChain.then(async () => {
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, snapshot);
    await fsp.rename(tmp, STATE_FILE); // atomic replace
  }).catch((e) => console.error('Failed to save state:', e));
  return writeChain;
}

/* ---------- live updates (Server-Sent Events) ---------- */
const clients = new Set();
function broadcast(event, payload) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

/* ---------- helpers ---------- */
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf ? 'application/octet-stream' : typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const PHOTO_ID = /^[a-z0-9-]{8,64}$/;
const newId = () => `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;

/* ---------- recipe images (any common web format) ---------- */
const IMG_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (b.toString('ascii', 4, 12) === 'ftypavif') return 'avif';
  return null;
}
async function saveImage(buf) {
  const ext = sniff(buf);
  if (!ext) throw Object.assign(new Error('Unsupported image type'), { status: 415 });
  const id = newId();
  await fsp.writeFile(path.join(IMAGE_DIR, `${id}.${ext}`), buf);
  return id;
}
async function findImage(id) {
  for (const ext of Object.keys(IMG_TYPES)) {
    const f = path.join(IMAGE_DIR, `${id}.${ext}`);
    try { await fsp.access(f); return { file: f, type: IMG_TYPES[ext] }; } catch { /* next */ }
  }
  return null;
}
// Remove recipe images nothing refers to any more (e.g. an import that was cancelled).
async function collectImageGarbage() {
  try {
    const text = JSON.stringify(doc.data || {});
    for (const f of await fsp.readdir(IMAGE_DIR)) {
      const id = f.replace(/\.[a-z]+$/, '');
      const full = path.join(IMAGE_DIR, f);
      if (text.includes(id)) continue;
      if (Date.now() - (await fsp.stat(full)).mtimeMs > 24 * 3600 * 1000) await fsp.unlink(full);
    }
  } catch (e) { console.error('Image cleanup failed:', e.message); }
}
setInterval(collectImageGarbage, 6 * 3600 * 1000).unref();

/* ---------- API ---------- */
async function api(req, res, url) {
  const p = url.pathname;

  if (p === '/api/health') return send(res, 200, { ok: true, version: doc.version, appVersion: APP_VERSION });

  if (p === '/api/version' && req.method === 'GET') {
    let update = null;
    try { update = JSON.parse(await fsp.readFile(UPDATE_STATUS_FILE, 'utf8')); } catch { /* not supervised */ }
    return send(res, 200, { appVersion: APP_VERSION, supervised: typeof process.send === 'function', update });
  }

  if (p === '/api/update/check' && req.method === 'POST') {
    if (typeof process.send !== 'function') return send(res, 501, { error: 'Automatic updates only run inside the Cally container' });
    process.send({ type: 'check' });
    return send(res, 202, { ok: true });
  }

  if (p === '/api/recipes/import' && req.method === 'POST') {
    const { url: target } = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8') || '{}');
    const recipe = await importRecipe(target);
    if (recipe.image) {
      try { recipe.imageId = await saveImage(recipe.image); } catch { /* unsupported format: skip photo */ }
      delete recipe.image;
    }
    return send(res, 200, recipe);
  }

  if (p === '/api/images' && req.method === 'POST') {
    const id = await saveImage(await readBody(req, MAX_PHOTO_BYTES));
    return send(res, 201, { id });
  }

  const im = p.match(/^\/api\/images\/([^/]+)$/);
  if (im) {
    if (!PHOTO_ID.test(im[1])) return send(res, 400, { error: 'Bad id' });
    const found = await findImage(im[1]);
    if (req.method === 'GET') {
      if (!found) return send(res, 404, { error: 'Not found' });
      return send(res, 200, await fsp.readFile(found.file), { 'Content-Type': found.type, 'Cache-Control': 'public, max-age=31536000, immutable' });
    }
    if (req.method === 'DELETE') {
      if (found) await fsp.unlink(found.file).catch(() => {});
      return send(res, 200, { ok: true });
    }
  }

  if (p === '/api/state' && req.method === 'GET') return send(res, 200, doc);

  if (p === '/api/state' && req.method === 'PUT') {
    const body = JSON.parse((await readBody(req, MAX_STATE_BYTES)).toString('utf8'));
    if (!body || typeof body.data !== 'object' || body.data === null) return send(res, 400, { error: 'Missing data' });
    if (!Array.isArray(body.data.events) || !Array.isArray(body.data.members)) return send(res, 400, { error: 'Invalid data' });
    doc = { version: doc.version + 1, data: body.data, updatedAt: new Date().toISOString() };
    await persist();
    broadcast('state', { version: doc.version, by: body.clientId || null });
    return send(res, 200, { version: doc.version });
  }

  if (p === '/api/events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`event: hello\ndata: ${JSON.stringify({ version: doc.version, appVersion: APP_VERSION })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (p === '/api/photos' && req.method === 'GET') {
    const files = (await fsp.readdir(PHOTO_DIR)).filter((f) => f.endsWith('.jpg'));
    const list = await Promise.all(files.map(async (f) => ({ id: f.slice(0, -4), added: (await fsp.stat(path.join(PHOTO_DIR, f))).mtimeMs })));
    list.sort((a, b) => a.added - b.added);
    return send(res, 200, list);
  }

  if (p === '/api/photos' && req.method === 'POST') {
    const buf = await readBody(req, MAX_PHOTO_BYTES);
    // Only accept JPEG (the client re-encodes every photo to JPEG before upload).
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return send(res, 415, { error: 'Expected a JPEG image' });
    const id = newId();
    await fsp.writeFile(path.join(PHOTO_DIR, `${id}.jpg`), buf);
    broadcast('photos', {});
    return send(res, 201, { id });
  }

  if (p === '/api/photos' && req.method === 'DELETE') {
    for (const f of await fsp.readdir(PHOTO_DIR)) if (f.endsWith('.jpg')) await fsp.unlink(path.join(PHOTO_DIR, f));
    broadcast('photos', {});
    return send(res, 200, { ok: true });
  }

  const m = p.match(/^\/api\/photos\/([^/]+)$/);
  if (m) {
    const id = m[1];
    if (!PHOTO_ID.test(id)) return send(res, 400, { error: 'Bad id' });
    const file = path.join(PHOTO_DIR, `${id}.jpg`);
    if (req.method === 'GET') {
      try {
        const buf = await fsp.readFile(file);
        return send(res, 200, buf, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' });
      } catch { return send(res, 404, { error: 'Not found' }); }
    }
    if (req.method === 'DELETE') {
      await fsp.unlink(file).catch(() => {});
      broadcast('photos', {});
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: 'Not found' });
}

/* ---------- static files ---------- */
async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  try {
    const buf = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch {
    send(res, 404, 'Not found');
  }
}

/* ---------- boot ---------- */
loadState();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else await serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: e.message });
    if (!e.status && !(e instanceof SyntaxError)) console.error(e);
  }
});
server.listen(PORT, () => console.log(`Cally ${APP_VERSION.slice(0, 7)} listening on :${PORT}, data in ${DATA_DIR}`));
setTimeout(collectImageGarbage, 60 * 1000).unref();

const shutdown = () => { server.close(); writeChain.finally(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
