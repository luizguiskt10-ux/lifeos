// Life OS · ambiente vivo (veja fx/ambient.css). Não toca em nenhum dado: só visual.
(() => {
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(hover: none)').matches;
  const layer = document.createElement('div');
  layer.className = 'amb'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div class="wash"></div><div class="spot"></div>';
  const fx = document.querySelector('.fx');
  fx ? fx.after(layer) : document.body.prepend(layer);
  root.classList.add('amb-on');

  // cores do tema, relidas quando o tema muda
  let pal = [];
  const toRGB = (s) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = s; const h = c.fillStyle; return h.startsWith('#') ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : (h.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number); };
  const readPal = () => { const cs = getComputedStyle(root); pal = ['--cy', '--bl', '--vi'].map((k) => toRGB(cs.getPropertyValue(k).trim() || '#888')); };
  readPal();
  new MutationObserver(readPal).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const mix = (t) => { const n = pal.length, x = ((t % n) + n) % n, i = Math.floor(x), f = x - i, a = pal[i], b = pal[(i + 1) % n], e = f * f * (3 - 2 * f); return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * e)).join(',')})`; };

  // cursor (com atraso suave) e posição relativa dentro de cada superfície
  let tx = innerWidth * 0.6, ty = innerHeight * 0.35, x = tx, y = ty, lastMove = 0;
  const SURF = '.card,.tile,.cta,.tl-b';
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY; lastMove = performance.now();
    root.classList.remove('amb-idle');
    const el = e.target.closest?.(SURF);
    if (el) {
      if (!el.querySelector(':scope > .amb-glow')) { const g = document.createElement('i'); g.className = 'amb-glow'; g.setAttribute('aria-hidden', 'true'); el.prepend(g); }
      const r = el.getBoundingClientRect(); el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`); }
  }, { passive: true });

  // laço leve: ~30 fps, pausa com a aba escondida
  let raf = 0, prev = 0;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - prev < 33) return; prev = now;
    const t = now / 1000;
    const k = t / 9;                              // uma volta pelas 3 cores a cada ~27 s
    root.style.setProperty('--amb-a', mix(k));
    root.style.setProperty('--amb-b', mix(k + 1.2));
    if (touch || reduce || now - lastMove > 6000) {   // sem mouse: a luz passeia sozinha
      tx = innerWidth * (0.55 + 0.3 * Math.sin(t * 0.13)); ty = innerHeight * (0.4 + 0.25 * Math.cos(t * 0.11));
      if (!touch && now - lastMove > 6000) root.classList.add('amb-idle');
    }
    x += (tx - x) * 0.08; y += (ty - y) * 0.08;
    root.style.setProperty('--amb-x', `${x.toFixed(1)}px`); root.style.setProperty('--amb-y', `${y.toFixed(1)}px`);
  };
  const run = () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(tick); };
  document.addEventListener('visibilitychange', run);
  run();
})();
