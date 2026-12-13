/* Cally – a touch-first family wall calendar. */
(function () {
  const S = Store.state;
  const L = Store.local; // per-screen preferences
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ui = {
    tab: 'calendar',
    cursor: D.today(),
    choreDay: D.todayKey(),
    listId: S.lists[0] ? S.lists[0].id : null,
    lastDay: D.todayKey(),
  };

  const main = $('#main');

  /* ---------- small helpers ---------- */
  function initials(name) { return (name || '?').trim().slice(0, 1).toUpperCase(); }

  function avatar(m, size = '') {
    return `<span class="avatar ${size}" style="--c:${m.color}">${esc(initials(m.name))}</span>`;
  }

  function memberDots(ev) {
    return (ev.memberIds || []).map((id) => Store.member(id)).filter(Boolean)
      .map((m) => `<span class="dot" style="--c:${m.color}" title="${esc(m.name)}"></span>`).join('');
  }

  function timeLabel(ev) {
    if (ev.allDay) return 'All day';
    const s = D.formatTime(ev.startTime, S.settings.use24h);
    return ev.endTime ? `${s} – ${D.formatTime(ev.endTime, S.settings.use24h)}` : s;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  /* ---------- top bar ---------- */
  function renderClock() {
    const now = new Date();
    $('#clock').innerHTML = `${D.formatClock(now, S.settings.use24h)}${S.settings.use24h ? '' : `<small>${D.ampm(now)}</small>`}`;
    $('#today-label').textContent = D.longDate(now);
  }

  function renderFilter() {
    const f = L.filter || [];
    const all = !f.length;
    $('#member-filter').innerHTML =
      `<button class="chip ${all ? 'on' : ''}" data-filter="all">Everyone</button>` +
      S.members.map((m) => `
        <button class="chip member-chip ${f.includes(m.id) ? 'on' : ''}" data-filter="${m.id}" style="--c:${m.color}">
          ${avatar(m, 'sm')}<span>${esc(m.name)}</span>
        </button>`).join('');
  }

  $('#member-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    const id = b.dataset.filter;
    let f = L.filter || [];
    if (id === 'all') f = [];
    else f = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    L.filter = f;
    Store.saveLocal();
    renderFilter();
    render();
  });

  /* ---------- tabs ---------- */
  function goTab(tab) {
    ui.tab = tab;
    $$('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    render();
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    // Tapping "Recipes" while already there goes back to the recipe list.
    if (t.dataset.tab === 'recipes' && ui.tab === 'recipes') Recipes.reset();
    goTab(t.dataset.tab);
  }));

  function render() {
    main.dataset.screen = ui.tab;
    main.onclick = null;
    $('#member-filter').classList.toggle('hidden', ui.tab !== 'calendar');
    renderBanner();
    if (ui.tab === 'calendar') renderCalendar();
    else if (ui.tab === 'chores') renderChores();
    else if (ui.tab === 'meals') renderMeals();
    else if (ui.tab === 'recipes') Recipes.render(main);
    else if (ui.tab === 'lists') renderLists();
    main.scrollTop = 0;
  }

  /* =====================================================
     CALENDAR
     ===================================================== */
  const VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['schedule', 'Schedule']];

  function calTitle() {
    const c = ui.cursor, v = L.view;
    if (v === 'month') return `${D.MONTHS[c.getMonth()]} <span class="muted">${c.getFullYear()}</span>`;
    if (v === 'day') return `${D.DAYS[c.getDay()]}, ${D.MONTHS[c.getMonth()].slice(0, 3)} ${c.getDate()}`;
    if (v === 'schedule') return `Upcoming <span class="muted">from ${D.MONTHS[c.getMonth()].slice(0, 3)} ${c.getDate()}</span>`;
    const s = D.startOfWeek(c, S.settings.weekStart), e = D.addDays(s, 6);
    const sm = D.MONTHS[s.getMonth()].slice(0, 3), em = D.MONTHS[e.getMonth()].slice(0, 3);
    return s.getMonth() === e.getMonth()
      ? `${sm} ${s.getDate()} – ${e.getDate()} <span class="muted">${e.getFullYear()}</span>`
      : `${sm} ${s.getDate()} – ${em} ${e.getDate()} <span class="muted">${e.getFullYear()}</span>`;
  }

  function step(dir) {
    const v = L.view;
    if (v === 'month') ui.cursor = D.addMonths(ui.cursor, dir);
    else if (v === 'day') ui.cursor = D.addDays(ui.cursor, dir);
    else if (v === 'schedule') ui.cursor = D.addDays(ui.cursor, dir * 14);
    else ui.cursor = D.addDays(ui.cursor, dir * 7);
    renderCalendar();
  }

  function renderCalendar() {
    const v = L.view;
    main.innerHTML = `
      <div class="toolbar">
        <div class="nav-group">
          <button class="icon-btn" data-act="prev" aria-label="Previous">‹</button>
          <button class="icon-btn" data-act="next" aria-label="Next">›</button>
          <h1 class="cal-title">${calTitle()}</h1>
        </div>
        <div class="nav-group">
          <button class="pill" data-act="today">Today</button>
          <div class="segmented">
            ${VIEWS.map(([id, label]) => `<button class="${v === id ? 'on' : ''}" data-view="${id}">${label}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="cal-body view-${v}"></div>`;
    const body = $('.cal-body', main);
    if (v === 'month') renderMonth(body);
    else if (v === 'day') renderDay(body);
    else if (v === 'schedule') renderSchedule(body);
    else renderWeek(body);
    attachSwipe(body);
  }

  function eventCard(ev, key, compact = false) {
    const c = Store.eventColor(ev);
    return `
      <button class="event ${compact ? 'compact' : ''} ${ev.allDay ? 'allday' : ''}" style="--c:${c}" data-event="${ev.id}" data-date="${key}">
        ${compact ? '' : `<span class="ev-time">${esc(timeLabel(ev))}</span>`}
        <span class="ev-title">${compact && !ev.allDay ? `<b>${esc(D.formatTime(ev.startTime, S.settings.use24h))}</b> ` : ''}${esc(ev.title)}</span>
        ${compact ? '' : `<span class="ev-dots">${memberDots(ev)}${ev.repeat && ev.repeat !== 'none' ? '<span class="repeat" title="Repeats">↻</span>' : ''}</span>`}
      </button>`;
  }

  /* --- Week: 7 columns of stacked event cards --- */
  function renderWeek(body) {
    const start = D.startOfWeek(ui.cursor, S.settings.weekStart);
    const todayKey = D.todayKey();
    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = D.addDays(start, i), key = D.key(d);
      const evs = Store.eventsOn(key);
      const meal = S.meals[key] && S.meals[key].dinner;
      const mealRef = mealRecipe(key, 'dinner');
      html += `
        <section class="week-col ${key === todayKey ? 'is-today' : ''} ${key < todayKey ? 'is-past' : ''}" data-day="${key}">
          <header class="col-head" data-goto="${key}">
            <span class="dow">${D.DAYS_SHORT[d.getDay()]}</span>
            <span class="num">${d.getDate()}</span>
          </header>
          <div class="col-events">
            ${evs.map((ev) => eventCard(ev, key)).join('') || '<div class="empty-col">Free</div>'}
          </div>
          ${meal ? `<div class="col-meal" ${mealRef ? `data-open-recipe="${mealRef.id}"` : `data-meal="${key}"`}>${mealRef ? '📖' : '🍽'} ${esc(meal)}</div>` : ''}
        </section>`;
    }
    body.innerHTML = html;
  }

  /* --- Month grid --- */
  function renderMonth(body) {
    const first = new Date(ui.cursor.getFullYear(), ui.cursor.getMonth(), 1);
    const start = D.startOfWeek(first, S.settings.weekStart);
    const todayKey = D.todayKey();
    let html = '<div class="month-head">';
    for (let i = 0; i < 7; i++) html += `<span>${D.DAYS_SHORT[(S.settings.weekStart + i) % 7]}</span>`;
    html += '</div><div class="month-grid">';
    const weeks = Math.ceil(((first.getDay() - S.settings.weekStart + 7) % 7 + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7);
    for (let i = 0; i < weeks * 7; i++) {
      const d = D.addDays(start, i), key = D.key(d);
      const evs = Store.eventsOn(key);
      const out = d.getMonth() !== first.getMonth();
      const max = weeks > 5 ? 2 : 3;
      html += `
        <div class="m-cell ${out ? 'out' : ''} ${key === todayKey ? 'is-today' : ''}" data-day="${key}">
          <span class="m-num" data-goto="${key}">${d.getDate()}</span>
          ${evs.slice(0, max).map((ev) => eventCard(ev, key, true)).join('')}
          ${evs.length > max ? `<span class="more" data-goto="${key}">+${evs.length - max} more</span>` : ''}
        </div>`;
    }
    html += '</div>';
    body.style.setProperty('--weeks', weeks);
    body.innerHTML = html;
  }

  /* --- Day timeline --- */
  const HOUR_PX = 64;
  function layoutColumns(evs) {
    // Greedy column assignment for overlapping timed events.
    const items = evs.map((ev) => {
      const s = D.minutes(ev.startTime);
      const e = Math.max(s + 30, ev.endTime ? D.minutes(ev.endTime) : s + 60);
      return { ev, s, e, col: 0, cols: 1 };
    });
    const clusters = [];
    let cur = [], curEnd = -1;
    for (const it of items) {
      if (it.s >= curEnd && cur.length) { clusters.push(cur); cur = []; curEnd = -1; }
      cur.push(it); curEnd = Math.max(curEnd, it.e);
    }
    if (cur.length) clusters.push(cur);
    for (const cl of clusters) {
      const colEnds = [];
      for (const it of cl) {
        let c = colEnds.findIndex((end) => end <= it.s);
        if (c === -1) { c = colEnds.length; colEnds.push(0); }
        colEnds[c] = it.e; it.col = c;
      }
      cl.forEach((it) => { it.cols = colEnds.length; });
    }
    return items;
  }

  function renderDay(body) {
    const key = D.key(ui.cursor);
    const evs = Store.eventsOn(key);
    const allDay = evs.filter((e) => e.allDay);
    const timed = layoutColumns(evs.filter((e) => !e.allDay));
    let hours = '';
    for (let h = 0; h < 24; h++) {
      hours += `<div class="hour" data-hour="${h}"><span>${h === 0 ? '' : D.formatTime(`${D.pad(h)}:00`, S.settings.use24h)}</span></div>`;
    }
    const blocks = timed.map((it) => {
      const c = Store.eventColor(it.ev);
      const top = (it.s / 60) * HOUR_PX, height = Math.max(26, ((it.e - it.s) / 60) * HOUR_PX - 3);
      const w = 100 / it.cols;
      return `<button class="block" data-event="${it.ev.id}" data-date="${key}"
        style="--c:${c};top:${top}px;height:${height}px;left:calc(${it.col * w}% + 2px);width:calc(${w}% - 4px)">
        <b>${esc(it.ev.title)}</b><span>${esc(timeLabel(it.ev))}</span><span class="ev-dots">${memberDots(it.ev)}</span>
      </button>`;
    }).join('');
    const isToday = key === D.todayKey();
    const nowTop = (D.minutes(D.nowHHMM()) / 60) * HOUR_PX;

    // Side panel: chores + meals for the day
    const meals = S.meals[key] || {};
    const side = `
      <aside class="day-side">
        <h3>Meals</h3>
        <div class="day-meals" data-meal="${key}">
          ${['breakfast', 'lunch', 'dinner'].map((m) => {
            const rr = mealRecipe(key, m);
            return `<div ${rr ? `data-open-recipe="${rr.id}" class="linked"` : ''}><span class="muted">${m[0].toUpperCase() + m.slice(1)}</span><b>${rr ? '📖 ' : ''}${esc(meals[m] || '—')}</b></div>`;
          }).join('')}
        </div>
        <h3>Chores</h3>
        ${S.members.map((m) => {
          const list = Store.choresFor(m.id, key);
          if (!list.length) return '';
          const done = list.filter((c) => Store.isDone(c.id, key)).length;
          return `<div class="day-chore-row">${avatar(m, 'sm')}<span>${esc(m.name)}</span>
            <div class="bar"><i style="width:${(done / list.length) * 100}%;background:${m.color}"></i></div><span class="muted">${done}/${list.length}</span></div>`;
        }).join('')}
      </aside>`;

    body.innerHTML = `
      <div class="day-main">
        ${allDay.length ? `<div class="allday-row">${allDay.map((ev) => eventCard(ev, key)).join('')}</div>` : ''}
        <div class="timeline-scroll">
          <div class="timeline" data-day="${key}" style="height:${24 * HOUR_PX}px">
            ${hours}
            <div class="blocks">${blocks}</div>
            ${isToday ? `<div class="now-line" style="top:${nowTop}px"></div>` : ''}
          </div>
        </div>
      </div>
      ${side}`;
    const sc = $('.timeline-scroll', body);
    const first = timed.length ? Math.min(...timed.map((t) => t.s)) : 8 * 60;
    sc.scrollTop = Math.max(0, ((isToday ? Math.min(first, D.minutes(D.nowHHMM())) : first) / 60 - 1) * HOUR_PX);
  }

  /* --- Schedule / agenda --- */
  function renderSchedule(body) {
    let html = '';
    const todayKey = D.todayKey();
    let shown = 0;
    for (let i = 0; i < 60 && shown < 30; i++) {
      const d = D.addDays(ui.cursor, i), key = D.key(d);
      const evs = Store.eventsOn(key);
      if (!evs.length) continue;
      shown++;
      html += `
        <section class="agenda-day ${key === todayKey ? 'is-today' : ''}">
          <div class="agenda-date" data-goto="${key}">
            <span class="num">${d.getDate()}</span>
            <span class="dow">${D.DAYS_SHORT[d.getDay()]}<br><span class="muted">${D.MONTHS[d.getMonth()].slice(0, 3)}</span></span>
          </div>
          <div class="agenda-events">${evs.map((ev) => eventCard(ev, key)).join('')}</div>
        </section>`;
    }
    body.innerHTML = html || '<div class="empty-state">Nothing scheduled. Tap + to add an event.</div>';
  }

  /* --- swipe left/right to change period --- */
  function attachSwipe(el) {
    let x0 = null, y0 = null;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
      x0 = null;
    }, { passive: true });
  }

  /* =====================================================
     CHORES
     ===================================================== */
  function renderChores() {
    const key = ui.choreDay;
    const d = D.parse(key);
    const isToday = key === D.todayKey();
    const wkStart = D.key(D.startOfWeek(d, S.settings.weekStart));
    const wkEnd = D.key(D.addDays(D.parse(wkStart), 6));
    main.innerHTML = `
      <div class="toolbar">
        <div class="nav-group">
          <button class="icon-btn" data-act="chore-prev" aria-label="Previous day">‹</button>
          <button class="icon-btn" data-act="chore-next" aria-label="Next day">›</button>
          <h1 class="cal-title">${isToday ? 'Today' : esc(D.DAYS[d.getDay()])} <span class="muted">${D.MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}</span></h1>
        </div>
        <div class="nav-group">${isToday ? '' : '<button class="pill" data-act="chore-today">Today</button>'}</div>
      </div>
      <div class="chore-board">
        ${S.members.map((m) => {
          const list = Store.choresFor(m.id, key);
          const done = list.filter((c) => Store.isDone(c.id, key)).length;
          const pct = list.length ? done / list.length : 0;
          const stars = Store.starsEarned(m.id, wkStart, wkEnd);
          const R = 26, C = 2 * Math.PI * R;
          return `
            <section class="chore-col" style="--c:${m.color}">
              <header>
                <div class="ring">
                  <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${R}" class="track"/><circle cx="32" cy="32" r="${R}" class="prog" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct)}"/></svg>
                  ${avatar(m, 'lg')}
                </div>
                <div>
                  <div class="chore-name">${esc(m.name)}</div>
                  <div class="muted">${done} of ${list.length} done · ★ ${stars} this week</div>
                </div>
              </header>
              <div class="chore-list">
                ${list.map((c) => {
                  const ok = Store.isDone(c.id, key);
                  return `<div class="chore ${ok ? 'done' : ''}" data-chore="${c.id}">
                    <span class="check">${ok ? '✓' : ''}</span>
                    <span class="chore-title">${esc(c.title)}</span>
                    <span class="stars">${'★'.repeat(c.stars || 1)}</span>
                    <button class="edit-chore" data-edit-chore="${c.id}" aria-label="Edit chore">⋯</button>
                  </div>`;
                }).join('') || '<div class="empty-col">No chores today 🎉</div>'}
              </div>
              ${list.length && done === list.length ? '<div class="all-done">All done! ⭐</div>' : ''}
            </section>`;
        }).join('')}
      </div>`;
  }

  function starBurst(x, y, color) {
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('span');
      s.className = 'burst';
      s.textContent = '★';
      s.style.left = x + 'px'; s.style.top = y + 'px'; s.style.color = color;
      const a = (Math.PI * 2 * i) / 10, r = 50 + Math.random() * 40;
      s.style.setProperty('--dx', Math.cos(a) * r + 'px');
      s.style.setProperty('--dy', Math.sin(a) * r + 'px');
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 800);
    }
  }

  /* =====================================================
     MEALS
     ===================================================== */
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  /* Recipe linked to a meal slot, if any (and it still exists). */
  function mealRecipe(key, slot) {
    const m = S.meals[key];
    const id = m && m.refs && m.refs[slot];
    return id ? Recipes.byId(id) || null : null;
  }

  function setMeal(key, slot, recipe) {
    const m = S.meals[key] || {};
    m[slot] = recipe.title;
    m.refs = { ...(m.refs || {}), [slot]: recipe.id };
    S.meals[key] = m;
    Store.save();
  }

  /* ---------- grocery list helpers ---------- */
  function groceryList(create) {
    let l = S.lists.find((x) => /grocer|shopping/i.test(x.name));
    if (!l && create) { l = { id: Store.uid(), name: 'Groceries', items: [] }; S.lists.unshift(l); }
    return l;
  }
  const groceryListName = () => (groceryList(false) || { name: 'Groceries' }).name;
  function addToGroceries(lines) {
    const l = groceryList(true);
    const have = new Set(l.items.filter((i) => !i.done).map((i) => i.text.trim().toLowerCase()));
    const add = [];
    for (const t of lines.map((x) => x.trim()).filter(Boolean)) {
      if (have.has(t.toLowerCase())) continue;
      have.add(t.toLowerCase());
      add.push({ id: Store.uid(), text: t, done: false });
    }
    l.items.unshift(...add);
    if (add.length) Store.save();
    return add.length;
  }
  function openGroceryPicker(items, subtitle) {
    if (!items.length) { toast('Nothing to add'); return; }
    openModal(`
      <form class="sheet" id="groc-form">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>Add to ${esc(groceryListName())}</h2>
          <button type="submit" class="pill primary">Add</button>
        </div>
        <p class="muted small">${esc(subtitle || 'Untick anything you already have.')}</p>
        <ul class="pick-list">
          ${items.map((it, i) => `<li><label><input type="checkbox" value="${i}" checked><span>${esc(it.text)}${it.from ? `<small class="muted"> · ${esc(it.from)}</small>` : ''}</span></label></li>`).join('')}
        </ul>
      </form>`, (el) => {
      $('#groc-form', el).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const n = addToGroceries($$('input:checked', el).map((c) => items[Number(c.value)].text));
        closeModal();
        toast(n ? `Added ${n} item${n === 1 ? '' : 's'} to ${groceryListName()}` : 'Those are already on the list');
        if (ui.tab === 'lists') renderLists();
      });
    });
  }

  function weekRecipes(start) {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const key = D.key(D.addDays(start, i));
      for (const slot of MEALS) { const r = mealRecipe(key, slot); if (r && !out.includes(r)) out.push(r); }
    }
    return out;
  }

  function renderMeals() {
    const start = D.startOfWeek(ui.cursor, S.settings.weekStart);
    const todayKey = D.todayKey();
    let rows = '';
    for (let i = 0; i < 7; i++) {
      const d = D.addDays(start, i), key = D.key(d);
      const m = S.meals[key] || {};
      rows += `
        <div class="meal-row ${key === todayKey ? 'is-today' : ''}" data-meal="${key}">
          <div class="meal-day"><span class="dow">${D.DAYS_SHORT[d.getDay()]}</span><span class="num">${d.getDate()}</span></div>
          ${MEALS.map((k) => {
            const r = mealRecipe(key, k);
            if (r) {
              const thumb = r.imageId ? `style="background-image:url('api/images/${encodeURIComponent(r.imageId)}')"` : `style="--c:${Recipes.tint(r)}"`;
              return `<div class="meal-cell linked" data-meal="${key}" data-slot="${k}">
                <button class="meal-thumb ${r.imageId ? '' : 'noimg'}" ${thumb} data-open-recipe="${r.id}" aria-label="Open recipe">${r.imageId ? '' : esc(r.title.trim()[0] || '?')}</button>
                <span>${esc(m[k])}</span></div>`;
            }
            return `<div class="meal-cell ${m[k] ? '' : 'empty'}" data-meal="${key}" data-slot="${k}">${esc(m[k] || '+')}</div>`;
          }).join('')}
        </div>`;
    }
    const e = D.addDays(start, 6);
    main.innerHTML = `
      <div class="toolbar">
        <div class="nav-group">
          <button class="icon-btn" data-act="meal-prev" aria-label="Previous week">‹</button>
          <button class="icon-btn" data-act="meal-next" aria-label="Next week">›</button>
          <h1 class="cal-title">Meal plan <span class="muted">${D.MONTHS[start.getMonth()].slice(0, 3)} ${start.getDate()} – ${D.MONTHS[e.getMonth()].slice(0, 3)} ${e.getDate()}</span></h1>
        </div>
        <div class="nav-group">
          ${weekRecipes(start).length ? '<button class="pill" data-act="meal-groceries">🛒 Add ingredients to groceries</button>' : ''}
          <button class="pill" data-act="meal-today">This week</button>
        </div>
      </div>
      <div class="meal-grid">
        <div class="meal-row head"><div></div>${MEALS.map((k) => `<div>${cap(k)}</div>`).join('')}</div>
        ${rows}
      </div>`;
  }

  /* =====================================================
     LISTS
     ===================================================== */
  function renderLists() {
    if (!S.lists.find((l) => l.id === ui.listId)) ui.listId = S.lists[0] ? S.lists[0].id : null;
    const list = S.lists.find((l) => l.id === ui.listId);
    const open = list ? list.items.filter((i) => !i.done) : [];
    const done = list ? list.items.filter((i) => i.done) : [];
    main.innerHTML = `
      <div class="lists-wrap">
        <aside class="list-tabs">
          ${S.lists.map((l) => `<button class="list-tab ${l.id === ui.listId ? 'on' : ''}" data-list="${l.id}">
            <span>${esc(l.name)}</span><span class="count">${l.items.filter((i) => !i.done).length}</span></button>`).join('')}
          <button class="list-tab add" data-act="new-list">+ New list</button>
        </aside>
        <section class="list-body">
          ${list ? `
            <div class="list-head">
              <h1>${esc(list.name)}</h1>
              <div class="nav-group">
                <button class="pill" data-act="rename-list">Rename</button>
                ${done.length ? '<button class="pill" data-act="clear-done">Clear completed</button>' : ''}
                <button class="pill danger" data-act="delete-list">Delete</button>
              </div>
            </div>
            <form class="add-item" data-act="add-item">
              <input id="new-item" type="text" placeholder="Add an item…" autocomplete="off" enterkeyhint="done">
              <button class="pill primary" type="submit">Add</button>
            </form>
            <ul class="items">
              ${open.map((i) => itemRow(i)).join('')}
              ${done.length ? `<li class="items-sep">Completed (${done.length})</li>${done.map((i) => itemRow(i)).join('')}` : ''}
            </ul>
            ${!list.items.length ? '<div class="empty-state">This list is empty.</div>' : ''}
          ` : '<div class="empty-state">No lists yet. Create one to get started.</div>'}
        </section>
      </div>`;
  }
  const itemRow = (i) => `<li class="item ${i.done ? 'done' : ''}" data-item="${i.id}">
      <span class="check">${i.done ? '✓' : ''}</span><span class="item-text">${esc(i.text)}</span>
      <button class="del" data-del-item="${i.id}" aria-label="Delete item">×</button></li>`;

  /* =====================================================
     Delegated interactions in main
     ===================================================== */
  main.addEventListener('click', (e) => {
    const t = e.target;
    const act = t.closest('[data-act]');
    if (act && act.tagName !== 'FORM') {
      const a = act.dataset.act;
      if (a === 'prev') return step(-1);
      if (a === 'next') return step(1);
      if (a === 'today') { ui.cursor = D.today(); return renderCalendar(); }
      if (a === 'chore-prev' || a === 'chore-next') { ui.choreDay = D.key(D.addDays(D.parse(ui.choreDay), a === 'chore-prev' ? -1 : 1)); return renderChores(); }
      if (a === 'chore-today') { ui.choreDay = D.todayKey(); return renderChores(); }
      if (a === 'meal-prev' || a === 'meal-next') { ui.cursor = D.addDays(ui.cursor, a === 'meal-prev' ? -7 : 7); return renderMeals(); }
      if (a === 'meal-today') { ui.cursor = D.today(); return renderMeals(); }
      if (a === 'meal-groceries') {
        const items = [];
        for (const r of weekRecipes(D.startOfWeek(ui.cursor, S.settings.weekStart))) {
          for (const ing of r.ingredients) items.push({ text: ing, from: r.title });
        }
        return openGroceryPicker(items, "Ingredients for this week's planned recipes. Untick anything you already have.");
      }
      if (a === 'new-list') return openTextPrompt('New list', '', 'List name', (name) => {
        const l = { id: Store.uid(), name, items: [] }; S.lists.push(l); ui.listId = l.id; Store.save(); renderLists();
      });
      if (a === 'rename-list') { const l = curList(); return openTextPrompt('Rename list', l.name, 'List name', (name) => { l.name = name; Store.save(); renderLists(); }); }
      if (a === 'delete-list') { const l = curList(); return confirmBox(`Delete “${l.name}”?`, 'Delete', () => { S.lists = S.lists.filter((x) => x !== l); Store.state.lists = S.lists; Store.save(); renderLists(); }); }
      if (a === 'clear-done') { const l = curList(); l.items = l.items.filter((i) => !i.done); Store.save(); return renderLists(); }
    }
    const view = t.closest('[data-view]');
    if (view) { L.view = view.dataset.view; Store.saveLocal(); return renderCalendar(); }

    const evEl = t.closest('[data-event]');
    if (evEl) return openEventModal(S.events.find((x) => x.id === evEl.dataset.event), evEl.dataset.date);

    const go = t.closest('[data-goto]');
    if (go) { ui.cursor = D.parse(go.dataset.goto); L.view = 'day'; Store.saveLocal(); return renderCalendar(); }

    const editChore = t.closest('[data-edit-chore]');
    if (editChore) return openChoreModal(S.chores.find((c) => c.id === editChore.dataset.editChore));

    const chore = t.closest('[data-chore]');
    if (chore) {
      const was = Store.isDone(chore.dataset.chore, ui.choreDay);
      Store.toggleDone(chore.dataset.chore, ui.choreDay);
      if (!was) {
        const c = S.chores.find((x) => x.id === chore.dataset.chore);
        const m = Store.member(c.memberId);
        starBurst(e.clientX, e.clientY, m ? m.color : '#f2a65a');
      }
      return renderChores();
    }

    const openRecipe = t.closest('[data-open-recipe]');
    if (openRecipe) return Recipes.open(openRecipe.dataset.openRecipe);

    const meal = t.closest('[data-meal]');
    if (meal) return openMealModal(meal.dataset.meal, meal.dataset.slot);

    const listTab = t.closest('[data-list]');
    if (listTab) { ui.listId = listTab.dataset.list; return renderLists(); }

    const delItem = t.closest('[data-del-item]');
    if (delItem) { const l = curList(); l.items = l.items.filter((i) => i.id !== delItem.dataset.delItem); Store.save(); return renderLists(); }

    const item = t.closest('[data-item]');
    if (item) { const it = curList().items.find((i) => i.id === item.dataset.item); it.done = !it.done; Store.save(); return renderLists(); }

    // Tap empty space in a day → new event on that day
    const day = t.closest('[data-day]');
    if (day && !t.closest('button')) {
      let time = null;
      const tl = t.closest('.timeline');
      if (tl) {
        const y = e.clientY - tl.getBoundingClientRect().top;
        const mins = Math.floor((y / HOUR_PX) * 2) * 30;
        time = `${D.pad(Math.floor(mins / 60))}:${D.pad(mins % 60)}`;
      }
      return openEventModal(null, day.dataset.day, time);
    }
  });

  main.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-act="add-item"]');
    if (!f) return;
    e.preventDefault();
    const input = $('#new-item');
    const text = input.value.trim();
    if (!text) return;
    curList().items.unshift({ id: Store.uid(), text, done: false });
    Store.save();
    renderLists();
    $('#new-item').focus();
  });

  const curList = () => S.lists.find((l) => l.id === ui.listId);

  /* FAB is context-sensitive */
  $('#fab').addEventListener('click', () => {
    if (ui.tab === 'calendar') openEventModal(null, D.key(L.view === 'day' ? ui.cursor : (D.key(ui.cursor) < D.todayKey() ? ui.cursor : D.today())));
    else if (ui.tab === 'chores') openChoreModal(null);
    else if (ui.tab === 'meals') openMealModal(D.todayKey(), 'dinner');
    else if (ui.tab === 'recipes') Recipes.add();
    else if (ui.tab === 'lists') { if (curList()) $('#new-item').focus(); else openTextPrompt('New list', '', 'List name', (name) => { const l = { id: Store.uid(), name, items: [] }; S.lists.push(l); ui.listId = l.id; Store.save(); renderLists(); }); }
  });

  /* =====================================================
     MODALS
     ===================================================== */
  const root = $('#modal-root'), modal = $('#modal');
  let closeTimer = null;
  function openModal(html, onMount) {
    clearTimeout(closeTimer);
    modal.innerHTML = html;
    root.classList.remove('hidden');
    requestAnimationFrame(() => root.classList.add('show'));
    if (onMount) onMount(modal);
  }
  function closeModal() {
    root.classList.remove('show');
    closeTimer = setTimeout(() => { root.classList.add('hidden'); modal.innerHTML = ''; }, 180);
  }
  $('.modal-backdrop').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.classList.contains('hidden')) closeModal(); });

  function memberPicker(selected, single = false) {
    return `<div class="member-picker" data-single="${single}">
      ${S.members.map((m) => `<button type="button" class="chip member-chip ${selected.includes(m.id) ? 'on' : ''}" data-pick="${m.id}" style="--c:${m.color}">${avatar(m, 'sm')}<span>${esc(m.name)}</span></button>`).join('')}
    </div>`;
  }
  function wirePicker(el) {
    const p = $('.member-picker', el);
    if (!p) return;
    p.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      if (p.dataset.single === 'true') $$('[data-pick]', p).forEach((x) => x.classList.toggle('on', x === b));
      else b.classList.toggle('on');
    });
  }
  const picked = (el) => $$('.member-picker [data-pick].on', el).map((b) => b.dataset.pick);

  /* --- Event editor --- */
  const REPEATS = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year']];

  function openEventModal(ev, dateKey, time) {
    const isNew = !ev;
    const start = time || (() => { const n = new Date(); return `${D.pad((n.getHours() + 1) % 24)}:00`; })();
    const endDefault = (() => { const m = D.minutes(start) + 60; return `${D.pad(Math.floor(m / 60) % 24)}:${D.pad(m % 60)}`; })();
    const e = ev || { title: '', date: dateKey, endDate: dateKey, allDay: false, startTime: start, endTime: endDefault, memberIds: L.filter.length === 1 ? [...L.filter] : [], repeat: 'none', notes: '' };
    const repeating = ev && ev.repeat && ev.repeat !== 'none';
    openModal(`
      <form class="sheet" id="event-form">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>${isNew ? 'New event' : 'Edit event'}</h2>
          <button type="submit" class="pill primary">Save</button>
        </div>
        <input class="big-input" name="title" placeholder="What's happening?" value="${esc(e.title)}" required autocomplete="off">
        <label class="field">Who</label>
        ${memberPicker(e.memberIds || [])}
        <div class="row">
          <label class="toggle"><input type="checkbox" name="allDay" ${e.allDay ? 'checked' : ''}><span></span> All day</label>
        </div>
        <div class="grid2">
          <label class="field">Starts<input type="date" name="date" value="${e.date}" required></label>
          <label class="field timed">From<input type="time" name="startTime" value="${e.startTime || start}"></label>
          <label class="field">Ends<input type="date" name="endDate" value="${e.endDate || e.date}"></label>
          <label class="field timed">To<input type="time" name="endTime" value="${e.endTime || endDefault}"></label>
        </div>
        <label class="field">Repeat
          <select name="repeat">${REPEATS.map(([v, l]) => `<option value="${v}" ${e.repeat === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </label>
        <label class="field">Notes<textarea name="notes" rows="2" placeholder="Optional">${esc(e.notes)}</textarea></label>
        ${isNew ? '' : `<div class="danger-zone">
          ${repeating ? `<button type="button" class="pill danger" data-del="one">Delete this day only</button>` : ''}
          <button type="button" class="pill danger" data-del="all">${repeating ? 'Delete all' : 'Delete event'}</button>
        </div>`}
      </form>`, (el) => {
      wirePicker(el);
      const form = $('#event-form', el);
      const syncAllDay = () => el.classList.toggle('is-allday', form.allDay.checked);
      form.allDay.addEventListener('change', syncAllDay);
      syncAllDay();
      form.date.addEventListener('change', () => { if (form.endDate.value < form.date.value) form.endDate.value = form.date.value; });
      if (isNew) setTimeout(() => form.title.focus(), 200);

      form.addEventListener('submit', (sub) => {
        sub.preventDefault();
        const data = {
          title: form.title.value.trim(),
          date: form.date.value,
          endDate: form.endDate.value && form.endDate.value >= form.date.value ? form.endDate.value : form.date.value,
          allDay: form.allDay.checked,
          startTime: form.allDay.checked ? null : form.startTime.value,
          endTime: form.allDay.checked ? null : form.endTime.value,
          memberIds: picked(el),
          repeat: form.repeat.value,
          notes: form.notes.value.trim(),
        };
        if (!data.title || !data.date) return;
        if (!data.allDay && data.endTime && data.endTime <= data.startTime && data.endDate === data.date) data.endTime = null;
        if (isNew) S.events.push({ id: Store.uid(), ...data });
        else Object.assign(ev, data);
        Store.save();
        closeModal();
        toast(isNew ? 'Event added' : 'Event updated');
        render();
      });
      $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.del === 'one') { ev.exceptions = [...(ev.exceptions || []), dateKey]; }
        else { const i = S.events.indexOf(ev); if (i >= 0) S.events.splice(i, 1); }
        Store.save(); closeModal(); toast('Deleted'); render();
      }));
    });
  }

  /* --- Chore editor --- */
  function openChoreModal(c) {
    const isNew = !c;
    const ch = c || { title: '', memberId: S.members[0] && S.members[0].id, stars: 1, days: [0, 1, 2, 3, 4, 5, 6] };
    openModal(`
      <form class="sheet" id="chore-form">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>${isNew ? 'New chore' : 'Edit chore'}</h2>
          <button type="submit" class="pill primary">Save</button>
        </div>
        <input class="big-input" name="title" placeholder="Chore name" value="${esc(ch.title)}" required autocomplete="off">
        <label class="field">Assigned to</label>
        ${memberPicker(ch.memberId ? [ch.memberId] : [], true)}
        <label class="field">Days</label>
        <div class="day-picker">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const d = (S.settings.weekStart + i) % 7; return `<button type="button" class="day-btn ${ch.days.includes(d) ? 'on' : ''}" data-dow="${d}">${D.DAYS_SHORT[d].slice(0, 2)}</button>`; }).join('')}</div>
        <label class="field">Reward</label>
        <div class="star-picker">${[1, 2, 3].map((n) => `<button type="button" class="star-btn ${ch.stars === n ? 'on' : ''}" data-stars="${n}">${'★'.repeat(n)}</button>`).join('')}</div>
        ${isNew ? '' : '<div class="danger-zone"><button type="button" class="pill danger" data-del>Delete chore</button></div>'}
      </form>`, (el) => {
      wirePicker(el);
      const form = $('#chore-form', el);
      $('.day-picker', el).addEventListener('click', (e) => { const b = e.target.closest('[data-dow]'); if (b) b.classList.toggle('on'); });
      $('.star-picker', el).addEventListener('click', (e) => { const b = e.target.closest('[data-stars]'); if (b) $$('[data-stars]', el).forEach((x) => x.classList.toggle('on', x === b)); });
      if (isNew) setTimeout(() => form.title.focus(), 200);
      form.addEventListener('submit', (sub) => {
        sub.preventDefault();
        const who = picked(el)[0];
        if (!who) { toast('Pick who this chore is for'); return; }
        const data = {
          title: form.title.value.trim(),
          memberId: who,
          days: $$('[data-dow].on', el).map((b) => Number(b.dataset.dow)),
          stars: Number(($('[data-stars].on', el) || { dataset: { stars: 1 } }).dataset.stars),
        };
        if (!data.title) return;
        if (!data.days.length) { toast('Pick at least one day'); return; }
        if (isNew) S.chores.push({ id: Store.uid(), ...data }); else Object.assign(c, data);
        Store.save(); closeModal(); render();
      });
      const del = $('[data-del]', el);
      if (del) del.addEventListener('click', () => {
        S.chores.splice(S.chores.indexOf(c), 1);
        Store.save(); closeModal(); render();
      });
    });
  }

  /* --- Meal editor --- */
  function openMealModal(key, focus) {
    const m = S.meals[key] || {};
    const d = D.parse(key);
    openModal(`
      <form class="sheet" id="meal-form">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>${D.longDate(d)}</h2>
          <button type="submit" class="pill primary">Save</button>
        </div>
        ${MEALS.map((k) => `<label class="field">${cap(k)}<input name="${k}" list="recipe-titles" value="${esc(m[k] || '')}" placeholder="—" autocomplete="off"></label>`).join('')}
        <datalist id="recipe-titles">${S.recipes.map((r) => `<option value="${esc(r.title)}">`).join('')}</datalist>
        ${S.recipes.length ? '<p class="muted small">Start typing to pick one of your recipes. Picked recipes open straight from the meal plan.</p>' : ''}
      </form>`, (el) => {
      const form = $('#meal-form', el);
      setTimeout(() => form[focus || 'dinner'].focus(), 200);
      form.addEventListener('submit', (sub) => {
        sub.preventDefault();
        const out = { refs: {} };
        MEALS.forEach((k) => {
          out[k] = form[k].value.trim();
          const r = out[k] && S.recipes.find((x) => x.title.trim().toLowerCase() === out[k].toLowerCase());
          if (r) { out.refs[k] = r.id; out[k] = r.title; }
        });
        if (MEALS.some((k) => out[k])) S.meals[key] = out; else delete S.meals[key];
        Store.save(); closeModal(); render();
      });
    });
  }

  function openTextPrompt(title, value, placeholder, onSave) {
    openModal(`
      <form class="sheet small" id="prompt-form">
        <div class="sheet-head">
          <button type="button" class="pill" data-close>Cancel</button>
          <h2>${esc(title)}</h2>
          <button type="submit" class="pill primary">Save</button>
        </div>
        <input class="big-input" name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" required autocomplete="off">
      </form>`, (el) => {
      const form = $('#prompt-form', el);
      setTimeout(() => form.v.focus(), 200);
      form.addEventListener('submit', (e) => { e.preventDefault(); const v = form.v.value.trim(); if (!v) return; closeModal(); onSave(v); });
    });
  }

  function confirmBox(msg, okLabel, onOk) {
    openModal(`
      <div class="sheet small">
        <h2 class="confirm-msg">${esc(msg)}</h2>
        <div class="confirm-actions">
          <button class="pill" data-close>Cancel</button>
          <button class="pill danger solid" id="confirm-ok">${esc(okLabel)}</button>
        </div>
      </div>`, (el) => {
      $('#confirm-ok', el).addEventListener('click', () => { closeModal(); onOk(); });
    });
  }

  /* --- Settings --- */
  async function openSettings() {
    const photos = await Photos.all();
    const urls = photos;
    const st = S.settings;
    openModal(`
      <div class="sheet wide" id="settings">
        <div class="sheet-head">
          <span></span><h2>Settings</h2>
          <button type="button" class="pill primary" data-close>Done</button>
        </div>

        <h3>Family</h3>
        <div class="members-edit">
          ${S.members.map((m) => `
            <div class="member-edit" data-mid="${m.id}">
              ${avatar(m)}
              <input value="${esc(m.name)}" data-mname="${m.id}" aria-label="Name">
              <div class="swatches">${Store.PALETTE.map((c) => `<button class="swatch ${c === m.color ? 'on' : ''}" style="--c:${c}" data-color="${c}" data-for="${m.id}" aria-label="Color"></button>`).join('')}</div>
              <button class="pill danger" data-remove-member="${m.id}">Remove</button>
            </div>`).join('')}
          <button class="pill" id="add-member">+ Add family member</button>
        </div>

        <h3>Display</h3>
        <div class="settings-grid">
          <label class="field">Week starts on
            <select id="s-week"><option value="0" ${st.weekStart === 0 ? 'selected' : ''}>Sunday</option><option value="1" ${st.weekStart === 1 ? 'selected' : ''}>Monday</option></select>
          </label>
          <label class="field">Clock
            <select id="s-24"><option value="0" ${!st.use24h ? 'selected' : ''}>12-hour</option><option value="1" ${st.use24h ? 'selected' : ''}>24-hour</option></select>
          </label>
          <label class="field">Photo frame after idle <span class="muted">(this screen)</span>
            <select id="s-idle">${[[0, 'Never'], [1, '1 minute'], [5, '5 minutes'], [10, '10 minutes'], [30, '30 minutes']].map(([v, l]) => `<option value="${v}" ${L.idleMinutes === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          </label>
          <label class="field">Change photo every
            <select id="s-photo">${[[6, '6 seconds'], [12, '12 seconds'], [30, '30 seconds'], [60, '1 minute']].map(([v, l]) => `<option value="${v}" ${st.photoSeconds === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          </label>
          <label class="toggle"><input type="checkbox" id="s-dim" ${st.nightDim ? 'checked' : ''}><span></span> Dim photo frame at night (10pm–6am)</label>
        </div>

        <h3>Photos <span class="muted">(${urls.length})</span></h3>
        <div class="photo-grid">
          ${urls.map((p) => `<div class="thumb" style="background-image:url(${p.url})"><button data-del-photo="${p.id}" aria-label="Remove photo">×</button></div>`).join('')}
          <label class="thumb add">+ Add photos<input type="file" id="photo-input" accept="image/*" multiple hidden></label>
        </div>
        ${urls.length ? '<button class="pill danger" id="clear-photos">Remove all photos</button>' : ''}

        <h3>Updates</h3>
        <div id="upd" class="upd muted">Checking…</div>

        <h3>Data</h3>
        <p class="muted">Everything is stored on your Umbrel and shared by every screen. Backups are a plain JSON file.</p>
        <div class="nav-group wrap">
          <button class="pill" id="export">Export backup</button>
          <label class="pill">Import backup<input type="file" id="import" accept="application/json" hidden></label>
          <button class="pill" id="sample">Load sample data</button>
          <button class="pill danger" id="fresh">Erase everything</button>
        </div>
      </div>`, (el) => {
      fillUpdates(el);
      const rerender = () => { renderFilter(); render(); };
      const reopen = () => { if (!root.classList.contains('hidden')) openSettings(); };

      $$('[data-mname]', el).forEach((inp) => inp.addEventListener('change', () => {
        const m = Store.member(inp.dataset.mname); m.name = inp.value.trim() || m.name; Store.save(); rerender(); reopen();
      }));
      $$('[data-color]', el).forEach((b) => b.addEventListener('click', () => {
        Store.member(b.dataset.for).color = b.dataset.color; Store.save(); rerender(); reopen();
      }));
      $$('[data-remove-member]', el).forEach((b) => b.addEventListener('click', () => {
        const m = Store.member(b.dataset.removeMember);
        confirmBox(`Remove ${m.name}? Their chores will be deleted too.`, 'Remove', () => {
          S.members.splice(S.members.indexOf(m), 1);
          S.chores = S.chores.filter((c) => c.memberId !== m.id); Store.state.chores = S.chores;
          S.events.forEach((ev) => { ev.memberIds = (ev.memberIds || []).filter((id) => id !== m.id); });
          L.filter = L.filter.filter((id) => id !== m.id);
          Store.saveLocal(); Store.save(); rerender(); reopen();
        });
      }));
      $('#add-member', el).addEventListener('click', () => {
        openTextPrompt('Add family member', '', 'Name', (name) => {
          const used = S.members.map((m) => m.color);
          const color = Store.PALETTE.find((c) => !used.includes(c)) || Store.PALETTE[S.members.length % Store.PALETTE.length];
          S.members.push({ id: Store.uid(), name, color });
          Store.save(); rerender(); reopen();
        });
      });

      const bind = (id, fn) => $(id, el).addEventListener('change', (e) => { fn(e.target); Store.save(); rerender(); resetIdle(); });
      bind('#s-week', (t) => { st.weekStart = Number(t.value); });
      bind('#s-24', (t) => { st.use24h = t.value === '1'; renderClock(); });
      bind('#s-idle', (t) => { L.idleMinutes = Number(t.value); Store.saveLocal(); });
      bind('#s-photo', (t) => { st.photoSeconds = Number(t.value); });
      bind('#s-dim', (t) => { st.nightDim = t.checked; });

      $('#photo-input', el).addEventListener('change', async (e) => {
        toast('Adding photos…');
        const n = await Photos.add(Array.from(e.target.files));
        toast(`Added ${n} photo${n === 1 ? '' : 's'}`);
        reopen();
      });
      $$('[data-del-photo]', el).forEach((b) => b.addEventListener('click', async () => { await Photos.remove(b.dataset.delPhoto); reopen(); }));
      const cp = $('#clear-photos', el);
      if (cp) cp.addEventListener('click', () => confirmBox('Remove all photos?', 'Remove all', async () => { await Photos.clear(); reopen(); }));

      $('#export', el).addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `cally-backup-${D.todayKey()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
      $('#import', el).addEventListener('change', async (e) => {
        try {
          const data = JSON.parse(await e.target.files[0].text());
          if (data && data.data && data.version !== undefined) Object.assign(data, data.data); // server state.json
          if (!Array.isArray(data.events) || !Array.isArray(data.members)) throw new Error('bad file');
          Store.replace(data); closeModal(); rerender(); toast('Backup restored');
        } catch (err) { toast('That file is not a Cally backup'); }
      });
      $('#sample', el).addEventListener('click', () => confirmBox('Replace everything with sample data? Export a backup first if you want to keep your own.', 'Load sample data', () => {
        Store.loadSample(); ui.listId = S.lists[0] && S.lists[0].id; Recipes.reset(); rerender(); toast('Sample data loaded');
      }));
      $('#fresh', el).addEventListener('click', () => confirmBox('Erase all events, chores, meals, recipes and lists on every screen? This cannot be undone.', 'Erase everything', () => {
        Store.startFresh(); ui.listId = S.lists[0] && S.lists[0].id; Recipes.reset(); rerender(); openSetup();
      }));
    });
  }
  $('#btn-settings').addEventListener('click', openSettings);

  function ago(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
    return `${Math.round(s / 86400)} day${s < 172800 ? '' : 's'} ago`;
  }
  const shortSha = (v) => (/^[0-9a-f]{40}$/.test(v || '') ? v.slice(0, 7) : v);

  async function fillUpdates(el) {
    const box = $('#upd', el);
    if (!box) return;
    let v;
    try { v = await (await fetch('api/version', { cache: 'no-store' })).json(); }
    catch { box.textContent = "Can't reach the Cally server right now."; return; }
    const u = v.update;
    if (!v.supervised || !u) {
      box.innerHTML = `Version <b>${esc(shortSha(v.appVersion))}</b>. Automatic updates run when Cally is installed on Umbrel.`;
      return;
    }
    box.innerHTML = `
      <div>Running <b>${esc(shortSha(u.current))}</b>${u.current === u.bundled ? ' (built into the app image)' : ''}${u.lastUpdate ? `, updated ${ago(u.lastUpdate)}` : ''}.</div>
      <label class="toggle"><input type="checkbox" id="s-auto" ${S.settings.autoUpdate !== false ? 'checked' : ''} ${u.enabled ? '' : 'disabled'}><span></span> Update automatically from GitHub</label>
      <div class="small">${u.enabled ? `Checks github.com/${esc(u.repo)} every few minutes. Screens reload by themselves after an update.` : 'Turned off on the server (AUTO_UPDATE=false).'}
        ${u.lastCheck ? ` Last checked ${ago(u.lastCheck)}.` : ''}</div>
      ${u.latest && u.latest !== u.current ? `<div class="small">Newest on GitHub: <b>${esc(shortSha(u.latest))}</b> ${esc(u.latestMessage || '')}</div>` : ''}
      ${u.lastError ? `<div class="form-error">${esc(u.lastError)}</div>` : ''}
      ${u.enabled ? '<button class="pill" id="upd-check">Check for updates now</button>' : ''}`;
    const auto = $('#s-auto', box);
    if (auto) auto.addEventListener('change', () => { S.settings.autoUpdate = auto.checked; Store.save(); });
    const btn = $('#upd-check', box);
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Checking…';
      try { await fetch('api/update/check', { method: 'POST' }); } catch { /* server restarting */ }
      setTimeout(() => { if ($('#upd', el)) fillUpdates(el); }, 5000);
    });
  }

  /* =====================================================
     PHOTO FRAME (screensaver)
     ===================================================== */
  const frame = $('#frame');
  const SCENES = [
    'linear-gradient(135deg,#2f6f62,#9fd3c7)', 'linear-gradient(135deg,#f2a65a,#e76f6f)',
    'linear-gradient(135deg,#5b8def,#b07cd8)', 'linear-gradient(135deg,#1f3b4d,#4cb8b0)',
    'linear-gradient(135deg,#c9a227,#e88bb4)',
  ];
  let frameUrls = [], frameIdx = 0, frameTimer = null, frameFlip = false;

  function nextUpcoming() {
    const now = D.nowHHMM();
    for (let i = 0; i < 7; i++) {
      const key = D.key(D.addDays(D.today(), i));
      const evs = Store.eventsOn(key).filter((e) => i > 0 || e.allDay || (e.endTime || e.startTime) >= now);
      if (evs.length) {
        const ev = evs.find((e) => !e.allDay) || evs[0];
        const when = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : D.DAYS[D.parse(key).getDay()];
        return `<span class="dot" style="--c:${Store.eventColor(ev)}"></span> ${esc(when)} · ${esc(timeLabel(ev))} · ${esc(ev.title)}`;
      }
    }
    return '';
  }

  function updateFrameText() {
    const now = new Date();
    $('#frame-clock').innerHTML = `${D.formatClock(now, S.settings.use24h)}${S.settings.use24h ? '' : `<small>${D.ampm(now)}</small>`}`;
    $('#frame-date').textContent = D.longDate(now);
    $('#frame-next').innerHTML = nextUpcoming();
    const h = now.getHours();
    frame.classList.toggle('night', S.settings.nightDim && (h >= 22 || h < 6));
  }

  function showNextPhoto() {
    const layers = [$('#frame-a'), $('#frame-b')];
    const on = layers[frameFlip ? 1 : 0], off = layers[frameFlip ? 0 : 1];
    const count = frameUrls.length || SCENES.length;
    const i = frameIdx++ % count;
    on.style.backgroundImage = frameUrls.length ? `url(${frameUrls[i]})` : SCENES[i];
    on.classList.add('on'); off.classList.remove('on');
    frameFlip = !frameFlip;
  }

  async function startFrame() {
    if (!frame.classList.contains('hidden')) return;
    const photos = await Photos.all();
    frameUrls = photos.sort(() => Math.random() - 0.5).map((p) => p.url);
    frameIdx = 0;
    updateFrameText();
    frame.classList.remove('hidden');
    showNextPhoto();
    frameTimer = setInterval(showNextPhoto, S.settings.photoSeconds * 1000);
  }

  function stopFrame() {
    if (frame.classList.contains('hidden')) return;
    clearInterval(frameTimer);
    frame.classList.add('hidden');
    $$('.frame-photo').forEach((l) => { l.classList.remove('on'); l.style.backgroundImage = ''; });
    frameUrls = [];
    resetIdle();
  }

  $('#btn-sleep').addEventListener('click', (e) => { e.stopPropagation(); startFrame(); });
  frame.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setTimeout(stopFrame, 50); });

  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    if (!L.idleMinutes) return;
    idleTimer = setTimeout(() => {
      if (root.classList.contains('hidden') && !Recipes.isCooking() && !$('#setup')) startFrame(); else resetIdle();
    }, L.idleMinutes * 60000);
  }
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => {
    if (frame.classList.contains('hidden')) resetIdle();
  }, { passive: true }));

  /* =====================================================
     Tick
     ===================================================== */
  setInterval(() => {
    renderClock();
    if (!frame.classList.contains('hidden')) updateFrameText();
    const today = D.todayKey();
    if (today !== ui.lastDay) {
      // midnight rollover: move "today" forward everywhere
      if (D.key(ui.cursor) === ui.lastDay) ui.cursor = D.today();
      if (ui.choreDay === ui.lastDay) ui.choreDay = today;
      ui.lastDay = today;
      if (root.classList.contains('hidden')) render();
    } else {
      const nl = $('.now-line');
      if (nl) nl.style.top = (D.minutes(D.nowHHMM()) / 60) * HOUR_PX + 'px';
    }
  }, 1000);

  // Re-render periodically so "past" styling and the photo frame's next-up stay fresh.
  setInterval(() => { if (root.classList.contains('hidden') && ui.tab === 'calendar') renderCalendar(); }, 5 * 60000);

  /* =====================================================
     Live sync with the server
     ===================================================== */
  let pendingRemote = false;
  function refreshFromRemote() {
    // Don't yank a form out from under someone mid-edit; apply when the sheet closes.
    if (!root.classList.contains('hidden')) { pendingRemote = true; return; }
    pendingRemote = false;
    L.filter = L.filter.filter((id) => Store.member(id));
    renderClock();
    renderFilter();
    render();
  }
  function afterOverlay() {
    if (pendingRemote && root.classList.contains('hidden')) refreshFromRemote();
    maybeReload();
  }
  new MutationObserver(afterOverlay).observe(root, { attributes: true, attributeFilter: ['class'] });

  /* When Cally itself is updated on the server, every screen reloads to pick it up. */
  let reloadPending = false;
  function maybeReload() {
    if (!reloadPending) return;
    if (!root.classList.contains('hidden') || Recipes.isCooking() || $('#setup')) return; // wait until they're done
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && a.value) return;
    try { sessionStorage.setItem('cally.updated', '1'); } catch { /* ignore */ }
    location.reload();
  }
  setInterval(maybeReload, 10000);

  /* =====================================================
     First run, sample data, connecting
     ===================================================== */
  function renderBanner() {
    const b = $('#banner');
    const show = Store.isReady() && Store.isSample() && !ui.hideSample && !$('#setup');
    b.innerHTML = show ? `
      <div class="banner">
        <span>👋 You're looking at <b>sample data</b>. Ready to add your own family?</span>
        <button class="pill primary" data-banner="setup">Set up my family</button>
        <button class="icon-btn small" data-banner="hide" aria-label="Hide for now">×</button>
      </div>` : '';
  }
  $('#banner').addEventListener('click', (e) => {
    const b = e.target.closest('[data-banner]');
    if (!b) return;
    if (b.dataset.banner === 'hide') { ui.hideSample = true; return renderBanner(); }
    confirmBox('Clear the sample events, chores, meals, recipes and lists, and set up your own family?', 'Clear & set up', () => {
      Store.startFresh(); ui.listId = S.lists[0] && S.lists[0].id; Recipes.reset(); renderFilter(); render(); openSetup();
    });
  });

  function openSetup() {
    if ($('#setup')) return;
    const people = [];
    const prefs = { weekStart: S.settings.weekStart, use24h: S.settings.use24h };
    let step = 1;
    const el = document.createElement('div');
    el.id = 'setup';
    el.className = 'setup';
    document.body.appendChild(el);
    renderBanner();

    const close = () => { el.remove(); renderFilter(); render(); maybeReload(); };
    const draw = () => {
      const dots = `<div class="setup-dots">${[1, 2, 3].map((n) => `<i class="${n === step ? 'on' : ''}"></i>`).join('')}</div>`;
      if (step === 1) {
        el.innerHTML = `<div class="setup-card center">
          <img src="icon.svg" class="setup-logo" alt="">
          <h1>Welcome to Cally</h1>
          <p class="muted">Your family's calendar, chores, meals and recipes, kept on your Umbrel and shared by every screen in the house.</p>
          <div class="setup-actions col">
            <button class="pill primary big" data-s="next">Set up my family</button>
            <button class="pill big" data-s="sample">Explore with sample data first</button>
          </div>${dots}</div>`;
      } else if (step === 2) {
        el.innerHTML = `<div class="setup-card">
          <h1>Who's in your family?</h1>
          <p class="muted">Everyone gets their own color on the calendar and their own chore chart.</p>
          <form class="add-item" id="setup-add">
            <input id="setup-name" placeholder="Name, e.g. Sam" autocomplete="off" maxlength="24" enterkeyhint="done">
            <button class="pill primary" type="submit">Add</button>
          </form>
          <div class="setup-people">
            ${people.map((m, i) => `<div class="member-edit">${avatar(m)}<b class="grow">${esc(m.name)}</b>
              <div class="swatches">${Store.PALETTE.map((c) => `<button class="swatch ${c === m.color ? 'on' : ''}" style="--c:${c}" data-scolor="${i}|${c}" aria-label="Color"></button>`).join('')}</div>
              <button class="icon-btn small" data-sremove="${i}" aria-label="Remove">×</button></div>`).join('') || '<p class="muted center">Add at least one person to continue.</p>'}
          </div>
          <div class="setup-actions">
            <button class="pill" data-s="back">Back</button>
            <button class="pill primary" data-s="next" ${people.length ? '' : 'disabled'}>Next</button>
          </div>${dots}</div>`;
        setTimeout(() => { const i = $('#setup-name'); if (i) i.focus(); }, 50);
      } else {
        el.innerHTML = `<div class="setup-card">
          <h1>A couple of preferences</h1>
          <label class="field">Week starts on</label>
          <div class="segmented big">
            <button class="${prefs.weekStart === 0 ? 'on' : ''}" data-pref="weekStart|0">Sunday</button>
            <button class="${prefs.weekStart === 1 ? 'on' : ''}" data-pref="weekStart|1">Monday</button>
          </div>
          <label class="field">Clock</label>
          <div class="segmented big">
            <button class="${!prefs.use24h ? 'on' : ''}" data-pref="use24h|0">12-hour (3:30 pm)</button>
            <button class="${prefs.use24h ? 'on' : ''}" data-pref="use24h|1">24-hour (15:30)</button>
          </div>
          <div class="setup-actions">
            <button class="pill" data-s="back">Back</button>
            <button class="pill primary" data-s="finish">Start using Cally</button>
          </div>${dots}</div>`;
      }
    };
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('#setup-name');
      const name = inp.value.trim();
      if (!name) return;
      const used = people.map((m) => m.color);
      people.push({ id: Store.uid(), name, color: Store.PALETTE.find((c) => !used.includes(c)) || Store.PALETTE[people.length % Store.PALETTE.length] });
      draw();
    });
    el.addEventListener('click', (e) => {
      const t = e.target;
      const col = t.closest('[data-scolor]');
      if (col) { const [i, c] = col.dataset.scolor.split('|'); people[Number(i)].color = c; return draw(); }
      const rm = t.closest('[data-sremove]');
      if (rm) { people.splice(Number(rm.dataset.sremove), 1); return draw(); }
      const pf = t.closest('[data-pref]');
      if (pf) { const [k, v] = pf.dataset.pref.split('|'); prefs[k] = k === 'use24h' ? v === '1' : Number(v); return draw(); }
      const b = t.closest('[data-s]');
      if (!b) return;
      const a = b.dataset.s;
      if (a === 'next') { step++; draw(); }
      else if (a === 'back') { step--; draw(); }
      else if (a === 'sample') {
        Store.loadSample(); ui.listId = S.lists[0] && S.lists[0].id;
        close(); toast('Sample data loaded. Set up your own family any time from the banner.');
      } else if (a === 'finish') {
        S.members.push(...people);
        Object.assign(S.settings, prefs, { setupDone: true, sample: false });
        Store.save();
        close();
        renderClock();
        toast("You're all set! Tap + to add your first event.");
      }
    });
    draw();
  }

  function showConnecting(on) {
    let el = $('#connecting');
    if (on && !el) {
      el = document.createElement('div');
      el.id = 'connecting';
      el.className = 'setup';
      el.innerHTML = `<div class="setup-card center"><img src="icon.svg" class="setup-logo" alt="">
        <h1>Connecting to Cally…</h1><p class="muted">Looking for your Cally server. If this takes a while, check that your Umbrel is on.</p>
        <div class="spinner"></div></div>`;
      document.body.appendChild(el);
    } else if (!on && el) el.remove();
  }

  function onReady() {
    showConnecting(false);
    renderBanner();
    if (Store.needsSetup()) openSetup();
  }

  Store.onChange(async (type) => {
    if (type === 'ready') onReady();
    else if (type === 'unreachable') { if (!Store.isReady()) showConnecting(true); }
    else if (type === 'app-updated') { reloadPending = true; maybeReload(); }
    else if (type === 'state') {
      if ($('#setup') && !Store.needsSetup() && !Store.isSample()) { $('#setup').remove(); }
      refreshFromRemote();
    }
    else if (type === 'online' || type === 'offline') $('#conn').classList.toggle('hidden', type === 'online');
    else if (type === 'photos' && !frame.classList.contains('hidden')) {
      const photos = await Photos.all();
      frameUrls = photos.sort(() => Math.random() - 0.5).map((p) => p.url);
    }
  });

  Recipes.init({
    S, Store, D, $, $$, esc, cap, toast, openModal, closeModal, confirmBox, render, goTab,
    setMeal, addToGroceries, groceryListName, openGroceryPicker, afterOverlay,
    shrinkImage: (f, max) => Photos.shrink(f, max),
  });

  renderClock();
  renderFilter();
  render();
  resetIdle();
  Store.connect();
  try {
    if (sessionStorage.getItem('cally.updated')) { sessionStorage.removeItem('cally.updated'); setTimeout(() => toast('Cally was updated ✨'), 600); }
  } catch { /* ignore */ }
})();
