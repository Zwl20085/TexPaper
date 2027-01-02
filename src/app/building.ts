/** Building the finished pages with LaTeX while the author types. */
import { type Node as PMNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import { chapterKey, isWhole, nowAt } from '../editor/bookview';
import { goTo } from '../editor/plugins';
import { usedAssets } from '../files/storage';
import { toLatex } from '../latex/export';
import { isBook, sections } from '../model/book';
import { layoutOf } from '../model/layout';
import { isFinal } from '../model/final';
import { computeNumbering, dangling } from '../model/numbering';
import { type BuildResult, Engine, texError, texLost, texOverfull, texPages, texTall } from '../pages/engine';
import { type Made } from '../pages/pageedit';
import { logDialog } from '../ui/dialogs';
import { buildInfo } from './bars';
import { unclosed } from './equations';
import { checkInfo } from './pagesetup';
import { paperNo } from './papers';
import { app, assets, num, view } from './state';
import { followText, inPane, pages, pdf, second, showPages, view$ } from './views';

export let build: BuildResult | null = null;
let lines: [number, number][] = [];
export let buildT: ReturnType<typeof setTimeout> | undefined;

/** Somebody is typing on the finished page: it is set again at once, and once more in the ordinary way when the hands rest. */
const live = () => !!pages?.on && inPane() && !second.open;
let restT: ReturnType<typeof setTimeout> | undefined;
const wholeBook = () => live() && isBook(view.state.doc) && isWhole(view.state);
let going = false;
let again = false;
let bulk: Engine | null = null;

/** One build after the other, each with the newest text. In a whole book only the chapter with the cursor is set; contents, index and later page numbers follow when the hands rest. */
async function liveBuild() {
  if (going) {
    again = true;
    return;
  }
  going = true;
  try {
    do {
      again = false;
      if (wholeBook()) await compileChapter();
      else await compile(false, false);
    } while (again && live());
  } finally {
    going = false;
  }
}

async function compileChapter() {
  const doc = view.state.doc,
    { list, at } = chapterKey.getState(view.state)!,
    s = list[at];
  if (!pages?.place(at, list.length) || !s || (s.kind !== 'chapter' && s.kind !== 'part') || !app.bookPages[at]) return;
  app.engine ??= new Engine();
  const where = new Map<PMNode, number>();
  doc.forEach((n, p) => where.set(n, p));
  const scope = scopeOf(doc),
    mine = paperNo,
    t = toLatex(doc, {
      only: { from: s.from, to: s.to, page: app.bookPages[at] },
      labels: app.labels,
      final: scope.final,
      skip: new Set([...skipped.keys()].flatMap((n) => where.get(n) ?? [])),
    });
  // Something LaTeX does not accept: the whole build that follows names the problem.
  const r = await app.engine.compile(t.tex, assets, usedAssets(doc), true).catch(() => null);
  if (!r?.pdf || mine !== paperNo || texError(r.log) || !live()) return;
  const n = texPages(r.log),
    was = pages!.place(at, list.length);
  await pdf!.show(
    r.pdf,
    { doc, scope, parts: [{ from: s.from, to: s.to, page: 0, count: -1 }], slot: at } satisfies Made,
    () => pages!.place(at, list.length),
  );
  if (n && was && n !== was.count && s.kind === 'chapter')
    for (let i = at + 1; i < app.bookPages.length; i++) app.bookPages[i] += n - was.count;
}

const scopeOf = (doc: PMNode): Made['scope'] => {
  const targets = num().targets,
    l = layoutOf(doc);
  return {
    top: isBook(doc) ? (l.paper === 'a4' ? 122 : 98) : undefined,
    final: l.markup === 'final',
    label: (id) => targets.get(id)?.num ?? '',
  };
};

export function schedule(ms = 450) {
  clearTimeout(restT);
  if (live() && ms === 450 && app.paperId) {
    clearTimeout(buildT);
    buildT = setTimeout(() => void liveBuild(), 25);
    restT = setTimeout(() => void compile(), wholeBook() ? 2500 : 1200);
    return;
  }
  if (!(view$.pdf || second.open) || !app.paperId) return;
  clearTimeout(buildT);
  buildT = setTimeout(() => void compile(false, false), ms);
}

/** The pages on screen no longer belong to the text, as after going back to an older version: they are made again. */
export function renew() {
  build = null;
  app.behind = true;
  schedule(50);
}

export const skipped = new Map<PMNode, string>();
let lastPre = '';
export let lastOnly = false;
let countT: ReturnType<typeof setTimeout> | undefined;
const readPages = (doc: PMNode, log: string) => {
  const p = [...log.matchAll(/TEXPAPER \d+ (\d+)/g)].map((m) => Number(m[1]));
  if (p.length === sections(doc).filter((s) => s.kind === 'part' || s.kind === 'chapter').length)
    app.bookPages = [1, ...p];
  for (const m of log.matchAll(/TLABEL \{([^{}]*)\} (\S+)/g)) app.labels.set(m[2], m[1]);
};

/** Which sheets each part of a book is printed on, as the whole build reports it. */
const partsOf = (doc: PMNode, log: string): Made['parts'] => {
  const l = sections(doc),
    p = [0, ...[...log.matchAll(/TEXPAPER \d+ \d+ (\d+)/g)].map((m) => Number(m[1]))],
    end = /TEXPAPEREND (\d+)/.exec(log);
  if (end) p.push(Number(end[1]));
  return p.length === l.length
    ? l.map((s, i) => ({ from: s.from, to: s.to, page: p[i], count: i + 1 < p.length ? p[i + 1] - p[i] : -1 }))
    : [{ from: 0, to: doc.content.size, page: 0, count: -1 }];
};

/** While nothing is typed, the whole book is built once out of sight, so that chapters show their real page numbers. */
async function countPages() {
  const doc = view.state.doc,
    mine = paperNo;
  if (!app.engine || !isBook(doc) || app.bookPages.length || asking) return;
  if (!app.engine.idle) {
    countT = setTimeout(() => void countPages(), 2500); // it must not push out a build with new text
    return;
  }
  const r = await app.engine
    .compile(toLatex(doc, { trace: true, final: isFinal(doc) }).tex, assets, usedAssets(doc))
    .catch(() => null);
  if (!r || mine !== paperNo || app.bookPages.length) return;
  readPages(doc, r.log);
  if (app.bookPages.length && !asking) schedule(100); // a chapter would take the place of the whole book
}

/** Builds that the author asked for and that are not ready yet. */
let asking = 0;
let started = 0;
let shown = 0;

/** Everything, as the author asked for it. Gives the result of this very build, null when there is none. */
export async function compileAll(): Promise<BuildResult | null> {
  // A chapter build that still waits would take the place of the whole book.
  clearTimeout(buildT);
  clearTimeout(countT);
  asking++;
  try {
    return await compile(true);
  } finally {
    asking--;
  }
}

/** What the status line said last about a finished build. */
let said: { no: number; text: string; bad: boolean } | null = null;
let busy = 0;
/** A build that was overtaken says nothing. When no other one runs, the line must not go on saying “Building…”. */
async function compile(all = false, calm = true): Promise<BuildResult | null> {
  busy++;
  try {
    return await compileNow(all, calm);
  } finally {
    if (!--busy && /^(Building…|Updating contents)/.test(buildInfo.textContent ?? '')) {
      const s = said?.no === paperNo ? said : null;
      buildInfo.textContent = s?.text ?? '';
      buildInfo.classList.toggle('bad', !!s?.bad);
    }
  }
}

async function compileNow(all: boolean, calm: boolean): Promise<BuildResult | null> {
  const turn = ++started;
  app.engine ??= new Engine();
  const quick = live() && !all && !calm;
  const doc = view.state.doc;
  const at = new Map<PMNode, number>();
  doc.forEach((n, p) => at.set(n, p));
  for (const n of skipped.keys()) if (!at.has(n)) skipped.delete(n);
  if (doc.attrs.preamble !== lastPre) {
    skipped.clear();
    lastPre = doc.attrs.preamble;
  }
  const broken = () =>
    doc.forEach((n) => {
      const m = n.type.name === 'raw_block' ? unclosed(n.attrs.latex) : null;
      if (m) skipped.set(n, m);
    });
  broken();
  const now = isBook(doc) && !all && !isWhole(view.state) ? nowAt(view.state) : undefined,
    only =
      now && now.kind !== 'end'
        ? { from: now.from, to: now.to, page: app.bookPages[chapterKey.getState(view.state)!.at] ?? 1 }
        : undefined;
  const opts = () => ({
    only,
    labels: app.labels,
    trace: isBook(doc) && !only,
    skip: new Set([...skipped.keys()].map((n) => at.get(n)!)),
    final: isFinal(doc),
  });
  const mine = paperNo;
  let t = toLatex(doc, opts());
  if (build?.pdf && build.tex === t.tex && !needFig() && (quick || !build.quick)) {
    shown = turn;
    followText();
    return build;
  }
  const own = wholeBook() && !all,
    eng = own ? (bulk ??= new Engine()) : app.engine;
  /* a book takes seconds, and typing must not wait for it */ buildInfo.textContent = own
    ? 'Updating contents and page numbers…'
    : 'Building…';
  const figs = figKey();
  try {
    let r = await eng.compile(t.tex, assets, usedAssets(doc), quick, all);
    if (!r || mine !== paperNo) return null;
    let err = texError(r.log);
    const first = r;
    for (let k = 0; err && k < 8 && !stopSkips; k++) {
      let pos = -1;
      for (const [n, p] of t.lines) if (n <= err.line) pos = p;
      const n = pos >= 0 ? doc.nodeAt(pos) : null;
      if (!n || n.type.name === 'bibliography' || skipped.has(n) || doc.resolve(pos).index(0) < 5) break;
      skipped.set(n, err.message);
      t = toLatex(doc, opts());
      const again = await eng.compile(t.tex, assets, usedAssets(doc), quick, all);
      if (!again || mine !== paperNo) return null;
      r = again;
      err = texError(r.log);
    }
    if (err) {
      skipped.clear();
      broken();
      r = first;
      err = texError(r.log);
    }
    if (isBook(doc) && !only) readPages(doc, r.log);
    if (own && live() && view.state.doc !== doc) return null; // typed on meanwhile: the next rest builds it again
    if (turn < shown) return r; // a newer one is on the screen already
    shown = turn;
    // One chapter in place of the book, or the other way round: the page somebody was on is another one now.
    if (isBook(doc) && (all || lastOnly !== !!only)) app.behind = true;
    lastOnly = !!only;
    if (only && !app.bookPages.length) {
      clearTimeout(countT);
      countT = setTimeout(() => void countPages(), 2500);
    }
    const same = !!build?.quick && build.tex === r.tex && !!build.pdf;
    build = r;
    app.made = {
      doc,
      scope: scopeOf(doc),
      parts: only
        ? [{ from: only.from, to: only.to, page: 0, count: -1 }]
        : isBook(doc)
          ? partsOf(doc, r.log)
          : [{ from: 0, to: doc.content.size, page: 0, count: -1 }],
    };
    lines = t.lines;
    lastFigs = figs;
    const gone = err ? [] : texLost(r.log),
      wide = err ? null : texOverfull(r.log),
      tall = err ? null : texTall(r.log),
      bad = [...skipped][0],
      lost = dangling(doc, num().targets, isFinal(doc)).length;
    buildInfo.classList.toggle(
      'bad',
      !!err || !r.pdf || !!t.unsupported.length || !!wide || !!tall || !!gone.length || !!bad || !!lost,
    );
    if (r.pdf) {
      second.pdf();
      if (!same) await showPages();
    }
    pageCount = texPages(r.log);
    const pages = `${pageCount || '?'} page${pageCount === 1 ? '' : 's'}`;
    buildInfo.textContent = err
      ? `LaTeX problem: ${err.message}`
      : bad
        ? `LaTeX problem: ${bad[1]}. Left out of the PDF: ${skipped.size} item${skipped.size > 1 ? 's' : ''}. Click to go there`
        : !r.pdf
          ? 'LaTeX could not build this version'
          : lost
            ? `${lost} reference${lost > 1 ? 's point' : ' points'} at something that was deleted (??). Click to go there`
            : t.unsupported.length
              ? `Not available in the PDF font: ${t.unsupported.slice(0, 8).join(' ')}`
              : gone.length
                ? `LaTeX code points at something that is not in the paper (??): ${gone.slice(0, 3).join(', ')}`
                : tall
                  ? `A figure, table or algorithm is ${Math.round(tall.pt)} pt too tall for the page and is cut off: click to see it`
                  : wide
                    ? `Too wide for its column by ${Math.round(wide.pt)} pt: click to see it`
                    : `${pages}${only ? ' in this chapter' : ''} · built in ${(r.ms / 1000).toFixed(1)} s`;
    said = { no: paperNo, text: buildInfo.textContent, bad: buildInfo.classList.contains('bad') };
    buildInfo.title = buildInfo.classList.contains('bad') ? 'Click to go to the problem' : 'Click for the LaTeX log';
    onBuilt();
    return r;
  } catch (e) {
    buildInfo.textContent = `LaTeX engine: ${(e as Error).message}`;
    buildInfo.classList.add('bad');
    return null;
  }
}

export let pageCount = 0;
const stopSkips = false;
const onBuilt = () => {
  checkInfo();
};
let lastFigs = '';
const figKey = () => [...usedAssets(view.state.doc)].map((n) => `${n}:${assets.get(n)?.data.length}`).join();
const needFig = () => figKey() !== lastFigs;

export function showProblem() {
  const bad = [...skipped.keys()][0];
  if (bad) {
    let p = -1;
    view.state.doc.forEach((n, o) => {
      if (n === bad) p = o;
    });
    if (p >= 0) return goTo(view, p);
  }
  const lost = dangling(view.state.doc, num().targets, isFinal(view.state.doc))[0];
  if (lost !== undefined && !texError(build?.log ?? '')) {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, lost)).scrollIntoView());
    (view.nodeDOM(lost) as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
    return view.focus();
  }
  const e = build && (texError(build.log) ?? texTall(build.log) ?? texOverfull(build.log));
  if (e?.line) {
    let pos = -1;
    for (const [n, p] of lines) if (n <= e.line) pos = p;
    if (pos >= 0) {
      goTo(view, pos);
      return;
    }
  }
  void logDialog(build?.log ?? 'Not built yet.');
}
