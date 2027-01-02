/** The open paper: what every part of the window works on. */
import { type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { numberingKey } from '../editor/plugins';
import { Assets } from '../files/assets';
import { type Kept } from '../files/webfile';
import { schema } from '../model/schema';
import { Engine } from '../pages/engine';
import { type Made } from '../pages/pageedit';

export const N = schema.nodes;
export const M = schema.marks;
export const assets = new Assets();
export let view: EditorView;
export const setView = (v: EditorView) => {
  view = v;
};
export const num = () => numberingKey.getState(view.state)!.num;
export const desktop = 'desktop' in window;
export const run = (c: Command) => {
  c(view.state, view.dispatch, view);
  view.focus();
};

/** What more than one part of the window changes. A name that only its own file changes is a `let` there. */
export const app = {
  paperId: '',
  paperName: 'Untitled paper',
  /** On the website: the file that Save goes back to, once it is known. */ file: null as Kept | null,
  made: null as Made | null,
  /** A jump from the pages of the whole book leaves them as they are; typing builds the chapter again. */
  fromPages: false as boolean,
  /** Another chapter is on screen, and the finished pages have not followed yet. */ behind: false as boolean,
  savedAt: 0,
  rev: '',
  engine: null as Engine | null,
  /** The page each part of the book starts on, from the last time the whole book was built. */
  bookPages: [] as number[],
  /** The numbers LaTeX gave to labels in LaTeX code, from the same build. */ labels: new Map<string, string>(),
};
