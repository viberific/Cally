/*
 * Import a recipe from a web page. Almost every recipe site embeds the recipe as
 * schema.org/Recipe JSON-LD (it's what search engines read), so we parse that.
 */
'use strict';

// Identify honestly. Some sites block automated requests; the app then offers "Paste recipe text".
const UA = 'Mozilla/5.0 (compatible; Cally/1.0; self-hosted recipe importer; +https://github.com/viberific/Cally)';
const MAX_PAGE_BYTES = 8 * 1024 * 1024;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };

function clean(s) {
  if (s == null) return '';
  return String(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function typesOf(n) { return arr(n && n['@type']).map((t) => String(t).toLowerCase()); }

function findRecipeNode(node, depth = 0) {
  if (!node || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipeNode(n, depth + 1); if (r) return r; }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (typesOf(node).includes('recipe')) return node;
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    if (node[k]) { const r = findRecipeNode(node[k], depth + 1); if (r) return r; }
  }
  return null;
}

function findRecipe(html) {
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let txt = m[1].trim().replace(/^<!--/, '').replace(/-->$/, '');
    let json;
    try { json = JSON.parse(txt); } catch {
      try { json = JSON.parse(txt.replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    }
    const r = findRecipeNode(json);
    if (r) return r;
  }
  return null;
}

function minutes(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:\d+(?:\.\d+)?S)?)?$/i);
  if (!m) return null;
  const total = (Number(m[1]) || 0) * 1440 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
  return total > 0 ? Math.round(total) : null;
}

function servings(y) {
  for (const v of arr(y)) {
    const n = parseInt(String(v).match(/\d+/)?.[0], 10);
    if (n > 0 && n < 1000) return n;
  }
  return null;
}

function steps(instr) {
  const out = [];
  const walk = (n) => {
    if (n == null) return;
    if (typeof n === 'string') {
      // Some sites put all steps in one string, as HTML list items or lines.
      const parts = /<li/i.test(n) ? n.split(/<\/li>/i) : n.split(/\n+/);
      parts.map(clean).filter(Boolean).forEach((p) => out.push(p));
      return;
    }
    if (Array.isArray(n)) return n.forEach(walk);
    const t = typesOf(n);
    if (t.includes('howtosection')) {
      if (n.name) out.push(`## ${clean(n.name)}`);
      return walk(n.itemListElement);
    }
    if (n.itemListElement) return walk(n.itemListElement);
    const text = clean(n.text || n.name || n.description);
    if (text) out.push(text);
  };
  walk(instr);
  return out;
}

function imageUrl(img, base) {
  for (const v of arr(img)) {
    const u = typeof v === 'string' ? v : v && (v.url || v.contentUrl || v['@id']);
    if (u) { try { return new URL(u, base).href; } catch { /* next */ } }
  }
  return null;
}

function tags(rec) {
  const raw = [...arr(rec.recipeCategory), ...arr(rec.recipeCuisine)];
  for (const k of arr(rec.keywords)) raw.push(...String(k).split(','));
  const seen = new Set(), out = [];
  for (const t of raw.map(clean)) {
    const key = t.toLowerCase();
    if (!t || t.length > 24 || seen.has(key)) continue;
    seen.add(key); out.push(t);
    if (out.length >= 6) break;
  }
  return out;
}

function mapRecipe(rec, url) {
  const prep = minutes(rec.prepTime), cook = minutes(rec.cookTime), total = minutes(rec.totalTime);
  return {
    title: clean(rec.name) || 'Untitled recipe',
    servings: servings(rec.recipeYield),
    prepMins: prep,
    cookMins: cook ?? (total && prep ? Math.max(0, total - prep) || null : total),
    tags: tags(rec),
    ingredients: arr(rec.recipeIngredient || rec.ingredients).map(clean).filter(Boolean),
    steps: steps(rec.recipeInstructions),
    notes: clean(rec.description).slice(0, 2000),
    sourceUrl: url,
    imageUrl: imageUrl(rec.image || rec.thumbnailUrl, url),
  };
}

async function readLimited(res, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('That page is too large'), { status: 413 });
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

async function fetchUrl(url, accept, limit) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });
  if ([401, 402, 403, 429].includes(res.status)) {
    throw Object.assign(new Error('That website blocks automatic importing. Copy the recipe from your browser and use “Paste recipe text” instead.'), { status: 502, blocked: true });
  }
  if (!res.ok) throw Object.assign(new Error(`The website answered with an error (${res.status})`), { status: 502 });
  return readLimited(res, limit);
}

/* Returns a recipe object plus `image` (a Buffer) when the page has a photo. */
async function importRecipe(target) {
  let u;
  try { u = new URL(String(target).trim()); } catch { throw Object.assign(new Error("That doesn't look like a web address"), { status: 400 }); }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Only http(s) links can be imported'), { status: 400 });

  let html;
  try { html = (await fetchUrl(u.href, 'text/html,application/xhtml+xml', MAX_PAGE_BYTES)).toString('utf8'); }
  catch (e) { if (e.status) throw e; throw Object.assign(new Error(`Couldn't reach that website (${e.cause?.code || e.message})`), { status: 502 }); }

  const node = findRecipe(html);
  if (!node) throw Object.assign(new Error("Couldn't find a recipe on that page. You can still type it in."), { status: 422 });
  const recipe = mapRecipe(node, u.href);

  if (recipe.imageUrl) {
    try { recipe.image = await fetchUrl(recipe.imageUrl, 'image/*', 12 * 1024 * 1024); } catch { /* recipe without photo */ }
  }
  delete recipe.imageUrl;
  return recipe;
}

module.exports = { importRecipe, findRecipe, mapRecipe, minutes, clean };
