/** What happens to very large pictures: each kind gets the way that keeps it looking the same in print. */
import type { ShrinkReport } from './shrinksvg';

/** `vector`: a drawing that is still a drawing. `photo`: fewer or better packed dots. `picture`: a drawing that had to become a picture. `same`: it could not be made smaller. */
export type Shrunk = {
  name: string;
  how: 'vector' | 'photo' | 'picture' | 'same';
  before: number;
  after: number;
  w: number;
  /** How wide it was, when it was made narrower. */ wide?: number;
};
export type Tell = (e: { start: string; size: number } | Shrunk) => void;

/** A page is 7.16 in wide, so 4300 dots across are 600 dpi, the most that IEEE asks for. */
export const PRINT = 4300;
/** Bytes from which a picture made of dots counts as very large, and a drawing as worth the work. */
export const LARGE = 8e6,
  LARGE_SVG = 2e6;

type Answer = { svg?: string | null; report?: ShrinkReport };
/** Asks the worker, so that the window goes on reacting. */
const aside = (x: string | Uint8Array) =>
  new Promise<Answer>((ok) => {
    const w = new Worker(new URL('./shrink.worker.ts', import.meta.url), { type: 'module' }),
      end = (r: Answer) => {
        w.terminate();
        ok(r);
      };
    w.onmessage = (e: MessageEvent<Answer>) => end(e.data);
    w.onerror = () => end({});
    w.postMessage(x);
  });
/** The same drawing in fewer bytes, or null when that is not possible. */
export async function shrinkDrawing(svg: string): Promise<string | null> {
  const r = await aside(svg);
  return r.svg && r.svg.length < svg.length * 0.9 ? r.svg : null;
}
/** A large EMF or WMF as SVG, or null. */
export const metafileAside = async (d: Uint8Array) => (await aside(d)).svg ?? null;

const blob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));
/** True when a photo packed as JPEG shows no difference: hardly a dot is off by more than 3 %, and none by more than 12 %. */
async function same(b: Blob, d: Uint8ClampedArray, w: number, h: number): Promise<boolean> {
  const i = await createImageBitmap(b),
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { alpha: false, willReadFrequently: true })!;
  g.drawImage(i, 0, 0);
  i.close();
  const e = g.getImageData(0, 0, w, h).data;
  let off = 0;
  for (let k = 0; k < d.length; k += 4) {
    const m = Math.max(Math.abs(d[k] - e[k]), Math.abs(d[k + 1] - e[k + 1]), Math.abs(d[k + 2] - e[k + 2]));
    if (m > 30) return false;
    if (m > 8) off++;
  }
  return off < d.length / 4 / 200;
}
/** Dots beyond 600 dpi over the whole page go. A photo becomes a JPEG where that shows no difference; line art and screenshots stay exact. */
export async function shrinkDots(
  img: HTMLImageElement | HTMLCanvasElement,
  before: number,
): Promise<{ data: Uint8Array; mime: 'image/png' | 'image/jpeg'; w: number; h: number } | null> {
  const w0 = img instanceof HTMLImageElement ? img.naturalWidth : img.width,
    h0 = img instanceof HTMLImageElement ? img.naturalHeight : img.height,
    k = Math.min(1, PRINT / w0, 6000 / h0),
    w = Math.max(1, Math.round(w0 * k)),
    h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { alpha: false, willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  let best = await blob(c, 'image/png');
  if (!best) return null;
  if (best.size > 3e6) {
    const d = g.getImageData(0, 0, w, h).data;
    for (const q of [0.95, 0.98, 1]) {
      const j = await blob(c, 'image/jpeg', q);
      if (!j || j.size > best.size * 0.7) break;
      if (await same(j, d, w, h)) {
        best = j;
        break;
      }
    }
  }
  return best.size < before * 0.9
    ? { data: new Uint8Array(await best.arrayBuffer()), mime: best.type as 'image/png', w, h }
    : null;
}
