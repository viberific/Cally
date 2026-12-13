/* Date helpers. All calendar dates are local "YYYY-MM-DD" keys. */
(function () {
  const pad = (n) => String(n).padStart(2, '0');

  const D = {
    MONTHS: ['January', 'February', 'March', 'April', 'May', 'June', 'July',
      'August', 'September', 'October', 'November', 'December'],
    DAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    DAYS_SHORT: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],

    key(d) {
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },
    parse(key) {
      const [y, m, d] = key.split('-').map(Number);
      return new Date(y, m - 1, d);
    },
    today() {
      const n = new Date();
      return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    },
    todayKey() { return D.key(new Date()); },
    addDays(d, n) {
      const r = new Date(d);
      r.setDate(r.getDate() + n);
      return r;
    },
    addMonths(d, n) {
      const r = new Date(d.getFullYear(), d.getMonth() + n, 1);
      const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
      r.setDate(Math.min(d.getDate(), last));
      return r;
    },
    sameDay(a, b) { return D.key(a) === D.key(b); },
    startOfWeek(d, weekStart) {
      const diff = (d.getDay() - weekStart + 7) % 7;
      return D.addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -diff);
    },
    daysBetween(aKey, bKey) {
      return Math.round((D.parse(bKey) - D.parse(aKey)) / 86400000);
    },
    minutes(hhmm) {
      if (!hhmm) return 0;
      const [h, m] = hhmm.split(':').map(Number);
      return h * 60 + m;
    },
    formatTime(hhmm, use24h) {
      if (!hhmm) return '';
      const [h, m] = hhmm.split(':').map(Number);
      if (use24h) return `${pad(h)}:${pad(m)}`;
      const ampm = h >= 12 ? 'pm' : 'am';
      const h12 = h % 12 || 12;
      return m === 0 ? `${h12}${ampm}` : `${h12}:${pad(m)}${ampm}`;
    },
    formatClock(date, use24h) {
      const h = date.getHours(), m = date.getMinutes();
      if (use24h) return `${pad(h)}:${pad(m)}`;
      return `${h % 12 || 12}:${pad(m)}`;
    },
    ampm(date) { return date.getHours() >= 12 ? 'PM' : 'AM'; },
    longDate(d) {
      return `${D.DAYS[d.getDay()]}, ${D.MONTHS[d.getMonth()]} ${d.getDate()}`;
    },
    nowHHMM() {
      const n = new Date();
      return `${pad(n.getHours())}:${pad(n.getMinutes())}`;
    },
    pad,
  };

  window.D = D;
})();
