/* Persistent state in localStorage, plus recurrence logic. */
(function () {
  const KEY = 'cally.v1';
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  const PALETTE = ['#e76f6f', '#5b8def', '#8bc47a', '#b07cd8', '#f2a65a', '#4cb8b0', '#e88bb4', '#c9a227', '#7a8794'];

  function seed() {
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
    const meals = {};
    const dinners = ['Tacos', 'Spaghetti & meatballs', 'Stir fry', 'Homemade pizza', 'Salmon & rice', 'Burgers', 'Soup & grilled cheese'];
    for (let i = 0; i < 7; i++) {
      meals[k(i)] = { breakfast: i % 2 ? 'Oatmeal' : 'Pancakes', lunch: i < 5 ? 'Sandwiches' : 'Leftovers', dinner: dinners[i], snack: '' };
    }
    const lists = [
      { id: uid(), name: 'Groceries', items: ['Milk', 'Eggs', 'Bananas', 'Bread', 'Coffee', 'Tortillas'].map((text) => ({ id: uid(), text, done: false })) },
      { id: uid(), name: 'To-do', items: ['Call plumber', 'Return library books', 'Sign permission slip'].map((text) => ({ id: uid(), text, done: false })) },
      { id: uid(), name: 'Packing', items: [] },
    ];
    return {
      members, events, chores, choreDone: {}, meals, lists,
      settings: { weekStart: 0, use24h: false, idleMinutes: 10, filter: [], view: 'week', photoSeconds: 12, nightDim: true },
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        const d = seed();
        // fill missing top-level keys for forward compatibility
        for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
        s.settings = { ...d.settings, ...s.settings };
        return s;
      }
    } catch (e) { console.warn('Could not load saved data', e); }
    return seed();
  }

  const state = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { console.warn('Could not save', e); }
  }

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
    const f = state.settings.filter;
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

  function reset() {
    const fresh = seed();
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, fresh);
    save();
  }

  function replace(data) {
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, seed(), data);
    save();
  }

  window.Store = {
    state, save, uid, PALETTE, occursOn, eventsOn, member, eventColor,
    choresFor, isDone, toggleDone, starsEarned, reset, replace,
  };
})();
