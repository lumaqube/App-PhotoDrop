// Draws a PhotoDrop print template on a canvas. Shared by the phone page and
// the booth screen, so what the customer sees on the phone is what prints.
(function () {
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (!r) { ctx.rect(x, y, w, h); return; }
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function fillText(tx, ctx, vars) {
    const text = tx.text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    if (!text.trim()) return;
    ctx.save();
    ctx.font = `${tx.weight || 'normal'} ${tx.size || 40}px ${tx.font || 'Segoe UI, sans-serif'}`;
    ctx.fillStyle = tx.color || '#000';
    ctx.textAlign = tx.align || 'left';
    ctx.textBaseline = 'alphabetic';
    if (tx.shadow) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 12; }
    ctx.fillText(text, tx.x, tx.y);
    ctx.restore();
  }

  // How many different photos a template takes (the strip uses each photo twice).
  function photoCount(t) {
    return new Set(t.slots.map((s, i) => s.photo ?? i)).size;
  }

  // t: template; images: loaded images in order (fewer than needed = repeated,
  // none = numbered grey boxes); vars: { title, date, name }.
  function render(canvas, t, images, scale, vars = {}) {
    canvas.width = Math.round(t.width * scale);
    canvas.height = Math.round(t.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = t.background || '#fff';
    ctx.fillRect(0, 0, t.width, t.height);
    t.slots.forEach((s, i) => {
      const n = s.photo ?? i;
      const img = images.length ? images[n % images.length] : null;
      ctx.save();
      roundRect(ctx, s.x, s.y, s.w, s.h, s.radius || 0);
      ctx.clip();
      if (img) {
        // cover: fill the slot, crop the rest, centred
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        const r = Math.max(s.w / iw, s.h / ih);
        const w = iw * r, h = ih * r;
        ctx.drawImage(img, s.x + (s.w - w) / 2, s.y + (s.h - h) / 2, w, h);
      } else {
        ctx.fillStyle = '#d1d5db'; ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = '#9ca3af'; ctx.font = `${Math.min(s.w, s.h) * 0.25}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n + 1), s.x + s.w / 2, s.y + s.h / 2);
      }
      ctx.restore();
    });
    if (t._overlay) ctx.drawImage(t._overlay, 0, 0, t.width, t.height);
    (t.texts || []).forEach(tx => fillText(tx, ctx, vars));
  }

  const cache = new Map();
  function loadImage(src) {
    if (cache.has(src)) return cache.get(src);
    const p = new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
    p.catch(() => cache.delete(src));
    cache.set(src, p);
    return p;
  }

  function dateText(locale) {
    return new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  window.PD = { render, photoCount, loadImage, dateText };
})();
