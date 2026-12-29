// The parts of the editor used here were written for a page. Only the author's name needs something from it.
let name = '';
/** Whose name stands on tracked changes made from here. */
export const setAuthor = (n: string) => {
  name = n
    .replace(/[\0-\x1f{}\\;]/g, '')
    .trim()
    .slice(0, 60);
};
if (typeof window === 'undefined') {
  const g = globalThis as Record<string, unknown>;
  g.window = {};
  Object.defineProperty(g, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => (k === 'author' ? name : null), setItem() {}, removeItem() {} },
  });
}
