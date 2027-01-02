// The page behind desktop/job.js: what the command line and AI agents ask for and only a page can do.
import { Assets } from '../files/assets';
import { bookLog } from '../pages/booklog';
import { Engine } from '../pages/engine';
import { toLatex } from '../latex/export';
import { openFile, toZip } from '../files/storage';

interface Done {
  info: Record<string, unknown>;
  files: Record<string, Uint8Array>;
}
async function job(kind: string, data: Uint8Array, name: string): Promise<Done> {
  if (kind === 'picture') {
    const { convertPicture } = await import('../files/pictures'),
      { data: d, preview: _p, orig, ...info } = await convertPicture(data, name, '', () => {});
    return {
      info: { ...info, ...(orig ? { orig: { name: orig.name, mime: orig.mime } } : {}) },
      files: { picture: d, ...(orig ? { orig: orig.data } : {}) },
    };
  }
  const assets = new Assets(),
    { doc, missing, left = [] } = await openFile(new File([data as BlobPart], name), assets);
  if (kind === 'open')
    return {
      info: { missing: [...missing, ...left] },
      files: { paper: new Uint8Array(await (await toZip(doc, assets)).arrayBuffer()) },
    };
  const { toDocx } = await import('../docx/export'),
    { rawPictures } = await import('../pages/rawpics');
  const engine = new Engine(),
    raws = await rawPictures(doc, toLatex(doc).tex, engine, assets),
    r = await toDocx(doc, (n) => assets.get(n), raws, await bookLog(doc, engine, assets));
  return {
    info: { warnings: [...missing.map((m) => `Missing picture: ${m}`), ...r.warnings] },
    files: { docx: r.blob },
  };
}
Object.assign(window, {
  job: async (kind: string, name: string) =>
    job(kind, new Uint8Array(await (await fetch('/job/in')).arrayBuffer()), name).catch((e) => ({
      info: { error: String((e as Error)?.message ?? e) },
      files: {},
    })),
});
