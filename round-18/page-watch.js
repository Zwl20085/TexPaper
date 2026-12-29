// Paste into the console of the editor page. It notes how long the window stands still and how late letters appear. Nothing leaves the computer.
(() => {
  let last = performance.now(), log = [], keys = [], from = last;
  setInterval(() => { const n = performance.now(); if (n - last > 200) log.push([Math.round((last - from) / 100) / 10, Math.round(n - last)]); last = n; }, 20);
  document.addEventListener('keydown', (e) => { const t = e.timeStamp; requestAnimationFrame(() => setTimeout(() => keys.push(performance.now() - t))); }, true);
  // Call svgStart() just before choosing the file or pressing the button, and svgStop('name') when the result shows.
  window.svgStart = () => { log = []; keys = []; from = performance.now(); return 'go'; };
  window.svgStop = (name = '') => { const k = keys.sort((a, b) => a - b), p = (f) => (k.length ? Math.round(k[Math.min(k.length - 1, Math.floor(k.length * f))]) : '-'); const m = performance.memory; return `${name}: ${((performance.now() - from) / 1000).toFixed(1)} s | longest standstill ${(Math.max(0, ...log.map((x) => x[1])) / 1000).toFixed(1)} s, all ${(log.reduce((a, x) => a + x[1], 0) / 1000).toFixed(1)} s | ${k.length} keys: median ${p(0.5)} ms, 95% ${p(0.95)} ms, longest ${p(1)} ms | memory ${m ? Math.round(m.usedJSHeapSize / 1e6) : '?'} MB`; };
  return 'watching';
})();
