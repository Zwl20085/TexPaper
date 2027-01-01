import type { EditorView } from 'prosemirror-view';

let halt: (() => void) | undefined;
/**
 * Scrolls until the place `top` gives stands `want` pixels below the edge of the window, and stays there.
 * In the whole book a block gets its real height only near the window, so a single scroll misses. A key, a click or the wheel ends it.
 */
export function holdAt(view: EditorView, top: () => number | null, want: number) {
  halt?.();
  const box = view.dom.closest<HTMLElement>('.canvas'),
    kinds = ['wheel', 'pointerdown', 'keydown', 'touchstart'];
  if (!box) return;
  let frame = 0,
    calm = 0,
    n = 0;
  const end = () => {
    cancelAnimationFrame(frame);
    for (const k of kinds) removeEventListener(k, end, true);
    halt = undefined;
  };
  const go = () => {
    const y = view.isDestroyed ? null : top();
    if (y === null) return end();
    const was = box.scrollTop,
      off = y - box.getBoundingClientRect().top - want;
    if (Math.abs(off) >= 2) box.scrollTop += off;
    calm = box.scrollTop === was ? calm + 1 : 0;
    if (calm > 5 || ++n > 60) return end();
    frame = requestAnimationFrame(go);
  };
  for (const k of kinds) addEventListener(k, end, { capture: true, passive: true });
  halt = end;
  go();
}
/** Where a place of the text is in the window. */
export const topOf = (view: EditorView, pos: number): number | null => {
  try {
    return view.coordsAtPos(Math.min(pos, view.state.doc.content.size)).top;
  } catch {
    return null;
  }
};
