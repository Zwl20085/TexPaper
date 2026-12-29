// Large drawings are read and made smaller here, so that the window goes on reacting.
import { shrinkSvg } from './shrinksvg';

/** The converter also paints a copy that nobody looks at here, and that takes nearly all of its time. A picture cut out of that copy needs it, so then it is painted after all. */
async function fromMetafile(d: Uint8Array): Promise<string | null> {
  const { metafileToSvg } = await import('./metafile'),
    P = OffscreenCanvasRenderingContext2D.prototype,
    { stroke, fill } = P;
  P.stroke = P.fill = () => {};
  try {
    const s = await metafileToSvg(d);
    if (!s?.includes('<image')) return s;
  } finally {
    P.stroke = stroke;
    P.fill = fill;
  }
  return metafileToSvg(d);
}
self.onmessage = async (e: MessageEvent<string | Uint8Array>) => {
  if (typeof e.data !== 'string') return void self.postMessage({ svg: await fromMetafile(e.data).catch(() => null) });
  try {
    const { svg, report } = shrinkSvg(e.data);
    self.postMessage({ svg, report });
  } catch (x) {
    self.postMessage({ why: (x as Error).message });
  }
};
