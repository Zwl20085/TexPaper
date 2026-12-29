/** The editor's side of the preview window, which can stand on a second screen. The other side is preview.ts. */
export interface Shown {
  /** Another paper starts at its first page. */ paper: string;
  name: string;
  status: string;
  bad: boolean;
  /** Somebody is speaking: the editor wants to know where the mouse is. */ rec: boolean;
}
export type ToPreview = { t: 'state'; state: Shown } | { t: 'pdf'; pdf: Uint8Array } | { t: 'bye' };
export type FromPreview =
  | { t: 'hello' }
  | { t: 'find'; text: string }
  | { t: 'at'; text: string; click: boolean }
  | { t: 'problem' }
  | { t: 'save' }
  | { t: 'gone' };

interface Editor {
  state(): Shown;
  pdf(): Uint8Array | null;
  find(text: string): void;
  at(text: string, click: boolean): void;
  problem(): void;
  save(): void;
  changed(): void;
}
export class Second {
  private w: Window | null = null;
  private last = '';
  private timer: ReturnType<typeof setInterval> | undefined;
  constructor(private e: Editor) {
    addEventListener('message', (m: MessageEvent<FromPreview>) => {
      if (m.origin !== location.origin || !m.source || !m.data?.t) return;
      const from = m.source as Window;
      // It also says hello after this page was reloaded, and is taken back then.
      if (m.data.t === 'hello') {
        if (this.w && this.w !== from && !this.w.closed) return;
        const was = this.open;
        this.w = from;
        this.watch();
        this.last = '';
        this.state();
        this.pdf();
        if (!was) e.changed();
        return;
      }
      if (from !== this.w) return;
      if (m.data.t === 'find') e.find(m.data.text);
      else if (m.data.t === 'at') e.at(m.data.text, m.data.click);
      else if (m.data.t === 'problem') e.problem();
      else if (m.data.t === 'save') e.save();
      else if (m.data.t === 'gone') this.lost();
    });
    addEventListener('pagehide', () => this.post({ t: 'bye' }));
  }
  get open() {
    return !!this.w;
  }
  /** False when the browser did not allow the window. */
  start(): boolean {
    const w = window.open(
      new URL('preview.html', document.baseURI),
      '_blank',
      `popup,width=${Math.min(1100, screen.availWidth)},height=${screen.availHeight}`,
    );
    if (!w) return false;
    this.w = w;
    this.watch();
    this.e.changed();
    return true;
  }
  close() {
    const w = this.w;
    this.lost();
    w?.close();
  }
  state() {
    if (!this.w) return;
    const s = this.e.state(),
      k = JSON.stringify(s);
    if (k !== this.last) {
      this.last = k;
      this.post({ t: 'state', state: s });
    }
  }
  pdf() {
    const pdf = this.w && this.e.pdf();
    if (pdf) this.post({ t: 'pdf', pdf });
  }
  private post(m: ToPreview) {
    this.w?.postMessage(m, location.origin);
  }
  /** A window that ends without a word, for example after a crash, is noticed here. */
  private watch() {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.w?.closed) this.lost();
    }, 1000);
  }
  private lost() {
    clearInterval(this.timer);
    if (!this.w) return;
    this.w = null;
    this.e.changed();
  }
}
