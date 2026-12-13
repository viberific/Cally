/* Persistent state in localStorage, plus recurrence logic. */
(function () {
  const KEY = 'cally.v1';
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  const PALETTE = ['#e76f6f', '#5b8def', '#8bc47a', '#b07cd8', '#f2a65a', '#4cb8b0', '#e88bb4', '#c9a227', '#7a8794'];

  /* A brand-new household: no people yet, so the setup wizard runs. */
  function emptyState(settings = {}) {
    return {
      members: [], events: [], chores: [], choreDone: {}, meals: {}, recipes: [],
      lists: [{ id: uid(), name: 'Groceries', items: [] }, { id: uid(), name: 'To-do', items: [] }],
      settings: { ...DEFAULT_SETTINGS, ...settings, setupDone: false, sample: false },
    };
  }
  const seed = () => emptyState();

  /* Sample household so people can try Cally before entering their own. */
  function sampleData() {
    const t = D.today();
    const k = (n) => D.key(D.addDays(t, n));
    const mom = uid(), dad = uid(), ava = uid(), leo = uid();
    const members = [
      { id: mom, name: 'Mom', color: '#e76f6f' },
      { id: dad, name: 'Dad', color: '#5b8def' },
      { id: ava, name: 'Ava', color: '#b07cd8' },
      { id: leo, name: 'Leo', color: '#8bc47a' },
    ];
    const ev = (title, date, startTime, endTime, memberIds, extra = {}) => ({
      id: uid(), title, date, endDate: date, allDay: !startTime, startTime, endTime,
      memberIds, repeat: 'none', notes: '', ...extra,
    });
    const events = [
      ev('Soccer practice', k(0), '16:30', '17:30', [leo], { repeat: 'weekly' }),
      ev('Team standup', k(0), '09:00', '09:30', [dad], { repeat: 'weekdays' }),
      ev('Piano lesson', k(1), '15:30', '16:15', [ava], { repeat: 'weekly' }),
      ev('Dentist', k(2), '10:00', '11:00', [mom, leo]),
      ev('Family movie night', k(3), '19:00', '21:00', [mom, dad, ava, leo], { repeat: 'weekly' }),
      ev('Grandma visiting', k(5), null, null, [mom, dad, ava, leo], { endDate: k(7) }),
      ev('Book club', k(4), '19:30', '21:00', [mom]),
      ev('Science fair', k(9), '13:00', '15:00', [ava]),
      ev('Trash day', k(1), null, null, [dad], { repeat: 'weekly' }),
      ev('Yoga', k(-1), '07:00', '08:00', [mom], { repeat: 'weekly' }),
      ev('Birthday party', k(12), '14:00', '17:00', [leo]),
    ];
    const ALL = [0, 1, 2, 3, 4, 5, 6];
    const chore = (title, memberId, stars, days = ALL) => ({ id: uid(), title, memberId, stars, days });
    const chores = [
      chore('Make bed', ava, 1), chore('Feed the cat', ava, 2),
      chore('Practice piano', ava, 2, [1, 2, 3, 4, 5]),
      chore('Make bed', leo, 1), chore('Put away toys', leo, 1),
      chore('Water plants', leo, 2, [0, 3]),
      chore('Unload dishwasher', mom, 1), chore('Meal prep', mom, 2, [0]),
      chore('Take out trash', dad, 1, [1, 4]), chore('Walk the dog', dad, 1),
    ];
    const recipe = (title, extra) => ({
      id: uid(), title, imageId: null, servings: 4, prepMins: null, cookMins: null, tags: [],
      ingredients: [], steps: [], notes: '', sourceUrl: '', favorite: false, createdAt: Date.now(), ...extra,
    });
    const recipes = [
      recipe('Weeknight Chicken Tacos', {
        prepMins: 15, cookMins: 15, tags: ['Dinner', 'Mexican', 'Quick'], favorite: true, color: '#f2a65a',
        ingredients: ['1 1/2 lb boneless chicken thighs', '2 tbsp olive oil', '1 tbsp chili powder', '1 tsp ground cumin',
          '1/2 tsp garlic powder', '1 tsp salt', '1 lime', '8 small tortillas', '1 cup shredded lettuce', '1/2 cup salsa', '1/2 cup sour cream'],
        steps: ['Toss the chicken with the olive oil, chili powder, cumin, garlic powder and salt.',
          'Cook in a hot skillet over medium-high heat, 5–6 minutes per side, until cooked through.',
          'Rest for 5 minutes, then slice thinly and squeeze the lime over the top.',
          'Warm the tortillas in a dry pan or wrapped in foil in the oven.',
          'Fill each tortilla with chicken, lettuce, salsa and a spoonful of sour cream.'],
        notes: 'Kids like to build their own: put everything out in bowls.',
      }),
      recipe('Spaghetti & Meatballs', {
        prepMins: 20, cookMins: 30, tags: ['Dinner', 'Italian'], color: '#e76f6f',
        ingredients: ['1 lb ground beef', '1/2 cup breadcrumbs', '1/4 cup grated parmesan', '1 egg', '2 cloves garlic, minced',
          '1 tsp salt', '1 jar (24 oz) marinara sauce', '1 lb spaghetti', 'Fresh basil, to serve'],
        steps: ['Mix the beef, breadcrumbs, parmesan, egg, garlic and salt. Roll into 1 1/2 inch balls.',
          'Brown the meatballs in a large pan, about 8 minutes, turning often.',
          'Pour in the marinara, cover and simmer for 20 minutes.',
          'Meanwhile cook the spaghetti in salted boiling water until al dente. Drain.',
          'Serve the meatballs and sauce over the spaghetti with basil and extra parmesan.'],
      }),
      recipe('Sheet-Pan Pizza', {
        prepMins: 15, cookMins: 18, tags: ['Dinner', 'Family favorite'], favorite: true, color: '#b07cd8',
        ingredients: ['1 lb pizza dough, at room temperature', '2 tbsp olive oil', '3/4 cup pizza sauce',
          '2 cups shredded mozzarella', '1/2 cup pepperoni', '1 tsp dried oregano'],
        steps: ['Heat the oven to 475°F (245°C). Oil a rimmed sheet pan.',
          'Stretch the dough to the edges of the pan. If it springs back, wait 5 minutes and try again.',
          'Spread the sauce, then the mozzarella, pepperoni and oregano.',
          'Bake 15–18 minutes until the crust is golden and the cheese bubbles.',
          'Cool 5 minutes, then cut into squares.'],
      }),
      recipe('Overnight Oats', {
        servings: 2, prepMins: 5, cookMins: null, tags: ['Breakfast', 'Make ahead'], color: '#8bc47a',
        ingredients: ['1 cup rolled oats', '1 cup milk', '1/2 cup yogurt', '1 tbsp maple syrup', '1/2 cup berries'],
        steps: ['Stir the oats, milk, yogurt and maple syrup together in two jars.', 'Refrigerate overnight.', 'Top with berries in the morning.'],
      }),
    ];
    const [tacos, spaghetti, pizza, oats] = recipes;
    const meals = {};
    const dinners = [tacos, spaghetti, 'Stir fry', pizza, 'Salmon & rice', 'Burgers', 'Soup & grilled cheese'];
    for (let i = 0; i < 7; i++) {
      const d = dinners[i];
      meals[k(i)] = {
        breakfast: i % 2 ? oats.title : 'Pancakes', lunch: i < 5 ? 'Sandwiches' : 'Leftovers',
        dinner: typeof d === 'string' ? d : d.title, snack: '',
        refs: { ...(i % 2 ? { breakfast: oats.id } : {}), ...(typeof d === 'string' ? {} : { dinner: d.id }) },
      };
    }
    const lists = [
      { id: uid(), name: 'Groceries', items: ['Milk', 'Eggs', 'Bananas', 'Bread', 'Coffee', 'Tortillas'].map((text) => ({ id: uid(), text, done: false })) },
      { id: uid(), name: 'To-do', items: ['Call plumber', 'Return library books', 'Sign permission slip'].map((text) => ({ id: uid(), text, done: false })) },
      { id: uid(), name: 'Packing', items: [] },
    ];
    return {
      members, events, chores, choreDone: {}, meals, lists, recipes,
      settings: { ...DEFAULT_SETTINGS, setupDone: true, sample: true },
    };
  }

  /* Defaults for any keys missing from saved/remote data (forward compatibility). */
  const DEFAULT_SETTINGS = { weekStart: 0, use24h: false, photoSeconds: 12, nightDim: true, autoUpdate: true };
  function fill(s) {
    for (const k of ['members', 'events', 'chores', 'lists', 'recipes']) if (!Array.isArray(s[k])) s[k] = [];
    for (const k of ['choreDone', 'meals']) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
    s.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
    return s;
  }

  let hadCache = false;
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { hadCache = true; return fill(JSON.parse(raw)); }
    } catch (e) { console.warn('Could not load cached data', e); }
    return seed();
  }

  const state = load();

  /* Per-screen preferences: not shared between devices. */
  const LOCAL_KEY = 'cally.device';
  const local = (() => {
    const d = { filter: [], view: 'week', idleMinutes: 10 };
    try { return { ...d, ...JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}') }; } catch { return d; }
  })();
  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(local)); } catch (e) { /* ignore */ }
  }

  function cache() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { console.warn('Could not cache', e); }
  }

  /* ---------- server sync ----------
     The server holds the shared copy. Every change is cached locally and pushed
     (debounced). Other screens are told about changes over Server-Sent Events
     and pull the new copy. If two screens edit at the same moment, the last save wins. */
  const clientId = uid();
  const listeners = [];
  let version = 0, dirty = false, pushTimer = null, online = null;
  let ready = false, appVersion = null;

  // "ready" = we know what the shared data is (or we have a cached copy to show while offline).
  function markReady() { if (!ready) { ready = true; emit('ready'); } }

  function emit(type) { listeners.forEach((cb) => { try { cb(type); } catch (e) { console.error(e); } }); }
  function setOnline(v) { if (v !== online) { online = v; emit(v ? 'online' : 'offline'); } }

  function save() {
    cache();
    dirty = true;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 300);
  }

  async function push() {
    pushTimer = null;
    try {
      const r = await fetch('api/state', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: state, clientId }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      version = (await r.json()).version;
      dirty = false;
      setOnline(true);
    } catch (e) {
      setOnline(false);
      pushTimer = setTimeout(push, 5000); // keep retrying until the server is back
    }
  }

  function applyRemote(data) {
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, fill(data));
    cache();
    emit('state');
  }

  async function pull() {
    try {
      const r = await fetch('api/state', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setOnline(true);
      if (j.data == null) { // brand-new server: upload what we have
        dirty = true; markReady(); return push();
      }
      if (dirty) return markReady(); // our unsent edits win; push() will send them
      version = j.version;
      applyRemote(j.data);
      markReady();
    } catch (e) {
      setOnline(false);
      if (hadCache) markReady();
      else emit('unreachable');
    }
  }

  function connect() {
    if (!('EventSource' in window)) { setInterval(pull, 15000); return pull(); }
    const es = new EventSource('api/events');
    es.addEventListener('hello', (e) => {
      setOnline(true);
      const v = JSON.parse(e.data).appVersion;
      if (appVersion && v && v !== appVersion) emit('app-updated'); // Cally was updated: reload
      appVersion = appVersion || v;
      if (dirty) { if (!pushTimer) push(); return; }
      if (JSON.parse(e.data).version !== version || !version) pull();
    });
    es.addEventListener('state', (e) => {
      const d = JSON.parse(e.data);
      if (d.by !== clientId && d.version > version) pull();
    });
    es.addEventListener('photos', () => emit('photos'));
    es.onerror = () => { setOnline(false); if (!ready && !hadCache) emit('unreachable'); };
    pull();
  }

  function onChange(cb) { listeners.push(cb); }

  /* Does an event occur on a given date key? */
  function occursOn(ev, key) {
    const span = D.daysBetween(ev.date, ev.endDate || ev.date); // multi-day length
    if (key < ev.date) return false;
    if (ev.until && key > ev.until) return false;
    if (ev.exceptions && ev.exceptions.includes(key)) return false;
    const day = D.parse(key), start = D.parse(ev.date);
    switch (ev.repeat) {
      case 'daily': return true;
      case 'weekdays': return day.getDay() >= 1 && day.getDay() <= 5;
      case 'weekly': {
        const diff = D.daysBetween(ev.date, key) % 7;
        return diff >= 0 && diff <= span;
      }
      case 'biweekly': {
        const diff = D.daysBetween(ev.date, key) % 14;
        return diff >= 0 && diff <= span;
      }
      case 'monthly': return day.getDate() === start.getDate();
      case 'yearly': return day.getDate() === start.getDate() && day.getMonth() === start.getMonth();
      default: return key <= (ev.endDate || ev.date);
    }
  }

  function visible(ev) {
    const f = local.filter;
    if (!f || !f.length) return true;
    if (!ev.memberIds || !ev.memberIds.length) return true;
    return ev.memberIds.some((id) => f.includes(id));
  }

  /* Events on a date, sorted: all-day first, then by start time. */
  function eventsOn(key) {
    return state.events
      .filter((ev) => visible(ev) && occursOn(ev, key))
      .sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return D.minutes(a.startTime) - D.minutes(b.startTime) || a.title.localeCompare(b.title);
      });
  }

  function member(id) { return state.members.find((m) => m.id === id); }

  function eventColor(ev) {
    const m = ev.memberIds && ev.memberIds.length ? member(ev.memberIds[0]) : null;
    return m ? m.color : '#7a8794';
  }

  function choresFor(memberId, key) {
    const dow = D.parse(key).getDay();
    return state.chores.filter((c) => c.memberId === memberId && (!c.days || c.days.includes(dow)));
  }
  const doneKey = (choreId, key) => `${choreId}|${key}`;
  function isDone(choreId, key) { return !!state.choreDone[doneKey(choreId, key)]; }
  function toggleDone(choreId, key) {
    const k = doneKey(choreId, key);
    if (state.choreDone[k]) delete state.choreDone[k]; else state.choreDone[k] = true;
    save();
  }
  function starsEarned(memberId, fromKey, toKey) {
    let total = 0;
    for (const k of Object.keys(state.choreDone)) {
      const [cid, day] = k.split('|');
      if (day < fromKey || day > toKey) continue;
      const c = state.chores.find((x) => x.id === cid);
      if (c && c.memberId === memberId) total += c.stars || 1;
    }
    return total;
  }

  function swap(next) {
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, next);
    save();
  }
  const keepPrefs = () => ({ weekStart: state.settings.weekStart, use24h: state.settings.use24h, photoSeconds: state.settings.photoSeconds, nightDim: state.settings.nightDim, autoUpdate: state.settings.autoUpdate });
  /* Wipe everything (the setup wizard runs next). */
  function startFresh() { swap(emptyState(keepPrefs())); }
  function loadSample() { swap(sampleData()); }
  function replace(data) { swap(fill({ ...emptyState(), ...data })); }

  /* Is this the sample household? (Older versions created it automatically, without the flag.) */
  function isSample() {
    if (state.settings.sample) return true;
    if (state.settings.setupDone) return false;
    const names = state.members.map((m) => m.name).sort().join(',');
    return names === 'Ava,Dad,Leo,Mom' && state.events.some((e) => e.title === 'Soccer practice');
  }
  function needsSetup() { return !state.members.length && !state.settings.setupDone; }

  window.Store = {
    state, local, save, saveLocal, connect, onChange, isOnline: () => online, isReady: () => ready, uid,
    startFresh, loadSample, isSample, needsSetup, PALETTE, occursOn, eventsOn, member, eventColor,
    choresFor, isDone, toggleDone, starsEarned, replace,
  };
})();
