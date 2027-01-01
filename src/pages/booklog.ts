import type { Node as PMNode } from 'prosemirror-model';
import type { Assets } from '../files/assets';
import { usedAssets } from '../files/storage';
import { toLatex } from '../latex/export';
import { isBook } from '../model/layout';
import { isFinal } from '../model/final';
import type { Engine } from './engine';

/** What LaTeX says about the whole book: the Word file takes its page numbers from there. Empty for a paper, and when it cannot be built. */
export const bookLog = async (doc: PMNode, engine: Engine, assets: Assets): Promise<string> =>
  isBook(doc)
    ? ((
        await engine
          .compile(toLatex(doc, { trace: true, final: isFinal(doc) }).tex, assets, usedAssets(doc), false, true)
          .catch(() => null)
      )?.log ?? '')
    : '';
