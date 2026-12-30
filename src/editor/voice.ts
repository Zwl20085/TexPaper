import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { Mapping } from 'prosemirror-transform';
import { Decoration, DecorationSet } from 'prosemirror-view';

/**
 * Spoken comments. The sound is kept beside the pictures; what is kept in the paper is who spoke, and a track of
 * where the speaker was looking. A place is known by its number and its first words, so it is found again after the
 * paper went through LaTeX, or was changed by a program that knows nothing about the recording.
 */
export interface Place {
  i: number;
  x: string;
}
/** Seconds, place, first and last character in it, and 1 for a click or a selection, 0 for where the mouse or the page was. */
export type Look = [t: number, p: number, from: number, to: number, kind: 0 | 1];
export interface Note {
  id: string;
  asset: string;
  by: string;
  at: string;
  secs: number;
  places: Place[];
  track: Look[];
}
export const notesOf = (doc: PMNode) => doc.attrs.voice as Note[];
export const voiceAssets = (doc: PMNode) => new Set(notesOf(doc).map((n) => n.asset));

/** A piece of the paper that can be pointed at. `at` is where its text starts, or the block itself for a figure or an equation. */
export interface Unit {
  at: number;
  text: string;
  node: PMNode;
}
const known = new WeakMap<PMNode, Unit[]>();
/** One character for each position, so that offsets fit. */
export const flatText = (n: PMNode) => n.textBetween(0, n.content.size, ' ', ' ');
export function unitsOf(doc: PMNode): Unit[] {
  let u = known.get(doc);
  if (u) return u;
  const out: Unit[] = (u = []);
  doc.descendants((n, p) => {
    if (n.isTextblock) {
      out.push({ at: p + 1, text: flatText(n), node: n });
      return false;
    }
    if (n.type.name === 'figure')
      out.push({
        at: p,
        text: n.attrs.images.map((i: { asset: string; from?: string }) => i.from ?? i.asset).join(' '),
        node: n,
      });
    else if (n.isAtom) out.push({ at: p, text: String(n.attrs.latex ?? n.type.name), node: n });
    return !n.isAtom;
  });
  known.set(doc, out);
  return out;
}
/** The unit at a position; `inside` is the block under the mouse, for pictures. */
export function unitAt(doc: PMNode, pos: number, inside = -1): Unit | undefined {
  const $p = doc.resolve(Math.max(0, Math.min(pos, doc.content.size))),
    at = $p.parent.isTextblock ? $p.start() : -1,
    u = unitsOf(doc);
  if (at < 0) return u.find((x) => x.at === pos) ?? u.find((x) => x.at === inside);
  let a = 0,
    b = u.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (u[m].at === at) return u[m];
    if (u[m].at < at) a = m + 1;
    else b = m - 1;
  }
  return undefined;
}
const HEAD = 80,
  words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
export const placeOf = (i: number, u: Unit): Place => ({ i, x: u.text.slice(0, HEAD) });
/** Where a place is now: the same words, else nearly the same ones. -1 when nothing like it is left. */
function find(units: Unit[], p: Place): number {
  const head = (u: Unit | undefined) => u?.text.slice(0, HEAD);
  if (head(units[p.i]) === p.x) return units[p.i].at;
  if (!p.x.trim()) return -1;
  let best = -1,
    far = 1e9;
  const near = (test: (s: string) => boolean) => {
    units.forEach((u, i) => {
      if (Math.abs(i - p.i) < far && test(head(u)!)) {
        best = u.at;
        far = Math.abs(i - p.i);
      }
    });
    return best >= 0;
  };
  const start = p.x.slice(0, 30);
  if (near((s) => s === p.x) || (start.length > 15 && near((s) => s.startsWith(start)))) return best;
  const w = words(p.x);
  if (w.size < 3) return -1;
  let top = 0.5;
  units.forEach((u) => {
    const v = words(u.text.slice(0, HEAD * 2));
    let n = 0;
    for (const x of w) if (v.has(x)) n++;
    if (n / w.size > top) {
      top = n / w.size;
      best = u.at;
    }
  });
  return best;
}

/** A recording with its places as positions in the open paper. They move along with every edit; `places` and `track` are the recording's own until an edit takes words into another paragraph, or a passage away. */
export interface Live {
  note: Note;
  places: Place[];
  track: Look[];
  at: number[];
  a: number[];
  b: number[];
}
function live(note: Note, doc: PMNode): Live {
  const l: Live = {
    note,
    places: note.places,
    track: note.track,
    at: note.places.map(() => -1),
    a: note.track.map(() => -1),
    b: note.track.map(() => -1),
  };
  settle(l, doc);
  return l;
}
/** Looks for the places that are lost: a paragraph may have been cut and pasted elsewhere, or have come back with Undo. */
function settle(l: Live, doc: PMNode) {
  const back = new Set<number>();
  l.places.forEach((p, i) => {
    if (l.at[i] < 0 && (l.at[i] = find(unitsOf(doc), p)) >= 0) back.add(i);
  });
  if (!back.size) return;
  l.track.forEach(([, p, from, to], k) => {
    if (!back.has(p) || l.a[k] >= 0 || from < 0) return;
    const u = unitAt(doc, l.at[p]),
      end = u?.node.isTextblock ? u.text.length : 0;
    l.a[k] = l.at[p] + Math.min(from, end);
    l.b[k] = l.at[p] + Math.min(Math.max(from, to), end);
  });
}
function moved(l: Live, m: Mapping, before: PMNode, doc: PMNode): Live {
  const text = (p: number) => {
      const $p = doc.resolve(p);
      return $p.parent.isTextblock ? $p.start() : -1;
    },
    places = [...l.places],
    track = [...l.track];
  const at = l.at.map((p, i) => {
    if (p < 0) return p;
    let q: number;
    if (before.resolve(p).parent.isTextblock) q = text(m.map(p, -1));
    else {
      const r = m.mapResult(p, 1);
      q = r.deleted ? -1 : r.pos;
    }
    // Remembered as it was last, not as it was when it was recorded: it may come back somewhere else.
    if (q < 0) {
      const u = unitsOf(before),
        n = u.findIndex((x) => x.at === p);
      if (n >= 0) places[i] = placeOf(n, u[n]);
    }
    return q;
  });
  const a = [...l.a],
    b = [...l.b];
  track.forEach((t, k) => {
    const x = l.a[k],
      y = l.b[k];
    if (x < 0) return;
    let p = m.map(x, 1),
      q = m.map(y, -1),
      gone = x === y ? m.mapResult(x, 1).deletedAcross && at[t[1]] < 0 : false;
    // Other words in place of the marked ones take over the mark.
    if (x < y && q <= p) {
      p = m.map(x, -1);
      q = m.map(y, 1);
      gone = q <= p;
    }
    const start = gone ? -1 : text(p);
    if (start < 0) {
      a[k] = b[k] = -1;
      track[k] = at[t[1]] < 0 ? [t[0], t[1], x - l.at[t[1]], y - l.at[t[1]], t[4]] : [t[0], t[1], -1, -1, t[4]];
      return;
    }
    a[k] = p;
    b[k] = Math.max(p, q);
    if (start === at[t[1]]) return;
    // The words are in another paragraph now, after Enter before them or when two were joined.
    let n = at.indexOf(start);
    if (n < 0) {
      n = at.push(start) - 1;
      places.push({ i: 0, x: '' });
    }
    track[k] = [t[0], n, t[2], t[3], t[4]];
  });
  // Dragged elsewhere in one step, or pasted now.
  const r = { note: l.note, places, track, at, a, b };
  if (at.some((p, i) => p < 0 && (l.at[i] >= 0 || doc.content.size - before.content.size > 3))) settle(r, doc);
  return r;
}

interface VoiceState {
  live: Map<string, Live>;
  show: { id: string; k: number } | null;
}
export const voiceKey = new PluginKey<VoiceState>('voice');
const all = (doc: PMNode, old?: VoiceState['live'], m?: Mapping, before?: PMNode) =>
  new Map(
    notesOf(doc).map((n) => {
      const o = old?.get(n.id);
      return [n.id, o?.note === n ? moved(o, m!, before!, doc) : live(n, doc)];
    }),
  );
export const voicePlugin = () =>
  new Plugin<VoiceState>({
    key: voiceKey,
    state: {
      init: (_c, s) => ({ live: all(s.doc), show: null }),
      apply(tr, v) {
        const show = tr.getMeta(voiceKey) as VoiceState['show'] | undefined;
        if (!tr.docChanged && show === undefined) return v;
        return {
          live:
            !tr.docChanged || (!v.live.size && !notesOf(tr.doc).length)
              ? v.live
              : all(tr.doc, v.live, tr.mapping, tr.before),
          show: show === undefined ? v.show : show,
        };
      },
    },
    props: {
      decorations(s) {
        const v = voiceKey.getState(s)!,
          w = v.show && whereIs(s, v.show.id, v.show.k);
        if (!w) return null;
        const from = w.unit.node.isTextblock ? w.unit.at - 1 : w.unit.at,
          d = [Decoration.node(from, from + w.unit.node.nodeSize, { class: 'voice-at' })];
        if (w.to > w.from) d.push(Decoration.inline(w.from, w.to, { class: w.sure ? 'voice-mark' : 'voice-word' }));
        return DecorationSet.create(s.doc, d);
      },
    },
  });
/** What the speaker was at: the block, and the words in it. Null when that part of the paper is gone. */
export function whereIs(
  s: EditorState,
  id: string,
  k: number,
): { unit: Unit; from: number; to: number; sure: boolean } | null {
  const l = voiceKey.getState(s)?.live.get(id),
    look = l?.track[k];
  if (!l || !look) return null;
  const p = look[1];
  if (l.at[p] < 0) settle(l, s.doc);
  if (l.at[p] < 0) return null;
  const unit = unitAt(s.doc, l.at[p]);
  if (!unit) return null;
  let from = l.a[k],
    to = l.b[k];
  if (from < 0 || !unit.node.isTextblock) return { unit, from: unit.at, to: unit.at, sure: !!look[4] };
  // A single spot shows as the word around it, and a part of a word as the whole.
  const t = unit.text,
    c = (i: number) => /[^\s]/.test(t[i] ?? ' ');
  let a = Math.min(from - unit.at, t.length),
    b = Math.max(a, Math.min(to - unit.at, t.length));
  if (a === b && !c(a) && !c(a - 1)) while (a < t.length && !c(a)) b = ++a;
  const one = a === b,
    w = (i: number) => (one ? c(i) : /[\p{L}\p{N}]/u.test(t[i] ?? ' '));
  if (one || w(a)) while (w(a - 1)) a--;
  if (one || w(b - 1)) while (w(b)) b++;
  from = unit.at + a;
  to = unit.at + b;
  return { unit, from, to, sure: !!look[4] };
}
/** The paper with every place written down as it is now; this is what goes into a file. */
export function freshen(s: EditorState): PMNode {
  const v = voiceKey.getState(s),
    old = notesOf(s.doc);
  if (!v || !old.length) return s.doc;
  const units = unitsOf(s.doc),
    index = new Map(units.map((u, i) => [u.at, i]));
  const voice = old.map((n) => {
    const l = v.live.get(n.id);
    if (!l) return n;
    settle(l, s.doc);
    const at = l.at.map((p) => index.get(p) ?? -1);
    return {
      ...n,
      places: l.places.map((p, i) => (at[i] < 0 ? p : placeOf(at[i], units[at[i]]))),
      track: l.track.map((t, k): Look => {
        if (at[t[1]] < 0 || l.a[k] < 0) return t;
        const o = l.at[t[1]],
          end = units[at[t[1]]].text.length,
          a = Math.min(l.a[k] - o, end);
        return [t[0], t[1], a, Math.max(a, Math.min(l.b[k] - o, end)), t[4]];
      }),
    };
  });
  return JSON.stringify(voice) === JSON.stringify(old)
    ? s.doc
    : s.doc.type.create({ ...s.doc.attrs, voice }, s.doc.content);
}

// ---------- in the file ----------
const EXT: Record<string, string> = { webm: 'audio/webm', mp4: 'audio/mp4', ogg: 'audio/ogg' };
export const soundName = (id: string, mime: string) =>
  `voice-${id}.${Object.keys(EXT).find((k) => mime.includes(k)) ?? 'webm'}`;
export const soundMime = (name: string) => EXT[name.split('.').pop()!] ?? '';
export const VOICE_FILE = 'review/voice.json';
/** Reads the list from a file somebody sent; anything that does not fit is left out. */
export function readNotes(text: string): Note[] {
  let j: { notes?: unknown };
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  const int = (x: unknown, lo: number): x is number => Number.isInteger(x) && (x as number) >= lo,
    out: Note[] = [],
    ids = new Set<string>();
  for (const n of Array.isArray(j?.notes) ? (j.notes as Note[]) : []) {
    if (
      !n ||
      typeof n.id !== 'string' ||
      ids.has(n.id) ||
      typeof n.asset !== 'string' ||
      !/^voice-[\w-]+\.(webm|mp4|ogg)$/.test(n.asset) ||
      !Number.isFinite(n.secs) ||
      !Array.isArray(n.places) ||
      !Array.isArray(n.track)
    )
      continue;
    ids.add(n.id);
    const places = n.places.map((p) => ({ i: int(p?.i, 0) ? p.i : 0, x: String(p?.x ?? '').slice(0, HEAD) }));
    out.push({
      id: n.id,
      asset: n.asset,
      by: String(n.by ?? ''),
      at: String(n.at ?? ''),
      secs: Math.max(0, n.secs),
      places,
      track: n.track
        .filter(
          (t) =>
            Array.isArray(t) &&
            Number.isFinite(t[0]) &&
            int(t[1], 0) &&
            t[1] < places.length &&
            int(t[2], -1) &&
            int(t[3], -1),
        )
        .map((t): Look => [t[0], t[1], t[2], t[3], t[4] ? 1 : 0])
        .sort((a, b) => a[0] - b[0]),
    });
  }
  return out;
}

// ---------- the track ----------
/** Writes the track while somebody speaks. */
export class Tracker {
  places: Place[] = [];
  track: Look[] = [];
  private index = new Map<string, number>();
  /** False when nothing new is said by it. */
  add(t: number, doc: PMNode, at: number, from: number, to: number, kind: 0 | 1): boolean {
    const units = unitsOf(doc),
      i = units.findIndex((u) => u.at === at);
    if (i < 0) return false;
    const pl = placeOf(i, units[i]),
      key = `${i} ${pl.x}`;
    let p = this.index.get(key);
    const last = this.track.at(-1);
    t = Math.round(t * 10) / 10;
    // The mouse rests near a click for a while; the click says more.
    if (!kind && last && last[1] === p && (last[4] ? t - last[0] < 4 : Math.abs(last[2] - from) < 12)) return false;
    if (kind && last && last[1] === p && last[4] && last[2] === from && last[3] === to) return false;
    if (p === undefined) {
      p = this.places.push(pl) - 1;
      this.index.set(key, p);
    }
    if (last && t - last[0] < 0.3 && last[4] <= kind) this.track.pop();
    this.track.push([t, p, from, to, kind]);
    return true;
  }
}
/** The number of the entry that holds at a moment. */
export function lookAt(n: Note, t: number): number {
  let a = 0,
    b = n.track.length - 1,
    k = -1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (n.track[m][0] <= t + 0.05) {
      k = m;
      a = m + 1;
    } else b = m - 1;
  }
  return k;
}
/** The places where the speaker stayed or clicked, for the list. Passing over a paragraph is not a stop. */
export function stops(n: Note, stay = 2.5): number[] {
  const groups: { p: number; k: number; from: number; sure: boolean }[] = [];
  n.track.forEach((t, k) => {
    const g = groups.at(-1);
    if (g && g.p === t[1]) {
      if (t[4] && !g.sure) {
        g.sure = true;
        g.k = k;
      }
    } else groups.push({ p: t[1], k, from: t[0], sure: !!t[4] });
  });
  const kept = groups.filter((g, i) => g.sure || (groups[i + 1]?.from ?? n.secs) - g.from >= stay);
  return kept.filter((g, i) => i === 0 || kept[i - 1].p !== g.p || g.sure).map((g) => g.k);
}
