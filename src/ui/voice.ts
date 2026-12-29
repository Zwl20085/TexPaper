import * as I from 'lucide';
import type { EditorView } from 'prosemirror-view';
import type { Assets } from '../files/assets';
import { getSetting, setSetting } from '../files/storage';
import {
  lookAt,
  notesOf,
  soundName,
  stops,
  Tracker,
  unitAt,
  unitsOf,
  voiceKey,
  whereIs,
  type Note,
} from '../editor/voice';
import { h, icon, toast } from './dom';
import { confirmDialog } from './dialogs';

interface Host {
  view(): EditorView;
  canvas: HTMLElement;
  assets: Assets;
  me(): string;
  paper(): string;
  desk: boolean;
  save(): void;
  /** Something about the recordings, or whether one is made, is different now. */ changed(): void;
  panel(make: () => Node[]): void;
  /** The section a position is in. */ where(pos: number): string;
  /** Brings the part of the paper with this position on screen. */ show(pos: number): void;
}
/** A recording that is being made, kept in the browser's store in case the window goes away. */
interface Draft {
  paper: string;
  mime: string;
  sound: Blob;
  note: Omit<Note, 'asset'>;
}
interface Rec {
  rec: MediaRecorder;
  stream: MediaStream;
  parts: Blob[];
  mime: string;
  paper: string;
  id: string;
  by: string;
  at: string;
  track: Tracker;
  before: number;
  since: number;
  bar: HTMLElement;
  done: () => void;
  free: () => void;
  stopped: Promise<void>;
  timers: ReturnType<typeof setInterval>[];
  ctx?: AudioContext;
  off: () => void;
}
const DRAFT = 'voice-draft',
  LOCK = 'texpaper-voice',
  RATE = 32000,
  SPEEDS = [1, 1.25, 1.5, 2];
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const btn = (ic: I.IconNode, label: string, f: () => void, text = '', cls = 'sm') =>
  h(
    'button',
    {
      type: 'button',
      class: cls,
      title: label,
      'aria-label': label,
      onmousedown: (e: Event) => e.preventDefault(),
      onclick: f,
    },
    icon(ic, 17),
    text && h('span', {}, text),
  );

/** Speaking comments while reading, and listening to them while the page follows. Nothing leaves the computer: the sound is stored like a picture of the paper. */
export class Voice {
  private r: Rec | null = null;
  private starting = false;
  private ending: Promise<void> | null = null;
  constructor(private o: Host) {
    this.audio.addEventListener('ended', () => this.stop());
    this.audio.addEventListener('play', () => this.draw());
    this.audio.addEventListener('pause', () => this.draw());
    addEventListener('beforeunload', (e) => {
      if (this.r && !o.desk) e.preventDefault();
    });
    // Whoever scrolls or types while listening is not pulled away for a moment.
    for (const t of ['wheel', 'keydown', 'pointerdown'] as const)
      o.canvas.addEventListener(
        t,
        () => {
          this.hold = performance.now() + 5000;
        },
        { passive: true },
      );
  }

  // ---------- speaking ----------
  get recording() {
    return !!this.r;
  }
  /** Recording, and not paused. */
  get listening() {
    return this.r?.rec.state === 'recording';
  }
  private now(r: Rec) {
    return r.before + (r.rec.state === 'recording' ? (performance.now() - r.since) / 1000 : 0);
  }
  async toggle() {
    if (this.r) await this.finish();
    else await this.start();
  }
  async start() {
    if (this.r || this.starting) return;
    this.starting = true;
    this.stop();
    try {
      if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window))
        return void toast(
          'This browser cannot record sound. Use a current Chrome, Edge or Safari, or the installed app.',
          9000,
        );
      const free = await hold();
      if (!free) return void toast('Another window is recording already. Finish it there first.', 7000);
      let stream: MediaStream;
      const paper = this.o.paper();
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (e) {
        free();
        const n = (e as Error).name;
        return void toast(
          n === 'NotFoundError'
            ? 'No microphone was found. Connect one and try again.'
            : n === 'NotReadableError'
              ? 'The microphone is in use by another program, or it is switched off.'
              : this.o.desk
                ? 'The microphone is not allowed. On Windows, open Settings > Privacy & security > Microphone and allow desktop apps.'
                : 'The microphone is not allowed for this site. Click the icon at the left of the address bar, allow the microphone, and try again.',
          12000,
        );
      }
      if (paper !== this.o.paper()) {
        for (const t of stream.getTracks()) t.stop();
        return free();
      }
      const mime =
          ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) =>
            MediaRecorder.isTypeSupported(m),
          ) ?? '',
        rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: RATE });
      let done = () => {};
      const stopped = new Promise<void>((ok) => {
        done = ok;
      });
      const r: Rec = {
        rec,
        stream,
        parts: [],
        mime: (rec.mimeType || mime).split(';')[0],
        paper,
        id: crypto.randomUUID().slice(0, 8),
        by: this.o.me(),
        at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        track: new Tracker(),
        before: 0,
        since: performance.now(),
        bar: h('div', { class: 'recbar', role: 'region', 'aria-label': 'Recording' }),
        done,
        free,
        stopped,
        timers: [],
        off: () => {},
      };
      rec.ondataavailable = (e) => {
        if (e.data.size) r.parts.push(e.data);
      };
      rec.onstop = () => done();
      stream.getAudioTracks()[0].onended = () => {
        if (this.r === r) {
          toast('The microphone was disconnected. What you said so far is kept.', 8000);
          void this.finish();
        }
      };
      rec.start(1000);
      r.since = performance.now();
      this.r = r;
      this.drawBar(r);
      this.follow(r);
      this.o.changed();
    } catch (e) {
      toast(`Recording did not start: ${(e as Error).message}`, 9000);
    } finally {
      this.starting = false;
    }
  }
  private drawBar(r: Rec) {
    const time = h('b', { class: 'rt' }, '0:00'),
      meter = h('i'),
      at = h('span', { class: 'rat' }, 'Point at, click or select what you are talking about.'),
      dot = h('span', { class: 'rdot' });
    const pause = btn(
      I.Pause,
      'Pause',
      () => {
        if (r.rec.state === 'recording') {
          r.before = this.now(r);
          r.rec.pause();
        } else {
          r.rec.resume();
          r.since = performance.now();
        }
        const p = r.rec.state === 'paused';
        pause.replaceChildren(icon(p ? I.Play : I.Pause, 17), h('span', {}, p ? 'Go on' : 'Pause'));
        pause.title = p ? 'Go on' : 'Pause';
        pause.setAttribute('aria-label', pause.title);
        r.bar.classList.toggle('paused', p);
        this.o.changed();
      },
      'Pause',
    );
    r.bar.append(
      dot,
      time,
      h('span', { class: 'rmeter', title: 'How loud the microphone hears you' }, meter),
      at,
      pause,
      btn(I.Check, 'Finish, and keep the recording in this paper', () => void this.finish(), 'Done', 'sm go'),
      btn(I.Trash2, 'Throw this recording away', () => void this.discard()),
    );
    document.body.append(r.bar);
    let loud = performance.now(),
      told = false,
      level = () => 1;
    try {
      r.ctx = new AudioContext();
      const a = r.ctx.createAnalyser(),
        d = new Float32Array((a.fftSize = 1024));
      r.ctx.createMediaStreamSource(r.stream).connect(a);
      level = () => {
        a.getFloatTimeDomainData(d);
        let m = 0;
        for (const x of d) m = Math.max(m, Math.abs(x));
        return m;
      };
    } catch {
      /* the meter is a help only */
    }
    r.timers.push(
      setInterval(() => {
        time.textContent = mmss(this.now(r));
        const v = level();
        meter.style.width = `${Math.min(100, Math.sqrt(v) * 110)}%`;
        if (v > 0.004 || r.rec.state !== 'recording' || r.ctx?.state !== 'running') loud = performance.now();
        else if (!told && performance.now() - loud > 6000) {
          told = true;
          toast('No sound comes from the microphone. Check that it is the right one and not muted.', 9000);
        }
        const l = r.track.track.at(-1);
        if (l) at.textContent = `At: ${short(r.track.places[l[1]].x, 60)}`;
      }, 120),
      setInterval(() => void this.keepDraft(r), 10000),
    );
  }
  /** Notes where the speaker is: the mouse, the middle of the page when the mouse is elsewhere, and every click or selection. */
  private follow(r: Rec) {
    const c = this.o.canvas,
      o = new AbortController();
    r.off = () => o.abort();
    let mouse: [number, number] | null = null,
      last = 0,
      t: ReturnType<typeof setTimeout> | undefined;
    const at = (x: number, y: number) => {
      last = performance.now();
      const v = this.o.view(),
        p = v.posAtCoords({ left: x, top: y });
      if (p) this.atPos(p.pos, false, p.inside);
    };
    const page = () => {
      const b = c.getBoundingClientRect(),
        d = this.o.view().dom.getBoundingClientRect(),
        p = mouse ?? [Math.max(b.left, d.left) + Math.min(b.width, d.width) * 0.25, b.top + b.height * 0.35];
      at(p[0], p[1]);
    };
    c.addEventListener(
      'pointermove',
      (e) => {
        mouse = [e.clientX, e.clientY];
        if (performance.now() - last > 400) at(...mouse);
      },
      { signal: o.signal },
    );
    c.addEventListener(
      'pointerleave',
      () => {
        mouse = null;
      },
      { signal: o.signal },
    );
    c.addEventListener(
      'scroll',
      () => {
        clearTimeout(t);
        t = setTimeout(page, 350);
      },
      { signal: o.signal, passive: true },
    );
    // After the click the editor has set its selection.
    c.addEventListener(
      'pointerup',
      () =>
        setTimeout(() => {
          const s = this.o.view().state.selection;
          if (this.r === r) this.point(s.from, s.to, true);
        }, 30),
      { signal: o.signal },
    );
    page();
  }
  /** The speaker is at this place of the text. */
  atPos(pos: number, click: boolean, inside = -1) {
    if (pos >= 0) this.point(pos, pos, click, inside);
  }
  private point(from: number, to: number, click: boolean, inside = -1) {
    const r = this.r;
    if (!r || !this.listening) return;
    const doc = this.o.view().state.doc,
      at = unitAt(doc, from, inside),
      u = at ?? unitsOf(doc).find((x) => x.at >= from);
    if (!u) return; // between two blocks, the next one counts
    if (!at) from = to = u.at;
    const text = u.node.isTextblock,
      a = text ? from - u.at : -1,
      b = text ? Math.min(to - u.at, u.text.length) : -1;
    r.track.add(this.now(r), doc, u.at, a, b, click ? 1 : 0);
  }
  private note(r: Rec): Omit<Note, 'asset'> {
    return {
      id: r.id,
      by: r.by,
      at: r.at,
      secs: Math.round(this.now(r) * 10) / 10,
      places: r.track.places,
      track: r.track.track,
    };
  }
  private async keepDraft(r: Rec) {
    await setSetting(DRAFT, {
      paper: r.paper,
      mime: r.mime,
      sound: new Blob(r.parts, { type: r.mime }),
      note: this.note(r),
    } satisfies Draft).catch(() => {});
  }
  private async halt(r: Rec) {
    const note = this.note(r);
    for (const t of r.timers) clearInterval(t);
    r.off();
    if (r.rec.state !== 'inactive') r.rec.stop();
    else r.done();
    await r.stopped;
    for (const t of r.stream.getTracks()) t.stop();
    void r.ctx?.close();
    r.bar.remove();
    return note;
  }
  /** Ends the recording and puts it into the paper. Does nothing when there is none. */
  finish(): Promise<void> {
    const r = this.r;
    if (!r) return Promise.resolve();
    return (this.ending ??= (async () => {
      try {
        const note = await this.halt(r),
          sound = new Blob(r.parts, { type: r.mime });
        if (note.secs < 1 || !sound.size) toast('The recording was too short to keep.');
        else {
          await this.put(note, sound, r.mime);
          toast(
            `Your spoken comment is in the paper (${mmss(note.secs)}). Save the paper and send the .texpaper file, so others can listen.`,
            12000,
            ['Save', () => this.o.save()],
          );
        }
        this.r = null;
        await setSetting(DRAFT, undefined).catch(() => {});
        if (note.secs >= 1) this.open();
      } catch (e) {
        toast(`The recording could not be put into the paper: ${(e as Error).message}`, 12000);
      } finally {
        this.r = null;
        r.free();
        this.ending = null;
        this.o.changed();
      }
    })());
  }
  private async discard() {
    const r = this.r;
    if (
      !r ||
      (this.now(r) > 3 &&
        !(await confirmDialog(
          'Throw the recording away',
          `Throw away the ${mmss(this.now(r))} you have recorded?`,
          'Throw away',
        ))) ||
      this.r !== r ||
      this.ending
    )
      return;
    await this.halt(r);
    this.r = null;
    await setSetting(DRAFT, undefined).catch(() => {});
    r.free();
    this.o.changed();
  }
  private async put(note: Omit<Note, 'asset'>, sound: Blob, mime: string) {
    const asset = soundName(note.id, mime);
    this.o.assets.put({ name: asset, mime, data: new Uint8Array(await sound.arrayBuffer()), w: 0, h: 0 });
    const v = this.o.view();
    this.set([...notesOf(v.state.doc), { ...note, asset }]);
  }
  /** Not a step for Ctrl+Z: undoing a word must not take a recording away. */
  private set(l: Note[]) {
    const v = this.o.view();
    v.dispatch(v.state.tr.setDocAttribute('voice', l).setMeta('untracked', true).setMeta('addToHistory', false));
  }
  /** A recording that was cut off by a crash or a closed window is offered when its paper is open again. */
  async recover() {
    const paper = this.o.paper(),
      d = await getSetting<Draft>(DRAFT).catch(() => undefined);
    if (!d || d.paper !== paper || this.r) return;
    const free = await hold();
    if (!free) return;
    free();
    const still = () => this.o.paper() === paper && !this.r;
    if (notesOf(this.o.view().state.doc).some((n) => n.id === d.note.id))
      return void (await setSetting(DRAFT, undefined));
    toast(
      `A recording of ${mmss(d.note.secs)} was cut off when the window closed. Do you want to keep it?`,
      60000,
      [
        'Keep it',
        () => {
          if (still())
            void this.put(d.note, d.sound, d.mime)
              .then(() => setSetting(DRAFT, undefined))
              .then(() => this.open());
        },
      ],
      [
        'Delete it',
        () => {
          if (still()) void setSetting(DRAFT, undefined);
        },
      ],
    );
  }

  // ---------- listening ----------
  private audio = new Audio();
  private on: Note | null = null;
  private k = -1;
  private hold = 0;
  private tick: ReturnType<typeof setInterval> | undefined;
  private speed = Number(localStorage.getItem('voice-speed')) || 1;
  private cards = new Map<string, HTMLElement>();
  private loading = 0;
  private url = '';
  async play(n: Note, from?: number) {
    if (this.r) return void toast('Finish the recording first.');
    const go = ++this.loading,
      url = this.o.assets.url(n.asset);
    if (!url) return void toast('The sound of this comment is not in the file.', 7000);
    const a = this.audio,
      same = this.on?.id === n.id && this.url === url;
    const at = from ?? (same ? a.currentTime : 0);
    this.on = n;
    this.k = -1;
    this.hold = 0;
    try {
      if (!same) {
        this.url = url;
        a.src = url;
        await event(a, 'loadedmetadata');
        if (go !== this.loading) return;
        // A recording carries no length, and cannot be wound forward until the player has looked for its end once.
        if (!Number.isFinite(a.duration)) {
          a.currentTime = 1e7;
          await event(a, 'durationchange', 4000, () => Number.isFinite(a.duration));
          if (go !== this.loading) return;
        }
      }
      a.currentTime = Math.min(at, n.secs);
      a.playbackRate = this.speed;
      await a.play();
    } catch (e) {
      if (go === this.loading) {
        this.stop();
        toast(`This recording cannot be played here: ${(e as Error).message}`, 9000);
      }
      return;
    }
    clearInterval(this.tick);
    this.tick = setInterval(() => this.step(), 100);
    this.step();
  }
  /** Ends listening and takes the marks off the page. */
  stop() {
    this.loading++;
    clearInterval(this.tick);
    this.audio.pause();
    this.on = null;
    this.url = '';
    this.k = -1;
    this.mark(null);
    this.draw();
  }
  private pause() {
    this.loading++;
    this.audio.pause();
    clearInterval(this.tick);
    this.update();
  }
  private mark(show: { id: string; k: number } | null) {
    const v = this.o.view();
    if (v && JSON.stringify(voiceKey.getState(v.state)?.show ?? null) !== JSON.stringify(show))
      v.dispatch(v.state.tr.setMeta(voiceKey, show));
  }
  private step() {
    const n = this.on,
      v = this.o.view();
    if (!n) return;
    if (![...this.cards.values()].some((c) => c.isConnected) || !notesOf(v.state.doc).some((x) => x.id === n.id))
      return this.stop();
    this.update();
    const k = lookAt(n, this.audio.currentTime);
    if (k === this.k || v.composing) return;
    this.k = k;
    if (k < 0) return this.mark(null);
    this.mark({ id: n.id, k });
    const w = whereIs(v.state, n.id, k);
    if (w && performance.now() > this.hold) this.bring(w.from, w.unit.node.isTextblock);
  }
  private bring(pos: number, text: boolean) {
    this.o.show(pos);
    const v = this.o.view(),
      c = this.o.canvas,
      b = c.getBoundingClientRect();
    let r: { top: number; bottom: number; left: number; right: number };
    try {
      r = text ? v.coordsAtPos(pos) : (v.nodeDOM(pos) as HTMLElement).getBoundingClientRect();
    } catch {
      return;
    }
    const up = r.top < b.top + 40,
      down = r.bottom > b.bottom - 90 && r.top > b.top + b.height * 0.35,
      side = r.left < b.left + 10 || r.right > b.right - 10;
    if (up || down || side)
      c.scrollBy({
        top: up || down ? r.top - b.top - b.height * 0.35 : 0,
        left: side ? (r.left + r.right) / 2 - b.left - b.width / 2 : 0,
        behavior: 'smooth',
      });
  }
  open() {
    this.o.panel(() => this.list());
  }
  private draw() {
    const c = [...this.cards.values()][0];
    if (c?.isConnected) this.open();
  }
  private list(): Node[] {
    const notes = notesOf(this.o.view().state.doc);
    this.cards.clear();
    return [
      h(
        'p',
        { class: 'hint' },
        notes.length
          ? 'Press play: the page follows the speaker and marks what was pointed at. Click a line to hear that part.'
          : 'Nobody has spoken a comment yet. Record one while you read: click or select what you are talking about, and it is remembered with the sound.',
      ),
      h(
        'p',
        { class: 'hint' },
        'The sound stays in this paper and its .texpaper file. Word, PDF and LaTeX exports do not contain it.',
      ),
      btn(I.Mic, 'Record comments', () => void this.start(), 'Record comments', 'plain vrec'),
      ...[...notes].reverse().map((n) => this.card(n)),
    ];
  }
  private card(n: Note): HTMLElement {
    const s = this.o.view().state,
      on = this.on?.id === n.id,
      playing = on && !this.audio.paused,
      d = new Date(n.at);
    const range = h('input', {
      type: 'range',
      min: '0',
      max: String(n.secs),
      step: '0.1',
      value: '0',
      'aria-label': 'Position in the recording',
      oninput: () => {
        if (this.on?.id === n.id) {
          this.audio.currentTime = Number(range.value);
          this.k = -1;
          this.hold = 0;
          this.step();
        } else void this.play(n, Number(range.value));
      },
    });
    const rate = h(
      'select',
      {
        'aria-label': 'Speed',
        title: 'Speed',
        onchange: () => {
          this.speed = Number(rate.value);
          localStorage.setItem('voice-speed', rate.value);
          this.audio.playbackRate = this.speed;
        },
      },
      ...SPEEDS.map((x) => h('option', { value: String(x), selected: x === this.speed }, `${x}×`)),
    );
    const rows = stops(n).map((k) => {
      const w = whereIs(s, n.id, k),
        t = n.track[k];
      const text = w
        ? w.sure && w.to > w.from && t[3] > t[2]
          ? `“${short(s.doc.textBetween(w.from, w.to, ' ', ' '), 70)}”`
          : w.unit.node.type.name === 'figure'
            ? `Figure: ${short(w.unit.node.lastChild?.textContent ?? '', 60)}`
            : w.unit.node.isTextblock
              ? short(around(w.unit.text, w.from - w.unit.at), 70)
              : w.unit.node.type.name === 'equation'
                ? 'Equation'
                : 'LaTeX code'
        : `${short(n.places[t[1]].x, 50)} (no longer in the paper)`;
      return h(
        'button',
        { type: 'button', class: 'hitrow vstop', 'data-k': String(k), onclick: () => void this.play(n, t[0]) },
        h('b', {}, mmss(t[0]), w && h('small', {}, ` ${short(this.o.where(w.unit.at), 40)}`)),
        h('span', {}, text),
      );
    });
    const card = h(
      'div',
      { class: `vcard${on ? ' on' : ''}` },
      h(
        'div',
        { class: 'vh' },
        h('b', {}, n.by || 'Author'),
        h(
          'small',
          {},
          Number.isNaN(+d)
            ? ''
            : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        ),
        h('span', { class: 'grow' }),
        btn(I.Trash2, 'Delete this recording', () => void this.remove(n)),
      ),
      h(
        'div',
        { class: 'vp' },
        btn(
          playing ? I.Pause : I.Play,
          playing ? 'Pause' : 'Play',
          () => {
            if (this.on?.id === n.id && !this.audio.paused) this.pause();
            else void this.play(n);
          },
          '',
          'sm go',
        ),
        range,
        h('span', { class: 'vt' }, mmss(n.secs)),
        rate,
      ),
      ...rows,
    );
    this.cards.set(n.id, card);
    if (on) this.update();
    return card;
  }
  private update() {
    const n = this.on,
      c = n && this.cards.get(n.id);
    if (!n || !c) return;
    const t = Math.min(this.audio.currentTime, n.secs),
      r = c.querySelector('input')!;
    if (document.activeElement !== r || !r.matches(':active')) r.value = String(t);
    c.querySelector('.vt')!.textContent = `${mmss(t)} / ${mmss(n.secs)}`;
    let now: Element | null = null;
    for (const x of c.querySelectorAll<HTMLElement>('.vstop')) if (n.track[Number(x.dataset.k)][0] <= t + 0.05) now = x;
    for (const x of c.querySelectorAll('.vstop')) x.classList.toggle('now', x === now);
  }
  private async remove(n: Note) {
    if (
      !(await confirmDialog(
        'Delete the recording',
        `Delete this recording by ${n.by || 'Author'} (${mmss(n.secs)}) from the paper? This cannot be undone.`,
        'Delete',
      ))
    )
      return;
    if (this.on?.id === n.id) this.stop();
    this.set(notesOf(this.o.view().state.doc).filter((x) => x.id !== n.id));
    this.open();
    this.o.changed();
  }
}
const short = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n).trim()}…` : t || '(empty)';
};
/** The sentence from a little before the spot. */
const around = (t: string, i: number) => {
  if (i < 30) return t;
  const a = t.lastIndexOf(' ', i - 15);
  return `…${t.slice(a + 1)}`;
};
const event = (a: HTMLAudioElement, name: string, ms = 15000, ok: () => boolean = () => true) =>
  new Promise<void>((yes, no) => {
    const end = (e?: Error) => {
        clearTimeout(t);
        a.removeEventListener(name, f);
        a.removeEventListener('error', bad);
        if (e) no(e);
        else yes();
      },
      f = () => {
        if (ok()) end();
      },
      bad = () => end(new Error('the sound is damaged, or of a kind this browser does not know')),
      t = setTimeout(() => (name === 'loadedmetadata' ? end(new Error('it did not load')) : end()), ms);
    a.addEventListener(name, f);
    a.addEventListener('error', bad);
  });
/** Only one window records at a time. Gives back the way to let go, or null when another window has it. */
const hold = (): Promise<(() => void) | null> =>
  navigator.locks
    ? new Promise((ok) => {
        void navigator.locks.request(LOCK, { ifAvailable: true }, (l) => {
          if (!l) return void ok(null);
          return new Promise<void>((free) => ok(free));
        });
      })
    : Promise.resolve(() => {});
