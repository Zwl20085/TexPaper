import { convertMetafileToSvg } from 'emf-converter';

/** An EMF or WMF as SVG, or null. Without these limits the converter squashes drawings over 8192 units and stops after 200,000 steps. */
export async function metafileToSvg(d: Uint8Array): Promise<string | null> {
  const o = { maxWidth: 8192, maxHeight: 8192, maxRecords: 1e8 },
    buf = d.slice().buffer;
  return (
    (await convertMetafileToSvg(buf, { ...o, viewport: 'frame' }).catch(() => null)) ??
    (await convertMetafileToSvg(buf, o).catch(() => null))
  );
}
