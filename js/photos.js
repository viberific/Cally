/* Photo storage in IndexedDB (photos are too big for localStorage). */
(function () {
  const DB = 'cally-photos', STORE = 'photos';
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  function tx(mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : undefined);
      t.onerror = () => reject(t.error);
    }));
  }

  /* Downscale a picked image so storage stays reasonable. */
  function shrink(file, max = 1920) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Not an image')); };
      img.src = url;
    });
  }

  const Photos = {
    async add(files) {
      let n = 0;
      for (const f of files) {
        try {
          const blob = await shrink(f);
          await tx('readwrite', (s) => s.put({ id: Store.uid(), blob, added: Date.now() }));
          n++;
        } catch (e) { console.warn('Skipped photo', f.name, e); }
      }
      return n;
    },
    all() { return tx('readonly', (s) => s.getAll()).catch(() => []); },
    remove(id) { return tx('readwrite', (s) => s.delete(id)); },
    clear() { return tx('readwrite', (s) => s.clear()); },
  };

  window.Photos = Photos;
})();
