import type { Node as PMNode } from 'prosemirror-model';
import type { Assets } from '../files/assets';
import { usedAssets } from '../files/storage';
import { toLatex } from '../latex/export';
import { isBook } from '../model/layout';
import { isFinal } from '../model/final';
import { type Engine, texError } from './engine';

/**
 * What LaTeX says about the whole book: the Word file takes its page numbers from there. Empty for a paper, and when it cannot be built.
 * What LaTeX does not accept is left out, as in the PDF; pages counted up to the first mistake would be wrong.
 */
export async function bookLog(doc: PMNode, engine: Engine, assets: Assets): Promise<string> {
  if (!isBook(doc)) return '';
  const skip = new Set<number>();
  for (let k = 0; k < 9; k++) {
    const t = toLatex(doc, { trace: true, final: isFinal(doc), skip }),
      r = await engine.compile(t.tex, assets, usedAssets(doc), false, true).catch(() => null),
      err = r && texError(r.log);
    if (!r) return '';
    if (!err) return r.log;
    let pos = -1;
    for (const [n, p] of t.lines) if (n <= err.line) pos = p;
    if (pos < 0 || skip.has(pos) || doc.nodeAt(pos)?.type.name === 'bibliography') return '';
    skip.add(pos);
  }
  return '';
}
