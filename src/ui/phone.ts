/** What a phone or a tablet needs beyond phone.css. Nothing here acts on a computer with a mouse. */
import '../phone.css';

/** Too narrow for a sheet of paper: the text takes the width of the screen. */
export const narrow = matchMedia('(max-width: 700px)');
/** No room for the finished pages beside the text (the same width as in style.css). */
export const noPane = matchMedia('(max-width: 1000px)');
export const touch = matchMedia('(pointer: coarse)');

/** The on-screen keyboard lies over the page on an iPhone, so the app takes the part of the screen that is left. `typing` is told when the keyboard comes and goes. */
export function fitKeyboard(typing: (up: boolean) => void, resized: () => void) {
  const v = window.visualViewport;
  if (!v) return;
  let up = false,
    tall = 0,
    wide = 0;
  const fit = () => {
    if (!touch.matches || v.scale > 1.05) return; // Zoomed in with two fingers: leave everything where it is.
    if (v.width !== wide) {
      wide = v.width;
      tall = 0;
    }
    tall = Math.max(tall, v.height, innerHeight);
    const now = tall - v.height > 150,
      root = document.documentElement;
    root.style.setProperty('--seen', `${Math.round(v.height)}px`);
    if (now && window.scrollY) scrollTo(0, 0);
    if (now !== up) {
      up = now;
      document.body.classList.toggle('kbd', up);
      typing(up);
    }
    resized();
  };
  v.addEventListener('resize', fit);
  v.addEventListener('scroll', () => {
    if (up && v.scale <= 1.05 && window.scrollY) scrollTo(0, 0);
  });
  fit();
}

/** Two fingers make the finished pages larger or smaller. While they move, the pages are only stretched; `set` draws them anew. */
export function pinch(host: HTMLElement, on: () => boolean, get: () => number, set: (z: number) => void) {
  let from = 0,
    z0 = 1,
    k = 1,
    x = 0,
    y = 0,
    left = 0,
    top = 0;
  const pages = () => [...host.children] as HTMLElement[],
    gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  host.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 2 || !on()) return;
      e.preventDefault();
      const r = host.getBoundingClientRect();
      from = gap(e.touches);
      z0 = get();
      k = 1;
      x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      y = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      left = host.scrollLeft;
      top = host.scrollTop;
      for (const p of pages())
        p.style.transformOrigin = `${left + x - p.offsetLeft + host.offsetLeft}px ${top + y - p.offsetTop + host.offsetTop}px`;
    },
    { passive: false },
  );
  host.addEventListener(
    'touchmove',
    (e) => {
      if (!from || e.touches.length !== 2) return;
      e.preventDefault();
      k = Math.min(3, Math.max(1, (z0 * gap(e.touches)) / from)) / z0;
      for (const p of pages()) p.style.transform = `scale(${k})`;
    },
    { passive: false },
  );
  const end = () => {
    if (!from) return;
    from = 0;
    for (const p of pages()) p.style.transform = p.style.transformOrigin = '';
    if (Math.abs(k - 1) < 0.02) return;
    set(z0 * k);
    host.scrollLeft = (left + x) * k - x;
    host.scrollTop = (top + y) * k - y;
  };
  host.addEventListener('touchend', end);
  host.addEventListener('touchcancel', end);
}
