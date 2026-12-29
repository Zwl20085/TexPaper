import { EditorState } from 'prosemirror-state';
import JSZip from 'jszip';
import { expect, test } from 'vitest';
import { Assets } from '../src/files/assets';
import { merge } from '../src/model/merge';
import { blankDoc, schema } from '../src/model/schema';
import { openFile, toZip } from '../src/files/storage';
import {
  freshen,
  lookAt,
  notesOf,
  readNotes,
  stops,
  Tracker,
  unitsOf,
  voicePlugin,
  whereIs,
  type Note,
} from '../src/editor/voice';

const S = schema,
  P = (t: string) => S.nodes.paragraph.create(null, t ? S.text(t) : undefined);
const A = 'The converter has a high gain and a low loss at full load.',
  B = 'A second paragraph explains the control loop in detail.',
  C = 'The measured efficiency is above ninety percent.';
const paper = (...l: string[]) => {
  const d = blankDoc();
  const kids = [0, 1, 2, 3, 4].map((i) => d.child(i));
  return d.type.create(d.attrs, [...kids, ...l.map(P), S.nodes.bibliography.create()]);
};
const at = (d: ReturnType<typeof paper>, t: string) => unitsOf(d).find((u) => u.text.includes(t))!;
function spoken(d: ReturnType<typeof paper>, id = 'n1'): Note {
  const t = new Tracker();
  const b = at(d, 'second'),
    c = at(d, 'measured');
  t.add(0, d, at(d, 'converter').at, 4, 4, 0);
  t.add(5, d, b.at, 32, 44, 1);
  t.add(12, d, c.at, 4, 12, 1);
  return {
    id,
    asset: `voice-${id}.webm`,
    by: 'Prof. Li',
    at: '2026-01-01T10:00:00Z',
    secs: 20,
    places: t.places,
    track: t.track,
  };
}
const withNote = (d: ReturnType<typeof paper>, ...n: Note[]) => d.type.create({ ...d.attrs, voice: n }, d.content);
const state = (d: ReturnType<typeof paper>) => EditorState.create({ doc: d, plugins: [voicePlugin()] });
const said = (s: EditorState, k: number) => {
  const w = whereIs(s, 'n1', k);
  return w && s.doc.textBetween(w.from, w.to);
};
const sound = () => {
  const a = new Assets();
  a.put({ name: 'voice-n1.webm', mime: 'audio/webm', data: new Uint8Array([1, 2, 3]), w: 0, h: 0 });
  return a;
};

test('the track points at words, and a single spot at the word around it', () => {
  const s = state(withNote(paper(A, B, C), spoken(paper(A, B, C))));
  expect([0, 1, 2].map((k) => said(s, k))).toEqual(['converter', 'control loop', 'measured']);
});
test('places follow edits, and are written down as they are then', () => {
  let s = state(withNote(paper(A, B, C), spoken(paper(A, B, C))));
  s = s.apply(s.tr.insert(at(s.doc, 'converter').at - 1, P('A new start.')));
  s = s.apply(s.tr.insertText('Indeed, a', at(s.doc, 'second').at, at(s.doc, 'second').at + 1));
  expect([0, 1, 2].map((k) => said(s, k))).toEqual(['converter', 'control loop', 'measured']);
  const again = state(freshen(s));
  expect([0, 1, 2].map((k) => said(again, k))).toEqual(['converter', 'control loop', 'measured']);
  expect(freshen(again)).toBe(again.doc);
});
test('a deleted passage is gone, and comes back with its text', () => {
  let s = state(withNote(paper(A, B, C), spoken(paper(A, B, C))));
  const u = at(s.doc, 'second');
  s = s.apply(s.tr.delete(u.at - 1, u.at - 1 + u.node.nodeSize));
  expect(said(s, 1)).toBeNull();
  expect(said(s, 2)).toBe('measured');
  s = s.apply(s.tr.insert(at(s.doc, 'measured').at - 1 + at(s.doc, 'measured').node.nodeSize, P(B)));
  expect(said(s, 1)).toBe('control loop');
});
const start = () => state(withNote(paper(A, B, C), spoken(paper(A, B, C)))),
  saved = (s: EditorState) => state(freshen(s));
const cut = (s: EditorState) => {
    const u = at(s.doc, 'second'),
      n = u.node,
      t = s.apply(s.tr.delete(u.at - 1, u.at - 1 + n.nodeSize)),
      e = at(t.doc, 'measured');
    return t.apply(t.tr.insert(e.at - 1 + e.node.nodeSize, n));
  },
  grow = (s: EditorState) => s.apply(s.tr.insertText('so called ', at(s.doc, 'second').at + 32));
test('a full stop after a marked word is not marked', () => {
  const d = paper(A, 'It is in use. Then more.', C),
    n = spoken(paper(A, B, C)),
    i = unitsOf(d).findIndex((u) => u.text.includes('in use'));
  expect(
    said(state(withNote(d, { ...n, places: [{ i, x: 'It is in use. Then more.' }], track: [[0, 0, 9, 12, 1]] })), 0),
  ).toBe('use');
});
test('Enter before the marked words: the mark goes with them, also when that half is moved', () => {
  let s = start();
  s = s.apply(s.tr.split(at(s.doc, 'second').at + 19));
  for (const x of [s, saved(s)]) {
    expect([0, 1, 2].map((k) => said(x, k))).toEqual(['converter', 'control loop', 'measured']);
    expect(whereIs(x, 'n1', 1)!.unit.text).toMatch(/^explains|^s the/);
  }
  const u = whereIs(s, 'n1', 1)!.unit;
  let t = s.apply(s.tr.delete(u.at - 1, u.at - 1 + u.node.nodeSize));
  t = t.apply(t.tr.insert(at(t.doc, 'converter').at - 1, u.node));
  expect(said(t, 1)).toBe('control loop');
  expect(said(saved(t), 1)).toBe('control loop');
  s = s.apply(s.tr.join(u.at - 1));
  expect(said(s, 1)).toBe('control loop');
  expect(said(saved(s), 1)).toBe('control loop');
  const w = saved(s);
  expect(freshen(w)).toBe(w.doc);
});
const drag = (s: EditorState) => {
  const u = at(s.doc, 'second'),
    tr = s.tr.delete(u.at - 1, u.at - 1 + u.node.nodeSize);
  return s.apply(tr.insert(at(tr.doc, 'converter').at - 1, u.node));
};
test('a paragraph that is changed and moved, in either order', () => {
  for (const s of [
    grow(drag(start())),
    drag(grow(start())),
    grow(cut(start())),
    cut(grow(start())),
    cut(grow(cut(start()))),
  ]) {
    expect(said(s, 1)).toBe('control loop');
    expect(said(saved(s), 1)).toBe('control loop');
  }
});
test('other words for the marked ones take over the mark; with the words gone, the paragraph is meant', () => {
  const s = start(),
    p = at(s.doc, 'second').at + 32;
  expect(said(s.apply(s.tr.insertText('feedback', p, p + 12)), 1)).toBe('feedback');
  let t = s.apply(s.tr.insertText('f', p, p + 12));
  for (const [i, c] of [...'eedback'].entries()) t = t.apply(t.tr.insertText(c, p + 1 + i));
  expect(said(t, 1)).toBe('feedback');
  t = s.apply(s.tr.delete(p, p + 12));
  for (const x of [t, saved(t)]) {
    expect(said(x, 1)).toBe('');
    expect(whereIs(x, 'n1', 1)!.unit.text).toMatch(/^A second/);
  }
});
test('the file keeps sound and places; a project for the journal has neither', async () => {
  const d = withNote(paper(A, B, C), spoken(paper(A, B, C))),
    blob = await toZip(d, sound()),
    a = new Assets(),
    r = await openFile(new File([blob], 'x.texpaper'), a);
  expect(notesOf(r.doc)).toEqual(notesOf(d));
  expect([...a.get('voice-n1.webm')!.data]).toEqual([1, 2, 3]);
  expect(said(state(r.doc), 1)).toBe('control loop');
  expect(new Uint8Array(await (await toZip(r.doc, a)).arrayBuffer())).toEqual(new Uint8Array(await blob.arrayBuffer()));
  const z = await JSZip.loadAsync(await (await toZip(d, sound(), false)).arrayBuffer());
  expect(Object.keys(z.files)).toEqual(['main.tex']);
});
test('a program that changed the text without the places does not lose them', () => {
  const n = spoken(paper(A, B, C));
  expect([0, 1, 2].map((k) => said(state(withNote(paper('New.', 'Newer.', A, C), n)), k))).toEqual([
    'converter',
    null,
    'measured',
  ]);
});
test('recordings of both sides stay in a merge', () => {
  const d = paper(A, B, C),
    [x, y, z] = ['a', 'b', 'c'].map((i) => spoken(d, i));
  const m = merge(withNote(d, x), withNote(d, x, y), withNote(d, x, z))!;
  expect((m.attrs.voice as Note[]).map((n) => n.id)).toEqual(['a', 'b', 'c']);
  expect(m.kept).toBe(true);
  expect(merge(withNote(d, x), withNote(d, x), withNote(d))!.attrs.voice as Note[]).toEqual([]);
  expect(merge(withNote(d, x), withNote(d, x), withNote(d, x))!.attrs).toEqual({});
});
test('moments and stops', () => {
  const n = spoken(paper(A, B, C));
  expect([lookAt(n, 0), lookAt(n, 4.9), lookAt(n, 6), lookAt(n, 99)]).toEqual([0, 0, 1, 2]);
  expect(stops(n)).toEqual([0, 1, 2]);
  expect(
    stops({
      ...n,
      track: [
        [0, 0, 1, 1, 0],
        [1, 1, 1, 1, 0],
        [2, 2, 1, 1, 0],
      ],
    }),
  ).toEqual([2]);
});
test('a damaged or hostile list is not trusted', () => {
  const n = spoken(paper(A, B, C));
  expect(readNotes('{')).toEqual([]);
  expect(readNotes('null')).toEqual([]);
  expect(
    readNotes(
      JSON.stringify({
        notes: [null, { ...n, asset: '../../x.exe' }, { ...n, track: [[1, 99, 0, 0, 1], 'x', [2, 0, 1, 1, 1]] }],
      }),
    ).map((x) => x.track),
  ).toEqual([[[2, 0, 1, 1, 1]]]);
});
