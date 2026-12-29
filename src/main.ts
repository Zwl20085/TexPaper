import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import 'prosemirror-tables/style/tables.css';
import 'katex/dist/katex.min.css';
import './style.css';
import { AllSelection, EditorState, NodeSelection, TextSelection, type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { closeHistory, history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, isInTable, mergeCells, splitCell, tableEditing, toggleHeaderRow } from 'prosemirror-tables';
import { DOMSerializer, type MarkType, type Node as PMNode } from 'prosemirror-model';
import * as I from 'lucide';
import { Assets } from './assets';
import { authorHue, blankDoc, docFromJSON, makeTable, newId, schema, type FigImage } from './schema';
import { computeNumbering, dangling } from './numbering';
import { layoutOf, pageText, splitJournal, slim, type Layout } from './layout';
import { Sheets, type Spot } from './sheets';
import { checkPaper, headerName, journalLayout, journalOf, journalPaper, JOURNALS, type Journal } from './journals';
import { decimals, find, findKey, gapText, goTo, jump, numbering, numberingKey, placeholders } from './plugins';
import { nodeViews } from './nodeviews';
import * as C from './commands';
import { Engine, texError, texLost, texTall, texOverfull, type BuildResult } from './engine';
import { PdfView } from './pdfview';
import { toLatex } from './latex/export';
import { katexMacros } from './latex/parse';
import { setMacros } from './math';
import { clearRescue, deletePaper, findAsset, listPapers, loadPaper, openFile, paperRev, putRescue, savePaper, takeRescue, toZip, usedAssets } from './storage';
import { Ribbon, type Tab } from './ui/ribbon';
import { h, icon, modal, plain, popup, primary, toast } from './ui/dom';
import { citeDialog, confirmDialog, equationDialog, infoDialog, listDialog, logDialog, paraDialog, textDialog, xrefDialog } from './ui/dialogs';
import { fillCells, fillFromHtml, gridCells, isGrid, readHtml, reflow, rtfPictures, splitRefs, tableFromGrid } from './paste';
import * as T from './track';
import { readBackup, Recorder, thin, type Backup, type Point } from './backup';
import { rawLog, rawPictures } from './rawpics';
import { parseLatex } from './latex/parse';
import { sampleDoc } from './sample';

const N = schema.nodes, M = schema.marks;
const assets = new Assets(); let paperId = ''; let paperName = 'Untitled paper'; let view: EditorView; let handle: FileSystemFileHandle | null = null;
let build: BuildResult | null = null; let lines: [number, number][] = [];
const recorder = new Recorder(() => T.author.name, () => { const u = usedAssets(view.state.doc); return [...assets.map.values()].filter((a) => u.has(a.name)); }, () => backupUi());
const num = () => numberingKey.getState(view.state)!.num;
const run = (c: Command) => { c(view.state, view.dispatch, view); view.focus(); };

// ---------- layout ----------
const nameBox = h('input', { class: 'name', 'aria-label': 'Paper name', spellcheck: false, onchange: () => { paperName = nameBox.value.trim() || 'Untitled paper'; nameBox.value = paperName; recorder.rename(paperName); dirty(); } });
const saved = h('span', { class: 'saved', role: 'status' }); const words = h('span'); const buildInfo = h('button', { class: 'build', type: 'button', onclick: () => showProblem() }); const trackInfo = h('button', { class: 'build', type: 'button', title: 'Turn Track Changes on or off', onclick: () => void toggleTracking() }); const backInfo = h('button', { class: 'build', type: 'button', onclick: () => void backupClick() }); const checkBtn = h('button', { class: 'build', type: 'button', hidden: true, title: 'Compare this paper with the rules of the journal', onclick: () => void checkList() }); const zoomLab = h('span', { class: 'zl' });
const page = h('div', { class: 'page' }); const canvas = h('main', { class: 'canvas' }, page); const outline = h('nav', { class: 'outline', 'aria-label': 'Navigation' }); const pdfHost = h('div', { class: 'pdfhost' }); const splitter = h('div', { class: 'splitter', role: 'separator', 'aria-orientation': 'vertical' });
const pdfPane = h('aside', { class: 'pdfpane' }, h('div', { class: 'ph' }, h('b', {}, 'LaTeX page'), h('span', { class: 'hint' }, 'Double-click text to find it in the editor')), pdfHost); const findBar = h('div', { class: 'findbar', hidden: true });
const qa = (ic: I.IconNode, t: string, f: () => void) => h('button', { type: 'button', title: t, 'aria-label': t, onclick: f, onmousedown: (e: Event) => e.preventDefault() }, icon(ic, 16));
const top = h('div', { class: 'top' }, qa(I.Save, 'Save (Ctrl+S)', () => void save()), qa(I.Undo2, 'Undo (Ctrl+Z)', () => run(undo)), qa(I.Redo2, 'Redo (Ctrl+Y)', () => run(redo)), h('span', { class: 'grow' }), nameBox, saved, h('span', { class: 'grow' }));

// ---------- actions ----------
const has = (m: MarkType) => (s: EditorState) => { const { from, to, empty, $from } = s.selection; return empty ? !!m.isInSet(s.storedMarks ?? $from.marks()) : s.doc.rangeHasMark(from, to, m); };
const mark = (m: MarkType, ic: I.IconNode, label: string, tip = label) => ({ label, tip, icon: ic, run: () => run(toggleMark(m)), active: has(m) });

async function equation(display: boolean) {
  const r = await equationDialog({ latex: '', numbered: true, display }); view.focus(); if (!r?.latex) return;
  run(r.display ? C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true) : C.insertInline(N.inline_math.create({ latex: r.latex })));
}
async function editMath(pos: number) {
  const n = view.state.doc.nodeAt(pos); if (!n) return; const block = n.type === N.equation; const r = await equationDialog({ latex: n.attrs.latex, numbered: block ? n.attrs.numbered : true, display: block }); if (!r) return view.focus();
  let tr = view.state.tr; if (!r.latex) tr = tr.delete(pos, pos + n.nodeSize);
  else if (r.display === block) tr = tr.setNodeMarkup(pos, null, block ? { ...n.attrs, latex: r.latex, numbered: r.numbered } : { latex: r.latex });
  else if (block) tr = tr.replaceWith(pos, pos + n.nodeSize, N.paragraph.create(null, N.inline_math.create({ latex: r.latex })));
  else { view.dispatch(tr.delete(pos, pos + 1).setSelection(TextSelection.create(tr.doc, pos))); return run(C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true)); }
  view.dispatch(tr); view.focus();
}
/** Equations typed as code become equations, so that they are numbered with the others. Anything else stays code. */
function codeNodes(t: string): PMNode[] {
  if (/^\s*\\(?:\[|begin\{(equation|align|alignat|gather|multline|eqnarray|IEEEeqnarray)\*?\})/.test(t)) try { const d = parseLatex(`\\begin{document}\n\\maketitle\n${t}\n\\end{document}`), out: PMNode[] = []; d.forEach((n, _o, i) => { if (i >= 5 && n.type !== N.bibliography) out.push(n); }); if (out.length && out.every((n) => n.type === N.equation)) return out; } catch { /* stays code */ }
  return [N.raw_block.create({ latex: t })];
}
const codeProblem = (v: string) => { const m = unclosed(v); return m && `${m}. LaTeX could not go on after this block.`; };
async function editRaw(pos: number) { const n = view.state.doc.nodeAt(pos); if (!n) return; const v = await textDialog('LaTeX code', n.attrs.latex, { code: true, check: codeProblem, hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.' }); if (v !== null) view.dispatch(v.trim() ? view.state.tr.setNodeAttribute(pos, 'latex', v) : view.state.tr.delete(pos, pos + n.nodeSize)); view.focus(); }
async function cite() {
  const sel = view.state.selection; const cur = sel instanceof NodeSelection && sel.node.type === N.citation ? sel.node : null; const r = await citeDialog(view.state.doc, num(), cur?.attrs.ids ?? []); view.focus(); if (!r) return;
  // References first, so the citation resolves in the same undo step.
  let tr = view.state.tr; const b = C.bibPos(tr.doc); const end = b + tr.doc.nodeAt(b)!.nodeSize - 1; if (r.add.length) tr = tr.insert(end, r.add);
  if (r.ids.length) { if (cur) tr = tr.setNodeAttribute(sel.from, 'ids', r.ids); else if (sel.$from.parent.inlineContent) tr = tr.replaceSelectionWith(N.citation.create({ ids: r.ids })); else toast('Put the cursor in the text first, then insert the citation.'); } else if (cur) tr = tr.delete(sel.from, sel.to);
  view.dispatch(tr.scrollIntoView());
}
async function addRefs() { const r = await citeDialog(view.state.doc, num(), [], true); view.focus(); if (r?.add.length) { const b = C.bibPos(view.state.doc); view.dispatch(view.state.tr.insert(b + view.state.doc.nodeAt(b)!.nodeSize - 1, r.add)); toast(`${r.add.length} reference${r.add.length > 1 ? 's' : ''} added at the end of the paper.`); } }
async function xref() { const r = await xrefDialog(num(), subfigures()); view.focus(); if (r) run(C.insertInline(N.crossref.create(r))); }
const pick = (accept: string, multiple = false) => new Promise<File[]>((ok) => { const i = h('input', { type: 'file', accept, multiple }); i.onchange = () => ok([...(i.files ?? [])]); i.oncancel = () => ok([]); i.click(); });
const PICS = '.png,.jpg,.jpeg,.svg,.svgz,.pdf,.emf,.wmf,.emz,.wmz,.tif,.tiff,.gif,.webp,.bmp';
async function addPictures(files: File[]): Promise<FigImage[]> {
  const out: FigImage[] = []; for (const f of files) try { const name = await assets.add(f, f.name), a = assets.get(name); out.push({ asset: name, width: 1, sub: '' }); if (a?.mime === 'image/png' && /\.(svgz?|emf|emz|wmf|wmz)$/i.test(f.name)) toast(`${f.name} uses effects that PDF drawings cannot hold, so the PDF shows it as a ${a.w}-pixel-wide picture.`, 8000); } catch (e) { toast((e as Error).message); }
  const w = out.length > 1 ? 0.48 : 1; return out.map((i) => ({ ...i, width: w }));
}
async function figure(files?: File[]) { const images = await addPictures(files ?? await pick(PICS, true)); if (images.length) run(C.insertBlock(N.figure.create({ id: newId('fig'), images }, N.caption.create()))); }
async function morePictures() { const e = C.enclosing(view.state, N.figure); if (!e) return; const add = await addPictures(await pick(PICS, true)); if (!add.length) return; const all = [...e.node.attrs.images, ...add] as FigImage[]; const w = all.length > 1 ? 0.48 : 1; view.dispatch(view.state.tr.setNodeAttribute(e.pos, 'images', all.map((i) => ({ ...i, width: Math.min(i.width, w) })))); }
async function subcaptions() { const e = C.enclosing(view.state, N.figure); if (!e) return; const im = e.node.attrs.images as FigImage[]; const v = await textDialog('Subfigure captions', im.map((i) => i.sub).join('\n'), { hint: 'One line for each picture: (a), (b), …' }); if (v !== null) { const l = v.split('\n'); view.dispatch(view.state.tr.setNodeAttribute(e.pos, 'images', im.map((i, k) => ({ ...i, sub: (l[k] ?? '').trim() })))); } }
function tablePicker(a: HTMLElement) {
  const lab = h('div', { class: 'hint' }, 'Insert table'); const g = h('div', { class: 'tgrid' }); const cells: HTMLElement[] = [];
  for (let r = 1; r <= 8; r++) for (let c = 1; c <= 8; c++) { const b = h('button', { type: 'button', 'aria-label': `${r} rows, ${c} columns`, onmouseenter: () => { lab.textContent = `${r} × ${c} table`; cells.forEach((x, i) => x.classList.toggle('on', Math.floor(i / 8) < r && i % 8 < c)); }, onclick: () => { done(); run(C.insertBlock(makeTable(r, c))); } }); cells.push(b); g.append(b); }
  const done = popup(a, h('div', {}, lab, g));
}
function symbols(a: HTMLElement) { const g = h('div', { class: 'sgrid' }, ...[...'αβγδεζηθλμπρστφχψωΓΔΘΛΣΦΨΩ±×÷·°µ≤≥≠≈∞→←↔−–—…§†‡•½²³'].map((c) => h('button', { type: 'button', onclick: () => { done(); view.dispatch(view.state.tr.insertText(c)); view.focus(); } }, c))); const done = popup(a, g); }
async function biography() { const f = await pick('.png,.jpg,.jpeg'); let photo = ''; if (f[0]) photo = (await addPictures([f[0]]))[0]?.asset ?? ''; const end = view.state.doc.content.size; const tr = view.state.tr.insert(end, N.biography.create({ photo }, [N.bio_name.create(), N.bio_text.create()])); view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView()); view.focus(); }
// ---------- page setup ----------
const setPage = (l: Partial<Layout>, attrs: Record<string, string> = {}) => { let tr = view.state.tr.setDocAttribute('layout', slim({ ...layoutOf(view.state.doc), ...l })); for (const [k, v] of Object.entries(attrs)) tr = tr.setDocAttribute(k, v); view.dispatch(tr.setMeta('untracked', true)); sheets.update(); };
const sheets = new Sheets(page, () => view, (spot: Spot, text: string) => {
  const d = view.state.doc, l = layoutOf(d), main = (): Record<string, string> => { const { journal, issue } = splitJournal(text); return { journal, issue }; };
  if (spot === 'footer') setPage({ footer: text, ...(l.firstFooter === text ? { firstFooter: '' } : {}) }); else if (spot === 'firstFooter') setPage(l.footer || l.firstFooter ? { firstFooter: text || ' ' } : { footer: text });
  else if (spot === 'first' && l.first) setPage({ first: text || ' ' }); else if (spot === 'odd' && d.attrs.running) setPage({}, { running: text || ' ' }); else setPage({}, main());
});
/** The switches of Word's Header and Footer tab. */
const oddEven = (s: EditorState) => !!s.doc.attrs.running, firstOwn = (s: EditorState) => !!layoutOf(s.doc).first;
function toggleOdd() { const on = !oddEven(view.state), t = pageText(view.state.doc); setPage({}, { running: on ? 'AUTHOR et al.: SHORT TITLE' : '' }); if (on) toast(`Odd pages have their own header now. Double-click it to edit. Even pages keep “${t.even.slice(0, 60)}”.`, 7000); }
function toggleFirst() { const on = !firstOwn(view.state); setPage({ first: on ? pageText(view.state.doc).first || ' ' : '' }); if (on) toast('The first page has its own header now. Double-click it to edit.'); }
function useJournal(id: string) { const j = JOURNALS.find((x) => x.id === id), l = layoutOf(view.state.doc); if (j) { setPage({ ...DEFAULTS_FOR, ...journalLayout(l, j) }, OWN_HEADER(view.state.doc.attrs.journal) ? {} : { journal: headerName(j) }); toast(`${j.name}: page style and checks are set. ${j.notes[0]}`, 9000); } else setPage({ journal: '', look: 'ieee' }, JOURNALS.some((x) => headerName(x) === view.state.doc.attrs.journal) ? { journal: 'IEEE TRANSACTIONS ON …' } : {}); checkInfo(); view.focus(); }
/** A header the author wrote stays; a journal's name in capitals is replaced. */
const OWN_HEADER = (s: string) => !!s.trim() && !/^IEEE (TRANSACTIONS|JOURNAL|LETTERS|ACCESS)\b[^a-z]*$/.test(s);
const DEFAULTS_FOR: Partial<Layout> = { look: 'ieee', pageNum: 'header' };
async function pickJournal() {
  let got: Journal | undefined; await modal('New paper for a journal', (close) => ({ body: [h('div', { class: 'picklist jl' }, ...JOURNALS.map((j) => h('button', { type: 'button', class: 'pick', onclick: () => { got = j; close(); } }, h('b', {}, j.short), h('span', {}, j.name, h('small', {}, `${j.free} pages${j.max ? `, up to ${j.max} with charges` : ''}${j.blind ? ', blind review' : ''}`)))))], actions: [plain('Cancel', close)] })); if (got) await newPaper(got);
}
async function checkList() {
  const j = journalOf(view.state.doc), l = checkPaper(view.state.doc, pageCount);
  await modal(j ? `Check for ${j.name}` : 'Check the paper', (close) => ({ body: [h('ul', { class: 'checklist' }, ...[...l].sort((a, b) => +a.ok - +b.ok).map((c) => h('li', { class: c.ok ? 'yes' : 'no' }, c.text))), j && h('h3', {}, 'Also from the journal'), j && h('ul', { class: 'issues' }, ...j.notes.map((n) => h('li', {}, n))), h('p', { class: 'hint' }, j ? `Source: ${j.source}. Journals change their rules, so read the author page before you submit.` : 'Choose a journal in Layout to check its page, abstract and reference limits too.')].filter((x) => !!x) as Node[], actions: [primary('Close', close)] })); view.focus();
}
async function paragraph() { const p = C.paraOf(view.state); if (!p) return void toast('Put the cursor in a body paragraph first.'); const r = await paraDialog(p); view.focus(); if (r) run(C.setPara(r)); }
function subfigures() { const m = new Map<string, string[]>(); view.state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.images.length > 1) m.set(n.attrs.id, n.attrs.images.map((i: FigImage) => i.sub)); return !n.isTextblock; }); return m; }
async function info() { const a = view.state.doc.attrs; const r = await infoDialog(a as Record<string, string>); if (r) { let tr = view.state.tr; for (const [k, v] of Object.entries(r)) if (v !== a[k]) tr = tr.setDocAttribute(k, v); if (tr.docChanged) view.dispatch(tr); } view.focus(); }

function download(b: Blob, name: string) { const a = h('a', { href: URL.createObjectURL(b), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
const fileName = (ext: string) => `${paperName.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'paper'}.${ext}`;
async function save(as = false) {
  const blob = await toZip(view.state.doc, assets); type SFP = (o: object) => Promise<FileSystemFileHandle>; const picker = (window as unknown as { showSaveFilePicker?: SFP }).showSaveFilePicker;
  if (picker) try {
    if (!handle || as) handle = await picker({ suggestedName: fileName('zip'), types: [{ description: 'LaTeX project', accept: { 'application/zip': ['.zip'] } }] });
    const w = await handle.createWritable(); await w.write(blob); await w.close(); toast(`Saved to ${handle.name}`); return;
  } catch (e) { if ((e as Error).name === 'AbortError') return; handle = null; }
  download(blob, fileName('zip'));
}
async function exportWord() {
  toast('Making the Word file…'); const { toDocx } = await import('./docx/export'); const r = await toDocx(view.state.doc, (n) => assets.get(n), await rawPictures(view.state.doc, toLatex(view.state.doc).tex, engine ??= new Engine(), assets));
  download(new Blob([r.blob as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), fileName('docx')); if (r.warnings.length) await listDialog('Word file saved, with notes', 'These parts could not be turned into Word objects. Check them in Word:', r.warnings); else toast('Word file saved.');
}
async function exportPdf() { clearTimeout(buildT); await compile(); if (build?.pdf && !texError(build.log)) { const boxes = [...skipped].map(([n, m]) => `${n.textContent.slice(0, 70) || n.type.name.replace('_', ' ')}: ${m}`); download(new Blob([build.pdf as BlobPart], { type: 'application/pdf' }), fileName('pdf')); if (boxes.length) await listDialog('PDF saved, with parts left out', 'LaTeX could not set these parts. The PDF shows a box in their place:', boxes); else toast('PDF saved.'); } else { toast('The PDF could not be built. See the LaTeX problem at the bottom.'); } }

async function setPaper(doc: PMNode, id: string, name: string, stored = '') {
  if (paperId && paperId !== id) await recorder.settle(); paperId = id; rev = stored; skipped.clear(); paperName = name; nameBox.value = name; handle = null; setMacros(katexMacros(doc.attrs.preamble)); view.updateState(newState(doc)); recorder.open(id, name, view.state.doc); canvas.scrollTop = 0; afterDoc(); localStorage.setItem('paper', id); dirty(); if (stored) { savedAt = edits; clearTimeout(saveT); saved.textContent = 'Saved in this browser'; }
}
/** Another paper comes in: a build that is still running belongs to the old one, whose pictures are gone. */
let paperNo = 0; function wipe() { assets.clear(); paperNo++; clearTimeout(buildT); }
async function openPaper(file?: File) {
  const f = file ?? (await pick('.zip,.tex,.paperbackup'))[0]; if (!f) return; await flush(); if (/\.paperbackup$/i.test(f.name)) return versions(f);
  const tmp = new Assets(); try { const r = await openFile(f, tmp); wipe(); for (const a of tmp.map.values()) assets.put(a); await setPaper(r.doc, crypto.randomUUID(), f.name.replace(/\.(zip|tex)$/i, '')); if (r.missing.length) await listDialog('Opened, with missing pictures', 'These files were not found next to the LaTeX source. Open the .zip of the whole project, or add them again:', r.missing); } catch (e) { toast(`Could not open ${f.name}: ${(e as Error).message}`, 9000); }
}
async function newPaper(j?: Journal) { await flush(); wipe(); await setPaper(j ? journalPaper(j) : blankDoc(), crypto.randomUUID(), j ? `${j.short} paper` : 'Untitled paper'); view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))); view.focus(); }
async function fileMenu(a: HTMLElement) {
  const m = h('div', { class: 'menu' }); const it = (ic: I.IconNode, t: string, f: () => void, sub = '') => m.append(h('button', { type: 'button', onclick: () => { done(); f(); } }, icon(ic, 18), h('span', {}, t), sub && h('small', {}, sub)));
  it(I.FilePlus, 'New', () => void newPaper()); it(I.LayoutTemplate, 'New for a journal…', () => void pickJournal()); it(I.FolderOpen, 'Open…', () => void openPaper(), '.zip, .tex or backup'); it(I.Save, 'Save', () => void save(), 'Ctrl+S'); it(I.SaveAll, 'Save as…', () => void save(true)); m.append(h('hr'));
  it(I.FileText, 'Export to Word', () => void exportWord(), '.docx'); it(I.FileDown, 'Export to PDF', () => void exportPdf(), '.pdf'); it(I.FileCode, 'Export LaTeX project', () => void toZip(view.state.doc, assets).then((b) => download(b, fileName('zip'))), '.zip'); m.append(h('hr')); it(I.History, 'Version history…', () => void versions()); it(I.HardDriveDownload, 'Backup file…', () => void backupDialog()); m.append(h('hr')); it(I.Settings2, 'Paper details…', () => void info()); it(I.BookOpen, 'Open the sample paper', () => void (async () => { await flush(); wipe(); await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper'); })());
  const done = popup(a, m); const old = (await listPapers().catch(() => [])).filter((p) => p.id !== paperId).slice(0, 8); if (!old.length) return; m.append(h('hr'), h('div', { class: 'hint' }, 'Recent papers in this browser'));
  for (const p of old) m.append(h('div', { class: 'recent' }, h('button', { type: 'button', onclick: () => { done(); void flush().then(() => restore(p.id)); } }, h('span', {}, p.name), h('small', {}, new Date(p.time).toLocaleDateString())), h('button', { type: 'button', class: 'del', 'aria-label': `Delete ${p.name}`, onclick: () => { done(); void confirmDialog('Delete paper', `Delete “${p.name}” from this browser? Files you saved elsewhere stay.`, 'Delete').then((y) => { if (y) void deletePaper(p.id); }); } }, icon(I.Trash2, 15))));
}
async function restore(id: string): Promise<boolean> { const p = await loadPaper(id); if (!p) return false; const last = takeRescue(id), newer = last && last.rev === (p.rev ?? ''); const doc = docFromJSON(newer ? last.doc : p.doc); const top = id === paperId ? canvas.scrollTop : 0; wipe(); for (const a of p.assets) assets.put(a); await setPaper(doc, id, p.name, p.rev ?? '-'); canvas.scrollTop = top; if (newer) dirty(); return true; }

// ---------- backup and versions ----------
const clock = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function backupUi() {
  const d = recorder.disk; backInfo.textContent = d === 'on' ? 'Backup file: on' : d === 'ask' ? 'Backup file paused. Click to go on' : d === 'error' ? 'Backup file could not be written' : 'No backup file'; backInfo.classList.toggle('bad', d === 'ask' || d === 'error');
  backInfo.title = d === 'on' ? `Every edit goes into ${recorder.fileName || 'a file'} in the folder ${recorder.folder}` : d === 'error' ? recorder.error : 'Keep a second copy of every edit in a file on this computer';
}
const backupClick = async () => { if (recorder.disk === 'ask') { if (await recorder.resume()) toast('Backup file is on again.'); view.focus(); } else await backupDialog(); };
async function saveBackup() { download(new Blob([await recorder.text()], { type: 'text/plain' }), fileName('paperbackup')); toast('Backup file saved. File → Open reads it back.'); }
async function backupDialog() {
  const d = recorder.disk, can = d !== 'unsupported';
  await modal('Backup file', (close) => ({
    body: [h('p', {}, can ? 'The editor can keep a file on this computer that records every edit, a few seconds after you make it. If this browser or the paper is ever damaged, open that file to go back to any earlier state.' : 'This browser cannot write to a folder by itself. Edits are recorded inside the browser, and you can save that record as a file at any time. Chrome and Edge can keep the file up to date for you.'),
      h('p', {}, d === 'on' ? `On. Folder: ${recorder.folder}. File: ${recorder.fileName || 'written after the next edit'}.${recorder.lastDisk ? ` Last written ${clock(recorder.lastDisk)}.` : ''}` : d === 'ask' ? `Paused. The browser asks again before it writes to ${recorder.folder}.` : d === 'error' ? `The last write failed: ${recorder.error}` : can ? 'Off. Choose a folder, for example one that is also copied to OneDrive or a USB drive.' : ''),
      h('p', { class: 'hint' }, 'It does not replace Save. The file holds the whole paper with its history, so treat it as you would the paper.')],
    actions: [d === 'on' && plain('Turn off', () => { recorder.stop(); close(); }), plain('Save a copy now', () => { close(); void saveBackup(); }), plain('Close', close), can && primary(d === 'ask' ? 'Go on' : recorder.folder ? 'Change folder…' : 'Choose folder…', () => { close(); void (d === 'ask' ? recorder.resume() : recorder.choose()).then((ok) => { if (ok) toast(`Every edit is now also kept in ${recorder.fileName}`, 7000); }, (e: Error) => toast(`That folder cannot be used: ${e.message}`, 8000)); })].filter((x) => !!x) as HTMLElement[],
  }));
  view.focus();
}
/** Goes through earlier states of this paper, or of a backup file, with a preview. */
async function versions(file?: File) {
  let b: Backup; try { b = readBackup(file ? await file.text() : await recorder.log()); } catch (e) { return toast(`This backup could not be read: ${(e as Error).message}`, 9000); }
  const list = thin(b.points).reverse(); if (!list.length) return void toast(file ? `${file.name} holds no version that can be rebuilt.` : 'No earlier versions yet.', 8000);
  const box = new Assets(); for (const a of [...(file ? [] : assets.map.values()), ...b.assets]) box.put(a); let doc: PMNode | null = null, chosen: Point | null = null, act: 'here' | 'copy' | '' = '';
  await modal(file ? `Versions in ${file.name}` : 'Version history', (close, dlg) => {
    const names = h('div', { class: 'vlist', role: 'listbox', 'aria-label': 'Versions' }), show = h('div', { class: 'page web vpage' }), note = h('div', { class: 'hint' }); let pv: EditorView | null = null;
    const go = async (p: Point, btn: HTMLElement) => {
      names.querySelector('.on')?.classList.remove('on'); btn.classList.add('on'); chosen = p; note.textContent = 'Building this version…'; try { const d = await p.doc(); if (chosen !== p) return; doc = d; for (const n of usedAssets(d)) if (!box.get(n)) { const a = await findAsset(n).catch(() => undefined); if (a) box.put(a); } pv?.destroy(); show.textContent = ''; pv = new EditorView(show, { state: EditorState.create({ doc: d, plugins: [numbering, T.trackView] }), editable: () => false, nodeViews: nodeViews(box, () => {}, () => {}), attributes: { class: 'doc' } }); note.textContent = `${clock(p.t)}${p.who ? ` · ${p.who}` : ''}`; } catch (e) { doc = null; note.textContent = `This version is damaged: ${(e as Error).message}`; }
    };
    let day = ''; const rows = list.map((p, i) => { const d = new Date(p.t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); if (d !== day) { day = d; names.append(h('h3', {}, d)); } const a = p.added.trim(); const r = h('button', { type: 'button', class: 'pick v', onclick: () => void go(p, r) }, h('b', {}, new Date(p.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), h('span', {}, i === 0 && !file ? 'Latest. ' : '', a ? `“${a.length > 60 ? a.slice(0, 60) + '…' : a}”` : p.removed ? `${p.removed} characters removed` : 'Opened')); names.append(r); return r; });
    dlg.addEventListener('close', () => pv?.destroy()); const use = (w: 'here' | 'copy') => () => { if (!doc) return; act = w; close(); };
    return { body: [h('div', { class: 'vwrap' }, h('div', { class: 'vleft' }, b.broken ? h('p', { class: 'err' }, `${b.broken} damaged record${b.broken > 1 ? 's' : ''} skipped. Everything below can still be used.`) : null, names), h('div', { class: 'vright' }, note, show))], actions: [file ? null : plain('Open a backup file…', () => { close(); void pick('.paperbackup').then((f) => { if (f[0]) void versions(f[0]); }); }), plain('Cancel', close), file ? null : plain('Open as a copy', use('copy')), file ? primary('Open this version', use('copy')) : primary('Restore this version', use('here'))].filter((x) => !!x) as HTMLElement[], onOpen: () => rows[0].click() };
  }, 'vdlg');
  const d = doc as PMNode | null, v = chosen as Point | null; if (!act || !d || !v) return view.focus();
  if (act === 'here') { for (const n of usedAssets(d)) { const a = box.get(n); if (a && !assets.get(n)) assets.put(a); } let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, d.content); for (const [k, x] of Object.entries(d.attrs)) tr = tr.setDocAttribute(k, x); view.dispatch(tr.setMeta('untracked', true)); view.setProps({ nodeViews: nodeViews(assets, (p) => void editMath(p), (p) => void editRaw(p)) }); canvas.scrollTop = 0; toast(`Back to ${clock(v.t)}. Undo returns to where you were.`, 7000); }
  else { await flush(); const used = usedAssets(d); const keep = [...box.map.values()].filter((a) => used.has(a.name)); wipe(); for (const a of keep) assets.put(a); await setPaper(d, crypto.randomUUID(), `${b.name} (${clock(v.t).replace(/[/:]/g, '.')})`); const gone = [...used].filter((n) => !assets.get(n)); if (gone.length) await listDialog('Opened, with missing pictures', 'The backup does not hold these pictures:', gone); }
  view.focus();
}

// ---------- ribbon ----------
const style = (id: string, label: string) => ({ id, label, cls: id }); const inFig = (s: EditorState) => !!C.enclosing(s, N.figure), inTab = (s: EditorState) => !!C.enclosing(s, N.table_block);
const eqSel = (s: EditorState) => s.selection instanceof NodeSelection && (s.selection.node.type === N.equation || s.selection.node.type === N.inline_math);
const attrOf = (k: string, ...t: Parameters<typeof C.enclosing>[1][]) => (s: EditorState) => !!C.enclosing(s, ...t)?.node.attrs[k];
const toggleAttr = (k: string, ...t: Parameters<typeof C.enclosing>[1][]) => () => run(C.setAttr(k, !attrOf(k, ...t)(view.state), ...t));
const view$ = { pdf: localStorage.getItem('pdf') !== '0', nav: localStorage.getItem('nav') === '1', web: localStorage.getItem('web') === '1' || !CSS.supports('column-wrap', 'wrap'), zoom: Number(localStorage.getItem('zoom')) || 1 };
function applyView() { document.body.classList.toggle('nopdf', !view$.pdf); document.body.classList.toggle('nonav', !view$.nav); page.classList.toggle('web', view$.web); page.style.setProperty('zoom', String(view$.zoom)); zoomLab.textContent = `${Math.round(view$.zoom * 100)}%`; for (const k of ['pdf', 'nav', 'web'] as const) localStorage.setItem(k, view$[k] ? '1' : '0'); localStorage.setItem('zoom', String(view$.zoom)); if (view$.nav) drawOutline(); if (view$.pdf) schedule(0); if (view) ribbon.update(view.state); }
const zoom = (d: number) => { view$.zoom = Math.min(2, Math.max(0.5, Math.round((view$.zoom + d) * 10) / 10)); applyView(); };
const align = (a: string, ic: I.IconNode) => ({ label: `Align ${a}`, icon: ic, run: () => run(C.setAlign(a)) });
const exportGroup = { name: 'Export', items: [{ label: 'Word', big: true, icon: I.FileText, tip: 'Export to Word (.docx)', run: () => void exportWord(), cls: 'word' }, { label: 'PDF', big: true, icon: I.FileDown, tip: 'Export to PDF', run: () => void exportPdf() }] };
const hasChanges = (s: EditorState) => T.trackKey.getState(s)!.find().length > 0;
async function askName(): Promise<boolean> { const n = await textDialog('Your name', T.author.name, { hint: 'Shown on every change you make while Track Changes is on, here and in Word.' }); if (n?.trim()) T.author.name = n; view.focus(); return !!T.author.name; }
async function toggleTracking() { const on = !T.isTracking(view.state); if (on && !T.author.name && !await askName()) { toast('Track Changes is still off. It needs a name to mark the changes with.'); return; } view.dispatch(T.setLayout(view.state, on ? { track: true, markup: 'show' } : { track: false })); view.focus(); toast(on ? `Track Changes is on. Changes are marked as ${T.author.name}.` : 'Track Changes is off.'); }
async function settleAll(yes: boolean) { const n = T.changes(view.state.doc).length; if (await confirmDialog(yes ? 'Accept all changes' : 'Reject all changes', `${yes ? 'Accept' : 'Reject'} ${n} change${n === 1 ? '' : 's'} in the whole paper? Undo brings them back.`, yes ? 'Accept all' : 'Reject all')) run(T.decideAll(yes)); }
const LOOKS: [string, string][] = [['three', 'Three lines'], ['double', 'Double lines'], ['rows', 'Row lines'], ['grid', 'Grid'], ['shaded', 'Shaded head'], ['plain', 'No lines']];
const tabs: Tab[] = [
  { id: 'home', name: 'Home', groups: [
    { name: 'Font', items: [{ select: C.SIZES.map((x) => [String(x), String(x)] as [string, string]), inline: true, label: 'Font size', value: (s: EditorState) => String(C.fontSize(s)), run: (v: string) => run(C.setSize(Number(v))) }, mark(M.strong, I.Bold, 'Bold', 'Bold (Ctrl+B)'), mark(M.em, I.Italic, 'Italic', 'Italic (Ctrl+I)'), mark(M.underline, I.Underline, 'Underline', 'Underline (Ctrl+U)'), 'break', mark(M.sub, I.Subscript, 'Subscript', 'Subscript (Ctrl+=)'), mark(M.sup, I.Superscript, 'Superscript', 'Superscript (Ctrl+Shift+=)'), { label: 'Clear formatting', icon: I.RemoveFormatting, run: () => run(C.clearFormat) }] },
    { name: 'Paragraph', items: [...(['left', 'center', 'right', 'justify'] as const).map((a) => ({ label: `Align ${a}`, tip: { left: 'Align left (Ctrl+L)', center: 'Center (Ctrl+E)', right: 'Align right (Ctrl+R)', justify: 'Justify (Ctrl+J)' }[a], icon: { left: I.AlignLeft, center: I.AlignCenter, right: I.AlignRight, justify: I.AlignJustify }[a], active: (s: EditorState) => C.alignOf(s) === a, run: () => run(C.alignText(a)) })), { label: 'Bullets', icon: I.List, run: () => run(C.toggleList(N.bullet_list)), active: (s) => !!C.enclosing(s, N.bullet_list) }, { label: 'Numbered list', icon: I.ListOrdered, run: () => run(C.toggleList(N.ordered_list)), active: (s) => !!C.enclosing(s, N.ordered_list) }, 'break', { select: [['', 'Single'], ['1.15', '1.15'], ['1.5', '1.5'], ['2', 'Double']], inline: true, label: 'Line spacing', enabled: (s: EditorState) => !!C.paraOf(s), value: (s: EditorState) => C.paraOf(s)?.line ?? '', run: (v: string) => run(C.setPara({ line: v || null })) }, { label: 'Paragraph settings', text: 'Spacing', icon: I.UnfoldVertical, tip: 'Line spacing, space before and after, indent', enabled: (s: EditorState) => !!C.paraOf(s), run: () => void paragraph() }, { ...mark(M.revised, I.Highlighter, 'Revised text', 'Blue text for changes in a revised manuscript'), text: 'Revised' }] },
    { name: 'Styles', items: [{ gallery: [style('body', 'Body text'), style('h1', 'Heading 1'), style('h2', 'Heading 2'), style('h3', 'Heading 3'), style('star', 'Unnumbered'), style('appendix', 'Appendix')], value: C.currentStyle, run: (v: string) => run(C.setStyle(v as C.StyleName)) }] },
    { name: 'Insert', items: [{ label: 'Equation', big: true, icon: I.Sigma, tip: 'Equation (Ctrl+Shift+E)', run: () => void equation(true) }, { label: 'Figure', big: true, icon: I.Image, run: () => void figure() }, { label: 'Citation', big: true, icon: I.Quote, tip: 'Citation (Ctrl+Shift+C)', run: () => void cite() }] },
    { name: 'Editing', items: [{ label: 'Find', text: 'Find and replace', icon: I.Search, tip: 'Find and replace (Ctrl+F)', run: () => openFind() }] }, exportGroup] },
  { id: 'insert', name: 'Insert', groups: [
    { name: 'Tables', items: [{ label: 'Table', big: true, icon: I.Table, run: tablePicker }] }, { name: 'Figures', items: [{ label: 'Figure', big: true, icon: I.Image, tip: 'PNG, JPG, TIFF, SVG, EMF, WMF or PDF', run: () => void figure() }] },
    { name: 'Math', items: [{ label: 'Equation', big: true, icon: I.Sigma, tip: 'Numbered equation (Ctrl+Shift+E)', run: () => void equation(true) }, { label: 'In-text math', big: true, icon: I.Radical, tip: 'Math in a sentence (Alt+=)', run: () => void equation(false) }, { label: 'Symbol', big: true, icon: I.Omega, run: symbols }] },
    { name: 'Links', items: [{ label: 'Citation', big: true, icon: I.Quote, run: () => void cite() }, { label: 'Cross-reference', big: true, icon: I.Link, tip: 'Cross-reference (Ctrl+Shift+R)', run: () => void xref() }] },
    { name: 'Other', items: [{ label: 'Footnote', text: 'Footnote', icon: I.Superscript, run: () => void textDialog('Footnote', '').then((t) => { if (t?.trim()) run(C.insertInline(N.footnote.create({ text: t.trim() }))); }) }, { label: 'Author biography', text: 'Author biography', icon: I.CircleUser, run: () => void biography() }, { label: 'LaTeX code', text: 'LaTeX code', icon: I.Code, run: () => void textDialog('LaTeX code', '', { code: true, ok: 'Insert', check: codeProblem, hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.' }).then((t) => { if (t?.trim()) { for (const x of codeNodes(t)) run(C.insertBlock(x)); } }) }] }] },
  { id: 'layout', name: 'Layout', groups: [
    { name: 'Journal', items: [{ select: [['', 'No journal chosen'], ...JOURNALS.map((j) => [j.id, `${j.short}  ${j.name.replace(/^IEEE(\/ASME)? Transactions on /, '')}`] as [string, string])], label: 'Journal', value: (s: EditorState) => layoutOf(s.doc).journal, run: useJournal }, { label: 'Check', big: true, icon: I.ListChecks, tip: 'Compare this paper with the rules of the journal', run: () => void checkList() }] },
    { name: 'Header and footer', items: [{ label: 'Header', big: true, icon: I.PanelTop, tip: 'Edit the header (or double-click it on the page)', enabled: () => !view$.web, run: () => sheets.start(false, canvas) }, { label: 'Footer', big: true, icon: I.PanelBottom, tip: 'Edit the footer (or double-click it on the page)', enabled: () => !view$.web, run: () => sheets.start(true, canvas) }, { label: 'Different first page', text: 'Different first page', icon: I.FileText, active: firstOwn, run: toggleFirst }, { label: 'Different odd and even pages', text: 'Different odd and even pages', icon: I.BookOpen, active: oddEven, run: toggleOdd }, { select: [['header', 'Page number at the top'], ['footer', 'Page number at the bottom'], ['none', 'No page number']], label: 'Page number', value: (s: EditorState) => layoutOf(s.doc).pageNum, run: (v: string) => setPage({ pageNum: v as Layout['pageNum'] }) }] },
    { name: 'Page', items: [{ select: [['letter', 'Letter'], ['a4', 'A4']], label: 'Paper size', value: (s: EditorState) => layoutOf(s.doc).paper, run: (v: string) => setPage({ paper: v as Layout['paper'] }) }, { select: [['1', 'Single spacing'], ['1.15', '1.15 spacing'], ['1.5', '1.5 spacing'], ['2', 'Double spacing']], label: 'Line spacing of the whole paper', value: (s: EditorState) => String(layoutOf(s.doc).line), run: (v: string) => setPage({ line: Number(v) }) }, { label: 'Large first letter', big: true, icon: I.CaseUpper, tip: 'The large letter that starts the first section', active: (s) => layoutOf(s.doc).dropCap, run: () => setPage({ dropCap: !layoutOf(view.state.doc).dropCap }) }] },
    { name: 'Paragraph', items: [{ label: 'Spacing', big: true, icon: I.UnfoldVertical, tip: 'Line spacing, space before and after, indent', enabled: (s) => !!C.paraOf(s), run: () => void paragraph() }] }] },
  { id: 'refs', name: 'References', groups: [{ name: 'Citations', items: [{ label: 'Insert citation', big: true, icon: I.Quote, run: () => void cite() }, { label: 'Add references', big: true, icon: I.BookPlus, tip: 'Paste BibTeX or plain references', run: () => void addRefs() }] }, { name: 'Captions', items: [{ label: 'Cross-reference', big: true, icon: I.Link, run: () => void xref() }] }, { name: 'Paper', items: [{ label: 'Paper details', big: true, icon: I.Settings2, tip: 'Journal name and page headers', run: () => void info() }] }] },
  { id: 'review', name: 'Review', groups: [{ name: 'Tracking', items: [{ label: 'Track Changes', big: true, icon: I.FilePenLine, tip: 'Record every insertion and deletion (Ctrl+Alt+T)', active: T.isTracking, run: () => void toggleTracking() }, { label: 'Your name', big: true, icon: I.CircleUser, tip: 'The name shown on your changes', run: () => void askName() }, { select: [['show', 'All markup'], ['final', 'Final, no markup']], label: 'Markup shown', value: (s: EditorState) => layoutOf(s.doc).markup, run: (v: string) => run((s, d) => { d?.(T.setLayout(s, { markup: v })); return true; }) }] },
    { name: 'Changes', items: [{ label: 'Previous', big: true, icon: I.ChevronUp, enabled: hasChanges, run: () => run(T.goChange(-1)) }, { label: 'Next', big: true, icon: I.ChevronDown, enabled: hasChanges, run: () => run(T.goChange(1)) }, { label: 'Accept', big: true, icon: I.Check, tip: 'Accept this change and go to the next', enabled: hasChanges, run: () => run(T.decide(true)) }, { label: 'Reject', big: true, icon: I.X, tip: 'Reject this change and go to the next', enabled: hasChanges, run: () => run(T.decide(false)) }, { label: 'Accept all', text: 'Accept all changes', icon: I.CheckCheck, enabled: hasChanges, run: () => void settleAll(true) }, { label: 'Reject all', text: 'Reject all changes', icon: I.Undo, enabled: hasChanges, run: () => void settleAll(false) }] }] },
  { id: 'view', name: 'View', groups: [{ name: 'Views', items: [{ label: 'Two columns', big: true, icon: I.Columns2, enabled: () => CSS.supports('column-wrap', 'wrap'), active: () => !view$.web, run: () => { view$.web = false; applyView(); } }, { label: 'One column', big: true, icon: I.AlignJustify, active: () => view$.web, run: () => { view$.web = true; applyView(); } }] }, { name: 'Show', items: [{ label: 'Navigation', big: true, icon: I.PanelLeft, active: () => view$.nav, run: () => { view$.nav = !view$.nav; applyView(); } }, { label: 'LaTeX page', big: true, icon: I.PanelRight, active: () => view$.pdf, run: () => { view$.pdf = !view$.pdf; applyView(); } }] }, { name: 'Zoom', items: [{ label: 'Zoom out', big: true, icon: I.ZoomOut, run: () => zoom(-0.1) }, { label: 'Zoom in', big: true, icon: I.ZoomIn, run: () => zoom(0.1) }] }, { name: 'Source', items: [{ label: 'LaTeX log', big: true, icon: I.ScrollText, run: () => void logDialog(build?.log ?? 'Not built yet.') }] }] },
  { id: 'fig', name: 'Figure', when: inFig, groups: [{ name: 'Pictures', items: [{ label: 'Add picture', big: true, icon: I.ImagePlus, run: () => void morePictures() }, { label: 'Subcaptions', big: true, icon: I.Captions, enabled: (s) => (C.enclosing(s, N.figure)?.node.attrs.images.length ?? 0) > 1, run: () => void subcaptions() }] }, { name: 'Size', items: [{ label: 'Span two columns', big: true, icon: I.StretchHorizontal, active: attrOf('wide', N.figure), run: toggleAttr('wide', N.figure) }, ...[0.5, 0.75, 1].map((w) => ({ label: `${w * 100}%`, text: `${w * 100}% width`, run: () => { const e = C.enclosing(view.state, N.figure); if (e) run(C.setAttr('images', e.node.attrs.images.map((i: FigImage) => ({ ...i, width: w })), N.figure)); } }))] }, { name: 'Figure', items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.figure)) }] }] },
  { id: 'tab', name: 'Table', when: inTab, groups: [{ name: 'Rows and columns', items: [{ label: 'Add row', big: true, icon: I.BetweenHorizontalStart, enabled: isInTable, run: () => run(addRowAfter) }, { label: 'Add column', big: true, icon: I.BetweenVerticalStart, enabled: isInTable, run: () => run(addColumnAfter) }, { label: 'Delete row', text: 'Delete row', icon: I.Minus, enabled: isInTable, run: () => run(deleteRow) }, { label: 'Delete column', text: 'Delete column', icon: I.Minus, enabled: isInTable, run: () => run(deleteColumn) }] }, { name: 'Cells', items: [{ label: 'Merge cells', text: 'Merge cells', icon: I.TableCellsMerge, enabled: (s) => mergeCells(s), run: () => run(mergeCells) }, { label: 'Split cell', text: 'Split cell', icon: I.TableCellsSplit, enabled: (s) => splitCell(s), run: () => run(splitCell) }, { label: 'Header row', text: 'Header row', icon: I.PanelTop, enabled: isInTable, run: () => run(toggleHeaderRow) }] }, { name: 'Alignment', items: [{ label: 'Auto align', big: true, icon: I.WandSparkles, tip: 'Numbers on the decimal point, words on the left, and a width that fits', run: () => run(C.autoAlign) }, align('left', I.AlignLeft), align('center', I.AlignCenter), align('right', I.AlignRight), { label: 'Align on the decimal point', text: 'Decimal', icon: I.DecimalsArrowRight, run: () => run(C.setAlign('decimal')) }] }, { name: 'Table design', items: [{ gallery: LOOKS.map(([id, label]) => ({ id, label, cls: `lk lk-${id}` })), value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.look ?? '', run: (v: string) => run(C.setAttr('look', v, N.table_block)) }] }, { name: 'Size', items: [{ label: 'Span two columns', big: true, icon: I.StretchHorizontal, active: attrOf('wide', N.table_block), run: toggleAttr('wide', N.table_block) }, { select: [['content', 'Fit to content'], ['column', 'Fill the width']], label: 'Table width', inline: true, value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.fit ?? 'content', run: (v: string) => run(C.setAttr('fit', v, N.table_block)) }, { select: [6, 7, 8, 9, 10].map((x) => [String(x), `Text ${x} pt`] as [string, string]), label: 'Table text size', inline: true, value: (s: EditorState) => String(C.enclosing(s, N.table_block)?.node.attrs.size ?? 8), run: (v: string) => run(C.setAttr('size', Number(v), N.table_block)) }] }, { name: 'Table', items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.table_block)) }] }] },
  { id: 'eq', name: 'Equation', when: eqSel, groups: [{ name: 'Equation', items: [{ label: 'Edit', big: true, icon: I.Pencil, tip: 'Edit (double-click)', run: () => void editMath(view.state.selection.from) }, { label: 'Numbered', big: true, icon: I.Hash, enabled: (s) => !!C.enclosing(s, N.equation), active: attrOf('numbered', N.equation), run: toggleAttr('numbered', N.equation) }] }] },
];
const ribbon = new Ribbon(tabs, (a) => void fileMenu(a), h('span'));

// ---------- find ----------
const fq = h('input', { placeholder: 'Find', 'aria-label': 'Find' }), fr = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with' }), fc = h('span', { class: 'hint' }), fcase = h('input', { type: 'checkbox' });
const setFind = (m: object, show = true) => { view.dispatch(view.state.tr.setMeta(findKey, m)); const f = findKey.getState(view.state)!; fc.textContent = f.query ? (f.hits.length ? `${f.index + 1} of ${f.hits.length}` : 'No matches') : ''; const x = f.hits[f.index]; if (show && x) { const d = view.domAtPos(x.from).node; (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'nearest' }); } };
const step = (d: number) => setFind({ index: findKey.getState(view.state)!.index + d });
function replace(all: boolean) { const f = findKey.getState(view.state)!; if (!f.hits.length) return; let tr = view.state.tr; for (const x of (all ? [...f.hits] : [f.hits[f.index]]).reverse()) { const m = view.state.doc.resolve(x.from).marksAcross(view.state.doc.resolve(x.to)) ?? []; tr = fr.value ? tr.replaceWith(x.from, x.to, schema.text(fr.value, m)) : tr.delete(x.from, x.to); } view.dispatch(tr); setFind({}); if (all) toast(`${f.hits.length} replaced.`); }
function openFind() { findBar.hidden = false; const { from, to } = view.state.selection; const s = view.state.doc.textBetween(from, to); if (s && s.length < 80) fq.value = s; fq.focus(); fq.select(); setFind({ query: fq.value, index: 0 }); }
function closeFind() { findBar.hidden = true; setFind({ query: '' }, false); view.focus(); }
fq.addEventListener('input', () => setFind({ query: fq.value, index: 0 })); fcase.addEventListener('change', () => setFind({ matchCase: fcase.checked })); fq.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } }); findBar.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFind(); });
const fb = (t: string, f: () => void) => h('button', { type: 'button', class: 'plain', onclick: f }, t); findBar.append(fq, fb('Previous', () => step(-1)), fb('Next', () => step(1)), fc, h('label', {}, fcase, ' Match case'), fr, fb('Replace', () => replace(false)), fb('Replace all', () => replace(true)), h('span', { class: 'grow' }), h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: closeFind }, '×'));

document.getElementById('app')!.append(top, ribbon.dom, findBar, h('div', { class: 'work' }, outline, canvas, splitter, pdfPane), h('footer', { class: 'status' }, words, buildInfo, checkBtn, trackInfo, h('span', { class: 'grow' }), backInfo, h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(-0.1) }, '−'), zoomLab, h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(0.1) }, '+')));

// ---------- editor ----------
function newState(doc: PMNode) {
  const k = C.keys({ inlineMath: () => void equation(false), equation: () => void equation(true), save: () => void save(), open: () => void openPaper(), find: () => openFind(), cite: () => void cite(), xref: () => void xref(), track: () => void toggleTracking() });
  return EditorState.create({ doc, plugins: [numbering, C.rules, keymap(k), keymap(baseKeymap), history(), dropCursor({ color: '#1f5fa8', width: 2 }), gapText, gapCursor(), tableEditing(), placeholders, decimals, T.trackView, find, jump] });
}
const isField = (s: EditorState) => { const p = s.selection.$from.parent; return p.isTextblock && p.type !== N.paragraph; };
let inner = false;
/** Pastes from Word, Excel, PowerPoint, PDF viewers and drawing programs. Returns false for the editor's own content. */
function paste(e: ClipboardEvent): boolean {
  const cd = e.clipboardData; if (inner || !cd) return false; const html = cd.getData('text/html'), text = cd.getData('text/plain'); if (/data-pm-slice/.test(html)) return false; const s = view.state;
  const pics = imageFiles(cd.files);
  if (/^\s*(<\?xml[\s\S]{0,400}?\?>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE svg[\s\S]*?>\s*)?<svg[\s>][\s\S]*<\/svg>\s*$/i.test(text)) { void figure([new File([text], 'pasted.svg', { type: 'image/svg+xml' })]); return true; }
  if (isInTable(s) && !pics.length || isInTable(s) && /<table/i.test(html)) { if (/<table/i.test(html) && fillFromHtml(html)(s, view.dispatch)) return true; if (isGrid(text) && fillCells(gridCells(text))(s, view.dispatch)) return true; }
  // PowerPoint offers its shapes as SVG text beside a small PNG; the drawing is the better one.
  const drawn = cd.getData('image/svg+xml'); if (/<svg[\s>]/i.test(drawn) && (pics.length || !text.trim()) && !/<(table|p|li)[\s>]/i.test(html.replace(/<p[^>]*>\s*(<!--[\s\S]*?-->)*\s*<\/p>/gi, ''))) { void figure([new File([drawn], 'pasted.svg', { type: 'image/svg+xml' })]); return true; }
  // Edge names the drawing here but hands it out only through the other clipboard, which may ask for permission.
  if (!drawn && pics.length && !text.trim() && [...cd.types].includes('image/svg+xml') && navigator.clipboard?.read) {
    const read = (async () => { for (const i of await navigator.clipboard.read()) if (i.types.includes('image/svg+xml')) { const t = await (await i.getType('image/svg+xml')).text(); if (/<svg[\s>]/i.test(t)) return t; } return ''; })();
    void Promise.race([read, new Promise<string>((ok) => setTimeout(() => ok(''), 15000))]).catch(() => '').then((t) => { if (t) return figure([new File([t], 'pasted.svg', { type: 'image/svg+xml' })]); toast('Pasted as a pixel picture. For sharp lines, allow clipboard access when the browser asks, or save the drawing as EMF or SVG and drop the file here.', 9000); return figure(pics.slice(0, 1)); }); return true;
  }
  const svg = !text.trim() && /<svg[\s>]/i.test(html);
  if (pics.length && (!text.trim() || !html) && !svg) {
    // One picture offered in several formats: take the sharpest. Several files are several pictures.
    const rank = (f: File) => ['svg', 'emf', 'wmf', 'pdf', 'png', 'tif', 'jp'].findIndex((x) => (f.type + f.name).toLowerCase().includes(x)); const same = pics.length > 1 && new Set(pics.map((f) => f.type)).size === pics.length && new Set(pics.map((f) => f.name.replace(/\.\w+$/, ''))).size === 1;
    void figure(same ? [...pics].sort((a, b) => rank(a) - rank(b)).slice(0, 1) : pics); if (pics.length === 1 && /<|PowerPoint|Visio/i.test(html) && /png/.test(pics[0].type)) toast('Pasted as a pixel picture. For sharp lines in print, use Save as Picture (EMF or SVG) there and drop the file here.', 9000); return true;
  }
  if (s.selection.$from.parent.type === N.bibitem && /\n/.test(text.trim())) { const refs = splitRefs(text); if (refs.length > 1) { const { $from } = s.selection; const items = refs.map((r) => N.bibitem.create({ id: newId('ref') }, schema.text(r))); view.dispatch($from.parent.content.size ? s.tr.insert($from.after(), items) : s.tr.replaceWith($from.before(), $from.after(), items)); return true; } }
  if (!html) { if (isGrid(text) && !isField(s)) { run(C.insertBlock(tableFromGrid(text))); return true; } return false; }
  const got = readHtml(html); if (!got.images.length) { insertHtml(got.html); return true; }
  const rtf = cd.getData('text/rtf'); void withPictures(got.html, got.images, rtf ? rtfPictures(rtf) : [], pics); return true;
}
function insertHtml(html: string) {
  // A list goes on lines of its own, not into the end of a sentence.
  const { $from, empty } = view.state.selection, list = /^\s*<(ul|ol)\b/.test(html); if (list && empty && $from.depth === 1 && $from.parent.type === N.paragraph && $from.parent.content.size) { const end = $from.parentOffset === $from.parent.content.size; let tr = view.state.tr.split($from.pos); if (!end) tr = tr.split($from.pos); tr = tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2)); view.dispatch(tr); }
  inner = true; try { view.pasteHTML(html); } finally { inner = false; }
  // The cursor must be able to leave a figure or table pasted at the very end.
  const b = C.bibPos(view.state.doc), last = view.state.doc.resolve(b).nodeBefore; if (last && ['table_block', 'figure', 'raw_block'].includes(last.type.name)) view.dispatch(view.state.tr.insert(b, N.paragraph.create()));
}
async function withPictures(html: string, images: { id: string; src: string }[], rtf: { data: Uint8Array; name: string }[], files: File[]) {
  let lost = 0; const local = images.filter((i) => !/^(data|https?|blob):/i.test(i.src));
  for (const im of images) {
    let file: File | null = null;
    try {
      const k = local.indexOf(im);
      if (/^data:/i.test(im.src)) { const b = await (await fetch(im.src)).blob(); file = new File([b], `pasted.${/svg/.test(b.type) ? 'svg' : 'png'}`, { type: b.type }); } else if (k >= 0 && rtf.length === local.length) file = new File([rtf[k].data as BlobPart], rtf[k].name); else if (k >= 0 && files[k]) file = files[k];
      else if (/^https?:/i.test(im.src)) { const b = await (await fetch(im.src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })).blob(); file = new File([b], im.src.split(/[?#]/)[0].split('/').pop() || 'pasted.png', { type: b.type }); }
    } catch { /* counted below */ }
    const name = file && await assets.add(file, file.name).catch(() => ''); const re = new RegExp(`<figure data-images="\\[\\]" data-pending="${im.id}">([\\s\\S]*?)</figure>`);
    if (name) html = html.replace(re, (_a, c) => `<figure data-id="" data-images="${JSON.stringify([{ asset: name, width: 1, sub: '' }]).replace(/"/g, '&quot;')}">${c}</figure>`); else { lost++; html = html.replace(re, (_a, c) => c.replace(/<\/?figcaption>/g, '')); }
  }
  insertHtml(html); view.focus(); if (lost) toast(`${lost} picture${lost > 1 ? 's' : ''} could not be read from the clipboard. Save ${lost > 1 ? 'them' : 'it'} as a file and use Insert → Figure.`, 10000);
}
const imageFiles = (l: FileList | undefined | null) => [...(l ?? [])].filter((f) => /^image\/|pdf$/.test(f.type) || /\.(png|jpe?g|svgz?|pdf|emf|wmf|emz|wmz|tiff?|gif|webp|bmp)$/i.test(f.name));
let toldAt = 0;
function mount() {
  view = new EditorView(page, {
    state: newState(blankDoc()), nodeViews: nodeViews(assets, (p) => void editMath(p), (p) => void editRaw(p)), attributes: { class: 'doc', spellcheck: 'true', lang: 'en', 'aria-label': 'Paper' }, transformPastedHTML: (t) => (inner || /data-pm-slice/.test(t) ? t : readHtml(t).html.replace(/<figure[^>]*data-pending[^>]*>/g, '<figure>')), transformPastedText: (t) => reflow(t, isField(view.state)),
    transformPasted: T.cleanSlice, handleDOMEvents: { compositionstart(v) { const t = T.composing(v.state); if (t) v.dispatch(t); return false; } },
    dispatchTransaction(tr0) {
      // An automatic change is one step of its own for Ctrl+Z, apart from the typing before and after it.
      const auto = !!tr0.getMeta(C.rules), tr = T.tracked(tr0, view.state); if (auto || autoWas && tr.docChanged) closeHistory(tr); if (tr.docChanged) autoWas = auto; const r = view.state.applyTransaction(tr); view.updateState(r.state); if (tr.getMeta('unrecorded') && Date.now() - toldAt > 6e5) { toldAt = Date.now(); toast('This change is applied, but Track Changes does not record formatting. Your co-authors will not see it marked.', 7000); } if (tr.docChanged) { recorder.record(r.transactions, r.state.doc); if (view.state.doc.attrs.preamble !== tr.before.attrs.preamble && setMacros(katexMacros(view.state.doc.attrs.preamble))) view.setProps({ nodeViews: nodeViews(assets, (p) => void editMath(p), (p) => void editRaw(p)) }); dirty(); } lazyUi(); },
    handlePaste(_v, e) { return paste(e); },
    handleClickOn(v, _p, n, pos, e) { if (n.type !== N.figure || !(e.target as HTMLElement).closest('.pics')) return false; v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos))); return true; },
    handleDrop(v, e) { const all = [...(e.dataTransfer?.files ?? [])]; if (!all.length) return false; const p = all.find((x) => /\.(zip|tex|paperbackup)$/i.test(x.name)); if (p) { void openPaper(p); return true; } const f = imageFiles(e.dataTransfer?.files); if (!f.length) return false; const at = v.posAtCoords({ left: e.clientX, top: e.clientY }); if (at) v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos)))); void figure(f); return true; },
  });
  sheets.mount(view.dom); canvas.addEventListener('scroll', () => { card.hidden = true; }, { passive: true }); view.dom.addEventListener('blur', () => { card.hidden = true; });
  // Clicking the empty part of the paper puts the cursor at the nearest text.
  canvas.addEventListener('dragover', (e) => e.preventDefault()); canvas.addEventListener('drop', (e) => { if (!e.defaultPrevented) e.preventDefault(); });
}

// ---------- background work: never on the keystroke itself ----------
let uiT = 0, saveT: ReturnType<typeof setTimeout> | undefined, buildT: ReturnType<typeof setTimeout> | undefined, docT: ReturnType<typeof setTimeout> | undefined;
function lazyUi() { if (!uiT) uiT = requestAnimationFrame(() => { uiT = 0; ribbon.update(view.state); trackUi(); sheets.update(); }); }
/** The card beside a tracked change: who, when, accept or reject. */
const card = h('div', { class: 'chgcard', hidden: true, onmousedown: (e: Event) => e.preventDefault() }); document.body.append(card);
function trackUi() {
  const s = view.state, l = layoutOf(s.doc); trackInfo.textContent = l.track ? 'Track Changes: on' : ''; trackInfo.hidden = !l.track; page.classList.toggle('final', l.markup === 'final');
  const c = hasChanges(s) && l.markup === 'show' && view.hasFocus() ? T.current(s) : null; card.hidden = !c; if (!c) return;
  const b = (t: string, y: boolean) => h('button', { type: 'button', class: y ? 'primary' : 'plain', onclick: () => run(T.decide(y)) }, t);
  const words1 = c.text.replace(/¶/g, ' ¶ ').trim(); card.style.setProperty('--h', String(authorHue(c.author))); card.replaceChildren(h('b', {}, c.author), h('small', {}, new Date(c.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })), h('p', {}, `${c.kind === 'ins' ? 'Added' : 'Deleted'}: ${c.what && c.what !== 'paragraph' ? c.what : words1.length > 90 ? words1.slice(0, 90) + '…' : words1}`), h('div', {}, b('Accept', true), b('Reject', false)));
  const at = view.coordsAtPos(Math.min(s.selection.head, s.doc.content.size)), box = canvas.getBoundingClientRect(); if (at.bottom < box.top || at.top > box.bottom) { card.hidden = true; return; } card.style.top = `${Math.min(at.bottom + 14, box.bottom - card.offsetHeight - 6)}px`; card.style.left = `${Math.max(box.left + 6, Math.min(at.left - 30, box.right - card.offsetWidth - 20))}px`;
}
let edits = 0, savedAt = 0, rev = ''; const peers = 'BroadcastChannel' in window ? new BroadcastChannel('ieee-paper-editor') : null;
function dirty() { edits++; saved.textContent = 'Saving…'; clearTimeout(saveT); saveT = setTimeout(() => void flush(), 500); clearTimeout(docT); docT = setTimeout(afterDoc, 350); schedule(); }
let writing: Promise<void> = Promise.resolve();
const flush = () => { recorder.capture(); return (writing = writing.then(store, store)); };
async function store() {
  clearTimeout(saveT); if (!paperId || edits === savedAt) return; const mine = edits, doc = view.state.doc, used = usedAssets(doc);
  try {
    // Another window saved this paper meanwhile: keep both versions instead of overwriting one.
    const there = await paperRev(paperId); if (there && rev && there !== rev) { paperId = crypto.randomUUID(); rev = ''; paperName += ' (this window)'; nameBox.value = paperName; localStorage.setItem('paper', paperId); toast('This paper was also changed in another window. Your version here is now saved as a separate paper; both are in the File menu.', 12000); }
    const next = crypto.randomUUID(); await savePaper({ id: paperId, name: paperName, time: Date.now(), rev: next, doc: doc.toJSON() }, [...assets.map.values()].filter((a) => used.has(a.name))); rev = next; savedAt = mine; peers?.postMessage({ id: paperId, rev }); clearRescue(); if (edits === mine) saved.textContent = 'Saved in this browser';
  } catch { saved.textContent = 'Not saved in the browser. Use Save.'; }
}
peers?.addEventListener('message', (e) => { if (e.data.id === paperId && e.data.rev !== rev && edits === savedAt) void restore(paperId); });
/** Pictures of a figure copied from another paper come along from the browser's store. */
async function adopt() {
  const gone = [...usedAssets(view.state.doc)].filter((n) => !assets.get(n)); let got = false; for (const n of gone) { const a = await findAsset(n).catch(() => undefined); if (a) { assets.put(a); got = true; } }
  if (got) { view.setProps({ nodeViews: nodeViews(assets, (p) => void editMath(p), (p) => void editRaw(p)) }); dirty(); }
}
function checkInfo() { const j = journalOf(view.state.doc); checkBtn.hidden = !j; if (!j) return; const n = checkPaper(view.state.doc, pageCount).filter((c) => !c.ok).length; checkBtn.textContent = n ? `${j.short}: ${n} to check` : `${j.short}: all checks pass`; }
function afterDoc() { const t = view.state.doc.textBetween(0, view.state.doc.content.size, ' ', ' '); words.textContent = `${(t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length} words`; if (view$.nav) drawOutline(); void adopt(); checkInfo(); lazyUi(); }
function drawOutline() { const n = num(); outline.replaceChildren(h('b', {}, 'Navigation'), ...[...n.headings].map(([pos, label]) => { const x = view.state.doc.nodeAt(pos)!; return h('button', { type: 'button', class: `ol${x.attrs.level}`, onclick: () => goTo(view, pos) }, `${label}${label.startsWith('Appendix') ? ': ' : ''}${x.textContent || '(empty heading)'}`); })); }
function schedule(ms = 450) { if (!view$.pdf || !paperId) return; clearTimeout(buildT); buildT = setTimeout(() => void compile(), ms); }
let engine: Engine | null = null, pdf: PdfView | null = null;
/** Blocks LaTeX rejected, by node: replaced by a marked box so the rest of the paper still builds. */
let autoWas = false;
const skipped = new Map<PMNode, string>(); let lastPre = '';
/** An environment that is never closed would swallow the rest of the paper. */
function unclosed(src: string): string | null {
  if (/\\(def|let|(re)?new(command|environment)|NewDocument\w+)\b/.test(src)) return null; const open: string[] = []; let t = src.replace(/(^|[^\\])%.*$/gm, '$1');
  for (let m; (m = /\\(begin|end)\s*\{([^{}]*)\}/.exec(t));) { t = t.slice(m.index + m[0].length); if (m[1] === 'end') { if (open.pop() !== m[2]) return `\\end{${m[2]}} has no \\begin`; } else if (/^(verbatim|lstlisting|comment)\*?$/.test(m[2])) { const e = t.indexOf(`\\end{${m[2]}}`); if (e < 0) return `\\begin{${m[2]}} is never closed`; t = t.slice(e + 6 + m[2].length); } else open.push(m[2]); }
  return open.length ? `\\begin{${open.at(-1)}} is never closed` : null;
}
async function compile() {
  engine ??= new Engine(); const doc = view.state.doc; const at = new Map<PMNode, number>(); doc.forEach((n, p) => at.set(n, p)); for (const n of skipped.keys()) if (!at.has(n)) skipped.delete(n);
  if (doc.attrs.preamble !== lastPre) { skipped.clear(); lastPre = doc.attrs.preamble; } const broken = () => doc.forEach((n) => { const m = n.type.name === 'raw_block' ? unclosed(n.attrs.latex) : null; if (m) skipped.set(n, m); }); broken();
  const opts = () => ({ numbering: computeNumbering(doc), skip: new Set([...skipped.keys()].map((n) => at.get(n)!)), final: layoutOf(doc).markup === 'final' });
  const mine = paperNo; let t = toLatex(doc, opts()); if (build?.pdf && build.tex === t.tex && !needFig()) return; buildInfo.textContent = 'Building…'; const figs = figKey();
  try {
    let r = await engine.compile(t.tex, assets, usedAssets(doc)); if (!r || mine !== paperNo) return; let err = texError(r.log); const first = r;
    for (let k = 0; err && k < 8 && !stopSkips; k++) {
      let pos = -1; for (const [n, p] of t.lines) if (n <= err.line) pos = p; const n = pos >= 0 ? doc.nodeAt(pos) : null; if (!n || n.type.name === 'bibliography' || skipped.has(n) || doc.resolve(pos).index(0) < 5) break;
      skipped.set(n, err.message); t = toLatex(doc, opts()); const again = await engine.compile(t.tex, assets, usedAssets(doc)); if (!again || mine !== paperNo) return; r = again; err = texError(r.log);
    }
    if (err) { skipped.clear(); broken(); r = first; err = texError(r.log); }
    build = r; lines = t.lines; lastFigs = figs; const gone = err ? [] : texLost(r.log), wide = err ? null : texOverfull(r.log), tall = err ? null : texTall(r.log), bad = [...skipped][0], lost = dangling(doc, num().targets).length;
    buildInfo.classList.toggle('bad', !!err || !r.pdf || !!t.unsupported.length || !!wide || !!tall || !!gone.length || !!bad || !!lost);
    if (r.pdf) { pdf ??= new PdfView(pdfHost, locate); if (view$.pdf) await pdf.show(r.pdf); }
    const pages = `${pdf?.count || '?'} page${pdf?.count === 1 ? '' : 's'}`; pageCount = pdf?.count ?? 0;
    buildInfo.textContent = err ? `LaTeX problem: ${err.message}` : bad ? `LaTeX problem: ${bad[1]}. Left out of the PDF: ${skipped.size} item${skipped.size > 1 ? 's' : ''}. Click to go there` : !r.pdf ? 'LaTeX could not build this version' : lost ? `${lost} reference${lost > 1 ? 's point' : ' points'} at something that was deleted (??). Click to go there` : t.unsupported.length ? `Not available in the PDF font: ${t.unsupported.slice(0, 8).join(' ')}` : gone.length ? `LaTeX code points at something that is not in the paper (??): ${gone.slice(0, 3).join(', ')}` : tall ? `A figure, table or algorithm is ${Math.round(tall.pt)} pt too tall for the page and is cut off: click to see it` : wide ? `Too wide for its column by ${Math.round(wide.pt)} pt: click to see it` : `${pages} · built in ${(r.ms / 1000).toFixed(1)} s`;
    buildInfo.title = buildInfo.classList.contains('bad') ? 'Click to go to the problem' : 'Click for the LaTeX log'; onBuilt();
  } catch (e) { buildInfo.textContent = `LaTeX engine: ${(e as Error).message}`; buildInfo.classList.add('bad'); }
}
let pageCount = 0; const stopSkips = false; const onBuilt = () => { checkInfo(); };
let lastFigs = ''; const figKey = () => [...usedAssets(view.state.doc)].map((n) => `${n}:${assets.get(n)?.data.length}`).join(); const needFig = () => figKey() !== lastFigs;
function showProblem() { const bad = [...skipped.keys()][0]; if (bad) { let p = -1; view.state.doc.forEach((n, o) => { if (n === bad) p = o; }); if (p >= 0) return goTo(view, p); } const lost = dangling(view.state.doc, num().targets)[0]; if (lost !== undefined && !texError(build?.log ?? '')) { view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, lost)).scrollIntoView()); (view.nodeDOM(lost) as HTMLElement | null)?.scrollIntoView?.({ block: 'center' }); return view.focus(); } const e = build && (texError(build.log) ?? texTall(build.log) ?? texOverfull(build.log)); if (e?.line) { let pos = -1; for (const [n, p] of lines) if (n <= e.line) pos = p; if (pos >= 0) { goTo(view, pos); return; } } void logDialog(build?.log ?? 'Not built yet.'); }
/** From a double-clicked PDF line to the same words in the editor. */
function locate(text: string) {
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); const want = text.split(/\s+/).map(flat).filter((w) => w.length > 1); let best = -1, score = 0;
  view.state.doc.descendants((n, pos) => { if (!n.isTextblock) return !n.isAtom; const t = n.textBetween(0, n.content.size, ' ', ' '); const f = flat(t); for (let k = Math.min(want.length, 6); k > 0; k--) for (let i = 0; i + k <= want.length; i++) { const w = want.slice(i, i + k).join(''); if (w.length <= score) continue; if (f.includes(w)) { score = w.length; const m = t.toLowerCase().indexOf(want[i]); best = pos + 1; let left = m; if (m >= 0) n.forEach((c, o) => { if (left >= 0 && c.isText && left < c.text!.length) { best = pos + 1 + o + left; left = -1; } else if (left >= 0) left -= c.isText ? c.text!.length : 1; }); } } return false; });
  if (best < 0 || score < 3) return; view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(best)))); const d = view.domAtPos(best).node; (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'center' }); view.focus();
}

splitter.addEventListener('pointerdown', (e) => { splitter.setPointerCapture(e.pointerId); const mv = (ev: PointerEvent) => { pdfPane.style.flexBasis = `${Math.min(innerWidth * 0.7, Math.max(260, innerWidth - ev.clientX))}px`; }; splitter.addEventListener('pointermove', mv); splitter.addEventListener('pointerup', () => { splitter.removeEventListener('pointermove', mv); localStorage.setItem('pw', pdfPane.style.flexBasis); }, { once: true }); });
pdfPane.style.flexBasis = localStorage.getItem('pw') ?? '';
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented && !document.querySelector('dialog[open]')) { const k = e.key.toLowerCase(); if (k === 's') { e.preventDefault(); void save(); } else if (k === 'f') { e.preventDefault(); openFind(); } else if (k === 'o') { e.preventDefault(); void openPaper(); } } });
const rescue = () => { if (paperId && edits !== savedAt) putRescue(paperId, rev, view.state.doc.toJSON()); };
addEventListener('visibilitychange', () => { if (document.hidden) { rescue(); void flush(); void recorder.settle(); } }); addEventListener('pagehide', rescue); addEventListener('beforeunload', rescue);

mount(); applyView(); backupUi(); void recorder.restoreFolder();
// The browser needs a click before it lets the page write to the folder again.
addEventListener('click', () => { if (recorder.disk === 'ask') void recorder.resume(); }, { once: true, capture: true });
const start = async () => { const id = localStorage.getItem('paper'); if (id && await restore(id).catch(() => false)) return; await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper'); };
void start().then(() => document.fonts.ready).then(() => { document.body.dataset.ready = '1'; });
Object.assign(window, { __app: { recorder, readBackup, get view() { return view; }, get build() { return build; }, assets, toLatex, toZip: () => toZip(view.state.doc, assets), open: (f: File) => openPaper(f), setDoc: (d: PMNode) => setPaper(d, crypto.randomUUID(), 'Test'), schema, rawLog, docx: async () => (await import('./docx/export')).toDocx(view.state.doc, (n) => assets.get(n), await rawPictures(view.state.doc, toLatex(view.state.doc).tex, engine ??= new Engine(), assets)) } });
void AllSelection; void DOMSerializer; void undoDepth; void redoDepth;
