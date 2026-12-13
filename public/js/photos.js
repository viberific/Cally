/* Photos are stored on the Cally server so every screen shows the same slideshow. */
(function () {
  /* Downscale a picked image before upload so storage and Wi-Fi stay happy. */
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

  async function ok(r) { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; }

  const Photos = {
    shrink,
    async add(files) {
      let n = 0;
      for (const f of files) {
        try {
          const blob = await shrink(f);
          await ok(await fetch('api/photos', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob }));
          n++;
        } catch (e) { console.warn('Skipped photo', f.name, e); }
      }
      return n;
    },
    /* -> [{ id, url }] */
    async all() {
      try {
        const list = await (await ok(await fetch('api/photos', { cache: 'no-store' }))).json();
        return list.map((p) => ({ id: p.id, url: `api/photos/${encodeURIComponent(p.id)}` }));
      } catch (e) { return []; }
    },
    async remove(id) { await ok(await fetch(`api/photos/${encodeURIComponent(id)}`, { method: 'DELETE' })); },
    async clear() { await ok(await fetch('api/photos', { method: 'DELETE' })); },
  };

  window.Photos = Photos;
})();
