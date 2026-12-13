/* Recipes: a shared recipe box, web import, meal-plan + grocery integration, cook mode. */
(function () {
  let C; // shared helpers from app.js (set by init)
  const view = { id: null, query: '', tag: 'all', servings: {} };

  /* ---------- quantities: scale "1 1/2 cups" by a factor ---------- */
  const UNI = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅕': 1 / 5 };
  const U = '½⅓⅔¼¾⅛⅜⅝⅞⅕';
  const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+\\s*[${U}]|\\d+|[${U}])`;
  const QTY = new RegExp(`^(\\s*)(${NUM})(?:(\\s*(?:-|–|to)\\s*)(${NUM}))?`);

  function parseNum(t) {
    t = t.trim();
    let m;
    if ((m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
    if ((m = t.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
    if ((m = t.match(new RegExp(`^(\\d+)\\s*([${U}])$`)))) return +m[1] + UNI[m[2]];
    if (UNI[t] !== undefined) return UNI[t];
    return parseFloat(t);
  }
  function fmt(n) {
    if (!isFinite(n)) return '';
    if (n >= 10) return String(Math.round(n));
    const whole = Math.floor(n), frac = n - whole;
    const opts = [[0, ''], [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4'], [1, '']];
    let best = opts[0];
    for (const o of opts) if (Math.abs(o[0] - frac) < Math.abs(best[0] - frac)) best = o;
    if (Math.abs(best[0] - frac) > 0.06) return String(Math.round(n * 10) / 10);
    const w = best[0] === 1 ? whole + 1 : whole;
    if (!best[1]) return String(w);
    return w ? `${w} ${best[1]}` : best[1];
  }
  function scaleLine(line, f) {
    if (!f || Math.abs(f - 1) < 1e-9) return line;
    return line.replace(QTY, (m, lead, a, sep, b) => lead + fmt(parseNum(a) * f) + (b ? `${sep}${fmt(parseNum(b) * f)}` : ''));
  }

  /* ---------- "paste recipe text": sort copied text into ingredients and steps ---------- */
  function durationIn(text, label) {
    const m = text.match(new RegExp(`${label}[^:\\n]*?:?\\s*((?:\\d+\\s*(?:hours?|hrs?|h|minutes?|mins?|m)\\b\\s*)+)`, 'i'));
    if (!m) return null;
    let total = 0;
    m[1].replace(/(\d+)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/gi, (_, n, u) => { total += /^h/i.test(u) ? n * 60 : Number(n); });
    return total || null;
  }
  function parseRecipeText(text) {
    const raw = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
    const lines = raw.filter(Boolean);
    const strip = (l) => l.replace(/^[-–•*▢☐□◦·○●✓✔]\s*/, '').trim();
    const ING = /^(ingredients?|what you('ll)? need)\b/i;
    const STEP = /^(instructions?|directions?|method|steps|preparation|how to make( it)?)\b/i;
    const END = /^(notes?|tips?|nutrition( facts| information)?|recipe notes|equipment|video)\b/i;
    const head = (l, re) => re.test(l) && l.length < 40;
    const iIng = lines.findIndex((l) => head(l, ING));
    const iStep = lines.findIndex((l, i) => i > iIng && head(l, STEP));
    let ingredients = [], steps = [], notes = '';
    const looksQty = (l) => QTY.test(strip(l)) && /^\s*[\d½⅓⅔¼¾⅛⅜⅝⅞⅕]/.test(strip(l));
    if (iIng >= 0 && iStep > iIng) {
      ingredients = lines.slice(iIng + 1, iStep).map(strip).filter(Boolean);
      let rest = lines.slice(iStep + 1);
      const iEnd = rest.findIndex((l) => head(l, END));
      if (iEnd >= 0) { notes = rest.slice(iEnd + 1).join('\n'); rest = rest.slice(0, iEnd); }
      steps = rest.map((l) => strip(l).replace(/^(step\s*)?\d+\s*[.):-]\s*/i, '')).filter((l) => l && !/^step\s*\d+$/i.test(l));
    } else {
      // No headings: lines starting with an amount are ingredients, sentences are steps.
      for (const l of lines.slice(1)) {
        if (looksQty(l) && l.length < 90) ingredients.push(strip(l));
        else if (l.length > 30 || /[.!]$/.test(l)) steps.push(strip(l).replace(/^(step\s*)?\d+\s*[.):-]\s*/i, ''));
      }
    }
    const title = (lines[0] && lines[0].length < 100 && !head(lines[0], ING)) ? lines[0] : '';
    const serv = text.match(/\b(?:serves|servings|yield|makes)\b\s*:?\s*(\d+)/i);
    return {
      title, ingredients, steps, notes: notes.slice(0, 2000),
      servings: serv ? Number(serv[1]) : null,
      prepMins: durationIn(text, 'prep(?:aration)?(?:\\s*time)?'),
      cookMins: durationIn(text, 'cook(?:ing)?(?:\\s*time)?'),
    };
  }

  function openPaste(prefillUrl) {
    C.openModal(`
      <form class="sheet wide" id="r-paste">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>Paste recipe text</h2>
          <button type="submit" class="pill primary">Continue</button>
        </div>
        <p class="muted small">Open the recipe in your browser, select the recipe (name, ingredients and steps), copy it and paste it here. You can tidy it up on the next screen.</p>
        <label class="field">Recipe text<textarea name="text" rows="14" placeholder="Grandma's Banana Bread&#10;&#10;Ingredients&#10;3 ripe bananas&#10;1/3 cup melted butter&#10;…&#10;&#10;Instructions&#10;Heat the oven to 350°F.&#10;…"></textarea></label>
      </form>`, (el) => {
      const form = C.$('#r-paste', el);
      setTimeout(() => form.text.focus(), 200);
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const text = form.text.value.trim();
        if (!text) { form.text.focus(); return; }
        const parsed = parseRecipeText(text);
        if (prefillUrl) parsed.sourceUrl = prefillUrl;
        openEditor(null, parsed);
      });
    });
  }

  /* ---------- helpers ---------- */
  const byId = (id) => C.S.recipes.find((r) => r.id === id);
  const img = (r) => (r && r.imageId ? `api/images/${encodeURIComponent(r.imageId)}` : null);
  const totalMins = (r) => (r.prepMins || 0) + (r.cookMins || 0);
  function mins(n) {
    if (!n) return '';
    const h = Math.floor(n / 60), m = n % 60;
    return h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`;
  }
  const TINTS = ['#f2a65a', '#e76f6f', '#5b8def', '#8bc47a', '#b07cd8', '#4cb8b0', '#e88bb4', '#c9a227'];
  function tint(r) {
    if (r.color) return r.color;
    let h = 0;
    for (const ch of r.title || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return TINTS[h % TINTS.length];
  }
  function cover(r, cls = '') {
    const u = img(r);
    return u
      ? `<div class="r-cover ${cls}" style="background-image:url('${u}')"></div>`
      : `<div class="r-cover ${cls} placeholder" style="--c:${tint(r)}"><span>${C.esc((r.title || '?').trim()[0] || '?')}</span></div>`;
  }
  const isHeader = (s) => /^##\s/.test(s);
  const realSteps = (r) => r.steps.filter((s) => !isHeader(s));
  function factor(r) {
    const want = view.servings[r.id];
    return want && r.servings ? want / r.servings : 1;
  }
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

  function allTags() {
    const count = {};
    for (const r of C.S.recipes) for (const t of r.tags || []) count[t] = (count[t] || 0) + 1;
    return Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b)).slice(0, 10);
  }

  /* Which upcoming meals use this recipe? */
  function plannedOn(id) {
    const out = [];
    const today = C.D.todayKey();
    for (const [key, m] of Object.entries(C.S.meals)) {
      if (key < today || !m.refs) continue;
      for (const [slot, rid] of Object.entries(m.refs)) if (rid === id) out.push({ key, slot });
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : 1)).slice(0, 4);
  }

  /* ---------- list ---------- */
  function renderList(main) {
    const q = view.query.trim().toLowerCase();
    const tags = allTags();
    let list = C.S.recipes.slice();
    if (view.tag === 'fav') list = list.filter((r) => r.favorite);
    else if (view.tag !== 'all') list = list.filter((r) => (r.tags || []).includes(view.tag));
    if (q) {
      list = list.filter((r) => r.title.toLowerCase().includes(q)
        || (r.tags || []).some((t) => t.toLowerCase().includes(q))
        || r.ingredients.some((i) => i.toLowerCase().includes(q)));
    }
    list.sort((a, b) => (b.favorite - a.favorite) || a.title.localeCompare(b.title));

    const empty = !C.S.recipes.length;
    main.innerHTML = `
      <div class="toolbar">
        <div class="nav-group"><h1 class="cal-title">Recipes <span class="muted">${C.S.recipes.length || ''}</span></h1></div>
        <div class="nav-group grow">
          <div class="search"><input id="r-search" type="search" placeholder="Search recipes or ingredients" value="${C.esc(view.query)}" autocomplete="off"></div>
        </div>
      </div>
      ${empty ? '' : `<div class="tag-row">
        <button class="chip ${view.tag === 'all' ? 'on' : ''}" data-rtag="all">All</button>
        <button class="chip ${view.tag === 'fav' ? 'on' : ''}" data-rtag="fav">★ Favorites</button>
        ${tags.map((t) => `<button class="chip ${view.tag === t ? 'on' : ''}" data-rtag="${C.esc(t)}">${C.esc(t)}</button>`).join('')}
      </div>`}
      <div class="recipe-grid">
        ${list.map((r) => `
          <button class="r-card" data-recipe="${r.id}">
            ${cover(r)}
            ${r.favorite ? '<span class="r-fav">★</span>' : ''}
            <span class="r-body">
              <span class="r-title">${C.esc(r.title)}</span>
              <span class="r-meta">${[mins(totalMins(r)), r.servings ? `${r.servings} servings` : ''].filter(Boolean).join(' · ') || '&nbsp;'}</span>
            </span>
          </button>`).join('')}
      </div>
      ${empty ? `<div class="empty-state big">
          <div class="empty-icon">📖</div>
          <p>Your family recipe box is empty.</p>
          <div class="nav-group center">
            <button class="pill primary" data-ract="import">Import from a website</button>
            <button class="pill" data-ract="new">Type one in</button>
          </div>
        </div>` : (!list.length ? '<div class="empty-state">No recipes match.</div>' : '')}`;

    const search = C.$('#r-search', main);
    search.addEventListener('input', () => {
      view.query = search.value;
      const pos = search.selectionStart;
      renderList(main);
      const s2 = C.$('#r-search', main);
      s2.focus();
      try { s2.setSelectionRange(pos, pos); } catch { /* ignore */ }
    });
  }

  /* ---------- detail ---------- */
  function renderDetail(main, r) {
    const f = factor(r);
    const serv = view.servings[r.id] || r.servings;
    let n = 0;
    const planned = plannedOn(r.id);
    main.innerHTML = `
      <div class="toolbar">
        <div class="nav-group">
          <button class="icon-btn" data-ract="back" aria-label="Back to recipes">‹</button>
          <h1 class="cal-title r-detail-title">${C.esc(r.title)}</h1>
        </div>
        <div class="nav-group wrap">
          <button class="pill ${r.favorite ? 'fav-on' : ''}" data-ract="fav">${r.favorite ? '★ Favorite' : '☆ Favorite'}</button>
          <button class="pill" data-ract="edit">Edit</button>
          <button class="pill" data-ract="plan">Add to meal plan</button>
          <button class="pill" data-ract="groceries">Add to groceries</button>
          <button class="pill primary" data-ract="cook" ${r.steps.length ? '' : 'disabled'}>Start cooking</button>
        </div>
      </div>
      <div class="r-detail">
        <aside class="r-side">
          ${r.imageId ? cover(r, 'big') : ''}
          <div class="r-facts ${r.imageId ? '' : 'first'}">
            ${r.prepMins ? `<div><span class="muted">Prep</span><b>${mins(r.prepMins)}</b></div>` : ''}
            ${r.cookMins ? `<div><span class="muted">Cook</span><b>${mins(r.cookMins)}</b></div>` : ''}
            ${r.servings ? `<div><span class="muted">Servings</span>
              <span class="stepper"><button data-ract="less" aria-label="Fewer servings">−</button><b>${serv}</b><button data-ract="more" aria-label="More servings">+</button></span></div>` : ''}
          </div>
          ${(r.tags || []).length ? `<div class="r-tags">${r.tags.map((t) => `<span class="tag">${C.esc(t)}</span>`).join('')}</div>` : ''}
          ${planned.length ? `<div class="r-planned"><span class="muted">On the menu</span>${planned.map((p) => {
            const d = C.D.parse(p.key);
            return `<span>${C.D.DAYS_SHORT[d.getDay()]} ${d.getDate()} · ${C.cap(p.slot)}</span>`;
          }).join('')}</div>` : ''}
          <h3>Ingredients ${f !== 1 ? `<span class="muted">(scaled ×${Math.round(f * 100) / 100})</span>` : ''}</h3>
          <ul class="r-ingredients">
            ${r.ingredients.map((i) => `<li>${C.esc(scaleLine(i, f))}</li>`).join('') || '<li class="muted">No ingredients yet</li>'}
          </ul>
        </aside>
        <section class="r-main">
          <h3>Steps</h3>
          <ol class="r-steps">
            ${r.steps.map((s) => (isHeader(s)
              ? `<li class="r-section">${C.esc(s.replace(/^##\s*/, ''))}</li>`
              : `<li><span class="r-num">${++n}</span><span>${C.esc(s)}</span></li>`)).join('') || '<li class="muted">No steps yet. Tap Edit to add them.</li>'}
          </ol>
          ${r.notes ? `<h3>Notes</h3><p class="r-notes">${C.esc(r.notes)}</p>` : ''}
          ${r.sourceUrl ? `<p class="muted r-source">From ${C.esc(host(r.sourceUrl) || r.sourceUrl)}</p>` : ''}
        </section>
      </div>`;
  }

  function render(main) {
    const r = view.id && byId(view.id);
    if (!r) { view.id = null; renderList(main); } else renderDetail(main, r);
    main.onclick = onClick;
  }

  function onClick(e) {
    const t = e.target;
    const card = t.closest('[data-recipe]');
    if (card) { open(card.dataset.recipe); return; }
    const tag = t.closest('[data-rtag]');
    if (tag) { view.tag = tag.dataset.rtag; C.render(); return; }
    const a = t.closest('[data-ract]');
    if (!a) return;
    const r = view.id && byId(view.id);
    switch (a.dataset.ract) {
      case 'import': return openAdd();
      case 'new': return openEditor(null);
      case 'back': view.id = null; return C.render();
      case 'fav': r.favorite = !r.favorite; C.Store.save(); return C.render();
      case 'edit': return openEditor(r);
      case 'plan': return openPlan(r);
      case 'groceries': return openGroceries(r);
      case 'cook': return startCook(r);
      case 'less': case 'more': {
        const cur = view.servings[r.id] || r.servings;
        view.servings[r.id] = Math.max(1, cur + (a.dataset.ract === 'more' ? 1 : -1));
        return C.render();
      }
      default:
    }
  }

  function open(id) {
    view.id = id;
    C.goTab('recipes');
  }

  /* ---------- add / import ---------- */
  function openAdd() {
    C.openModal(`
      <form class="sheet" id="r-add">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>Add a recipe</h2>
          <span class="head-spacer"></span>
        </div>
        <label class="field">Import from a website
          <input name="url" type="url" inputmode="url" placeholder="https://… paste a recipe link" autocomplete="off">
        </label>
        <p class="muted small">Works with most recipe sites. You can review everything before saving.</p>
        <div class="r-add-actions">
          <button type="submit" class="pill primary" id="r-import-btn">Import</button>
        </div>
        <p class="form-error hidden" id="r-error"></p>
        <div class="r-add-alt">
          <span class="muted">Or add it yourself:</span>
          <button type="button" class="pill" id="r-paste-btn">Paste recipe text</button>
          <button type="button" class="pill" id="r-manual">Type it in</button>
        </div>
      </form>`, (el) => {
      const form = C.$('#r-add', el);
      setTimeout(() => form.url.focus(), 200);
      C.$('#r-manual', el).addEventListener('click', () => openEditor(null));
      C.$('#r-paste-btn', el).addEventListener('click', () => openPaste(form.url.value.trim()));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const url = form.url.value.trim();
        const err = C.$('#r-error', el), btn = C.$('#r-import-btn', el);
        if (!url) { form.url.focus(); return; }
        err.classList.add('hidden');
        btn.disabled = true; btn.textContent = 'Reading recipe…';
        try {
          const res = await fetch('api/recipes/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Import failed');
          openEditor(null, data);
        } catch (e2) {
          err.textContent = e2.message === 'Failed to fetch' ? "Can't reach the Cally server." : e2.message;
          err.classList.remove('hidden');
          btn.disabled = false; btn.textContent = 'Import';
        }
      });
    });
  }

  /* ---------- editor ---------- */
  async function uploadImage(file) {
    const blob = await C.shrinkImage(file, 1600);
    const r = await fetch('api/images', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    if (!r.ok) throw new Error('Upload failed');
    return (await r.json()).id;
  }

  function openEditor(r, imported) {
    const isNew = !r;
    const d = r || {
      title: '', imageId: null, servings: null, prepMins: null, cookMins: null, tags: [],
      ingredients: [], steps: [], notes: '', sourceUrl: '', ...(imported || {}),
    };
    let imageId = d.imageId || null;
    const num = (v) => (v == null ? '' : v);
    C.openModal(`
      <form class="sheet wide" id="r-edit">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>${isNew ? (imported ? 'Review imported recipe' : 'New recipe') : 'Edit recipe'}</h2>
          <button type="submit" class="pill primary">Save</button>
        </div>
        <input class="big-input" name="title" placeholder="Recipe name" value="${C.esc(d.title)}" required autocomplete="off">
        <div class="r-edit-top">
          <div class="r-photo" id="r-photo">
            <div class="r-photo-img"></div>
            <div class="r-photo-actions">
              <label class="pill small">Choose photo<input type="file" id="r-file" accept="image/*" hidden></label>
              <button type="button" class="pill small danger" id="r-photo-rm">Remove</button>
            </div>
          </div>
          <div class="grid3">
            <label class="field">Servings<input name="servings" type="number" min="1" max="999" inputmode="numeric" value="${num(d.servings)}"></label>
            <label class="field">Prep (min)<input name="prepMins" type="number" min="0" inputmode="numeric" value="${num(d.prepMins)}"></label>
            <label class="field">Cook (min)<input name="cookMins" type="number" min="0" inputmode="numeric" value="${num(d.cookMins)}"></label>
            <label class="field span3">Tags<input name="tags" placeholder="Dinner, Quick, Vegetarian" value="${C.esc((d.tags || []).join(', '))}" autocomplete="off"></label>
          </div>
        </div>
        <label class="field">Ingredients <span class="hint">one per line</span>
          <textarea name="ingredients" rows="8" placeholder="2 cups flour&#10;1 tsp salt">${C.esc(d.ingredients.join('\n'))}</textarea></label>
        <label class="field">Steps <span class="hint">one per line · start a line with ## for a section heading</span>
          <textarea name="steps" rows="8" placeholder="Heat the oven to 400°F.&#10;Mix the dry ingredients.">${C.esc(d.steps.join('\n'))}</textarea></label>
        <label class="field">Notes<textarea name="notes" rows="2" placeholder="Optional">${C.esc(d.notes)}</textarea></label>
        <label class="field">Source link<input name="sourceUrl" type="url" placeholder="Optional" value="${C.esc(d.sourceUrl)}" autocomplete="off"></label>
        ${isNew ? '' : '<div class="danger-zone"><button type="button" class="pill danger" id="r-delete">Delete recipe</button></div>'}
      </form>`, (el) => {
      const form = C.$('#r-edit', el);
      const photo = C.$('#r-photo', el);
      const paint = () => {
        const u = imageId ? `api/images/${encodeURIComponent(imageId)}` : null;
        C.$('.r-photo-img', photo).style.backgroundImage = u ? `url('${u}')` : '';
        photo.classList.toggle('has', !!u);
      };
      paint();
      if (isNew && !imported) setTimeout(() => form.title.focus(), 200);
      C.$('#r-file', el).addEventListener('change', async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        photo.classList.add('busy');
        try { imageId = await uploadImage(file); paint(); } catch (e2) { C.toast("Couldn't add that photo"); }
        photo.classList.remove('busy');
      });
      C.$('#r-photo-rm', el).addEventListener('click', () => { imageId = null; paint(); });

      const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
      const intOrNull = (v) => { const n = parseInt(v, 10); return n > 0 ? n : null; };
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const data = {
          title: form.title.value.trim(),
          imageId,
          servings: intOrNull(form.servings.value),
          prepMins: intOrNull(form.prepMins.value),
          cookMins: intOrNull(form.cookMins.value),
          tags: [...new Set(form.tags.value.split(',').map((x) => x.trim()).filter(Boolean))],
          ingredients: lines(form.ingredients.value),
          steps: lines(form.steps.value),
          notes: form.notes.value.trim(),
          sourceUrl: form.sourceUrl.value.trim(),
        };
        if (!data.title) return;
        if (r && r.imageId && r.imageId !== imageId) fetch(`api/images/${encodeURIComponent(r.imageId)}`, { method: 'DELETE' }).catch(() => {});
        if (isNew) {
          const rec = { id: C.Store.uid(), favorite: false, createdAt: Date.now(), ...data };
          C.S.recipes.push(rec);
          view.id = rec.id;
        } else {
          Object.assign(r, data);
          // keep meal-plan labels in sync with the new name
          for (const m of Object.values(C.S.meals)) {
            for (const [slot, id] of Object.entries(m.refs || {})) if (id === r.id) m[slot] = r.title;
          }
        }
        C.Store.save();
        C.closeModal();
        C.toast(isNew ? 'Recipe saved' : 'Recipe updated');
        C.goTab('recipes');
      });
      const del = C.$('#r-delete', el);
      if (del) del.addEventListener('click', () => C.confirmBox(`Delete “${r.title}”?`, 'Delete', () => {
        C.S.recipes.splice(C.S.recipes.indexOf(r), 1);
        for (const m of Object.values(C.S.meals)) {
          for (const [slot, id] of Object.entries(m.refs || {})) if (id === r.id) delete m.refs[slot];
        }
        if (r.imageId) fetch(`api/images/${encodeURIComponent(r.imageId)}`, { method: 'DELETE' }).catch(() => {});
        C.Store.save();
        view.id = null;
        C.toast('Recipe deleted');
        C.render();
      }));
    });
  }

  /* ---------- plan ---------- */
  function openPlan(r) {
    const slots = ['breakfast', 'lunch', 'dinner', 'snack'];
    const guess = (r.tags || []).map((t) => t.toLowerCase()).find((t) => slots.includes(t)) || 'dinner';
    C.openModal(`
      <form class="sheet small" id="r-plan">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>Add to meal plan</h2>
          <button type="submit" class="pill primary">Add</button>
        </div>
        <p class="r-plan-name">${C.esc(r.title)}</p>
        <label class="field">Day<input type="date" name="date" value="${C.D.todayKey()}" required></label>
        <label class="field">Meal<select name="slot">${slots.map((s) => `<option value="${s}" ${s === guess ? 'selected' : ''}>${C.cap(s)}</option>`).join('')}</select></label>
      </form>`, (el) => {
      const form = C.$('#r-plan', el);
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        C.setMeal(form.date.value, form.slot.value, r);
        C.closeModal();
        const d = C.D.parse(form.date.value);
        C.toast(`Planned for ${C.D.DAYS[d.getDay()]} ${form.slot.value}`);
        C.render();
      });
    });
  }

  /* ---------- groceries ---------- */
  function openGroceries(r) {
    const f = factor(r);
    if (!r.ingredients.length) { C.toast('This recipe has no ingredients'); return; }
    C.openGroceryPicker(r.ingredients.map((i) => ({ text: scaleLine(i, f) })));
  }

  /* ---------- cook mode ---------- */
  let cook = null; // { r, i, timer }
  function startCook(r) {
    const steps = [];
    let section = '';
    for (const s of r.steps) {
      if (isHeader(s)) section = s.replace(/^##\s*/, '');
      else steps.push({ text: s, section });
    }
    if (!steps.length) return;
    cook = { r, steps, i: 0, done: new Set(), timer: null, f: factor(r) };
    let el = document.getElementById('cook');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cook';
      el.className = 'cook';
      document.body.appendChild(el);
      el.addEventListener('click', onCookClick);
      let x0 = null;
      el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
      el.addEventListener('touchend', (e) => {
        if (x0 == null) return;
        const dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) > 80 && !e.target.closest('.cook-ingredients')) go(dx < 0 ? 1 : -1);
        x0 = null;
      }, { passive: true });
    }
    document.body.classList.add('cooking');
    el.classList.remove('hidden');
    drawCook();
  }

  function timerFor(text) {
    const m = text.match(/(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(hours?|hrs?|minutes?|mins?)\b/i);
    if (!m) return null;
    const n = Number(m[2] || m[1]);
    return /^h/i.test(m[3]) ? n * 60 : n;
  }

  function drawCook() {
    const el = document.getElementById('cook');
    const { r, steps, i } = cook;
    const s = steps[i];
    const t = timerFor(s.text);
    const tm = cook.timer;
    el.innerHTML = `
      <header class="cook-head">
        <div><div class="muted">Cooking</div><h2>${C.esc(r.title)}</h2></div>
        <div class="cook-timer ${tm ? 'on' : ''} ${tm && tm.left <= 0 ? 'ring' : ''}" id="cook-timer">${tm ? timerText(tm) : ''}</div>
        <button class="icon-btn" data-cook="close" aria-label="Exit cooking mode">×</button>
      </header>
      <div class="cook-body">
        <aside class="cook-ingredients">
          <h3>Ingredients</h3>
          <ul>${r.ingredients.map((ing, k) => `<li class="${cook.done.has(k) ? 'done' : ''}" data-ing="${k}"><span class="check">${cook.done.has(k) ? '✓' : ''}</span>${C.esc(scaleLine(ing, cook.f))}</li>`).join('')}</ul>
        </aside>
        <section class="cook-step">
          <div class="cook-progress">${steps.map((_, k) => `<i class="${k < i ? 'past' : k === i ? 'now' : ''}"></i>`).join('')}</div>
          <div class="muted cook-count">${s.section ? `${C.esc(s.section)} · ` : ''}Step ${i + 1} of ${steps.length}</div>
          <p class="cook-text">${C.esc(s.text)}</p>
          ${t ? `<button class="pill" data-cook="timer" data-mins="${t}">⏱ Start ${mins(t)} timer</button>` : ''}
        </section>
      </div>
      <footer class="cook-nav">
        <button class="pill big" data-cook="prev" ${i === 0 ? 'disabled' : ''}>‹ Back</button>
        ${i < steps.length - 1
          ? '<button class="pill big primary" data-cook="next">Next step ›</button>'
          : '<button class="pill big primary" data-cook="close">Done 🎉</button>'}
      </footer>`;
  }

  function timerText(tm) {
    if (tm.left <= 0) return "⏰ Time's up!";
    const m = Math.floor(tm.left / 60), sec = tm.left % 60;
    return `⏱ ${m}:${String(sec).padStart(2, '0')}`;
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.4, 0.8].forEach((at) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.25, ctx.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.3);
        o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.3);
      });
    } catch { /* no audio */ }
  }

  function startTimer(minutes) {
    if (cook.timer) clearInterval(cook.timer.id);
    const tm = { left: minutes * 60 };
    tm.id = setInterval(() => {
      tm.left -= 1;
      const el = document.getElementById('cook-timer');
      if (el) { el.textContent = timerText(tm); el.classList.toggle('ring', tm.left <= 0); }
      if (tm.left === 0) beep();
      if (tm.left < -600) { clearInterval(tm.id); if (cook && cook.timer === tm) { cook.timer = null; drawCook(); } }
    }, 1000);
    cook.timer = tm;
    drawCook();
  }

  function go(d) {
    if (!cook) return;
    const n = cook.i + d;
    if (n < 0 || n >= cook.steps.length) return;
    cook.i = n;
    drawCook();
  }

  function stopCook() {
    if (cook && cook.timer) clearInterval(cook.timer.id);
    cook = null;
    const el = document.getElementById('cook');
    if (el) el.classList.add('hidden');
    document.body.classList.remove('cooking');
    C.afterOverlay();
  }

  function onCookClick(e) {
    const ing = e.target.closest('[data-ing]');
    if (ing) {
      const k = Number(ing.dataset.ing);
      if (cook.done.has(k)) cook.done.delete(k); else cook.done.add(k);
      drawCook();
      return;
    }
    const tmr = e.target.closest('#cook-timer.on');
    if (tmr) { clearInterval(cook.timer.id); cook.timer = null; drawCook(); return; } // tap the timer to stop it
    const b = e.target.closest('[data-cook]');
    if (!b) return;
    const a = b.dataset.cook;
    if (a === 'next') go(1);
    else if (a === 'prev') go(-1);
    else if (a === 'timer') startTimer(Number(b.dataset.mins));
    else if (a === 'close') stopCook();
  }

  document.addEventListener('keydown', (e) => {
    if (!cook) return;
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Escape') stopCook();
  });

  window.Recipes = {
    init(ctx) { C = ctx; },
    render,
    open,
    add: openAdd,
    byId,
    tint,
    scaleLine, parseRecipeText, // exported for tests
    isCooking: () => !!cook,
    reset() { view.id = null; },
  };
})();
