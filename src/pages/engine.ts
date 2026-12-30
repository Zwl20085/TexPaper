import type { Assets } from '../files/assets';

export interface BuildResult {
  pdf: Uint8Array | null;
  log: string;
  ms: number;
  passes: number;
  missing: string[];
  tex: string;
  /** Made with a remembered preamble, for the preview while somebody types. */ quick: boolean;
}

/** Talks to the TeX worker, one build at a time. Of the builds that follow the typing only the newest waits. One that the author
 *  asked for (`keep`) always runs, and before those. */
export class Engine {
  private w: Worker;
  private ready: Promise<void>;
  private busy = false;
  private asked: ((go: boolean) => void)[] = [];
  private newest: ((go: boolean) => void) | null = null;
  private ids = new WeakMap<Uint8Array, number>();
  private n = 1;
  private sent = new Map<string, number>();
  constructor() {
    this.w = new Worker(new URL('tex/worker.js', document.baseURI));
    this.ready = this.call({ cmd: 'init' }).then((r) => {
      if (r.error) throw new Error(r.error as string);
    });
  }
  private call(m: object): Promise<Record<string, unknown>> {
    return new Promise((ok, no) => {
      this.w.onmessage = (e) => ok(e.data);
      this.w.onerror = (e) => no(new Error(e.message || 'LaTeX engine failed to load'));
      this.w.postMessage(m);
    });
  }
  async compile(
    tex: string,
    assets: Assets,
    used: Set<string>,
    quick = false,
    keep = false,
  ): Promise<BuildResult | null> {
    if (this.busy) {
      const go = await new Promise<boolean>((ok) => {
        if (keep) return void this.asked.push(ok);
        this.newest?.(false);
        this.newest = ok;
      });
      if (!go) return null;
    }
    this.busy = true;
    try {
      await this.ready;
      // The worker keeps pictures between builds; only new ones are copied over.
      const now = new Map<string, number>();
      const files = [...used].flatMap((name) => {
        const a = assets.get(name);
        if (!a) return [];
        let id = this.ids.get(a.data);
        if (!id) this.ids.set(a.data, (id = this.n++));
        now.set(name, id);
        return [{ name: `figures/${name}`, id, data: this.sent.get(name) === id ? undefined : a.data }];
      });
      const r = await this.call({ cmd: 'compile', tex, files, quick });
      this.sent = r.error ? new Map() : now;
      return {
        pdf: r.pdf ? new Uint8Array(r.pdf as ArrayBuffer) : null,
        log: (r.log as string) || (r.error as string) || '',
        ms: (r.ms as number) ?? 0,
        passes: (r.passes as number) ?? 0,
        missing: (r.missing as string[]) ?? [],
        tex,
        quick: !!r.quick,
      };
    } finally {
      // It stays busy for the next one, so that nobody gets in between.
      let next = this.asked.shift();
      if (!next && this.newest) {
        next = this.newest;
        this.newest = null;
      }
      if (next) next(true);
      else this.busy = false;
    }
  }
  get idle() {
    return !this.busy;
  }
}

/** Content that sticks out of its column by more than a hair. */
export function texOverfull(log: string): { pt: number; line: number } | null {
  let worst: { pt: number; line: number } | null = null;
  for (const m of log
    .replace(/\n(?=\S)/g, (_, i: number) => (log.lastIndexOf('\n', i - 1) === i - 80 ? '' : '\n'))
    .matchAll(/Overfull \\hbox \(([\d.]+)pt too wide\) [^\n]*?at lines? (\d+)/g)) {
    const pt = Number(m[1]);
    if (pt > 8 && pt > (worst?.pt ?? 0)) worst = { pt, line: Number(m[2]) };
  }
  return worst;
}

/** How many pages LaTeX wrote. */
export const texPages = (log: string) =>
  Number(/Output written on [^(]*\((\d+) pages?/.exec(log.replace(/\n(?=\S)/g, ''))?.[1] ?? 0);

/** Labels and keys that LaTeX could not find. */
export function texLost(log: string): string[] {
  return [
    ...new Set(
      [
        ...log
          .replace(/\n(?=\S)/g, '')
          .matchAll(/LaTeX Warning: (?:Reference|Citation) [`']([^']+)' (?:on page \d+ )?undefined/g),
      ].map((m) => m[1]),
    ),
  ];
}
/** A float that is taller than a page is cut off by LaTeX without an error. */
export function texTall(log: string): { pt: number; line: number } | null {
  const m = /Float too large for page by ([\d.]+)pt on input line (\d+)/.exec(log.replace(/\n(?=\S)/g, ''));
  return m && Number(m[1]) > 1 ? { pt: Number(m[1]), line: Number(m[2]) } : null;
}

/** First real error in a TeX log, with its line number. */
export function texError(log: string): { message: string; line: number } | null {
  const m = /^!(?: |(?=pdfTeX error))(?:LaTeX Error: |Package (\w+) Error: |pdfTeX error:? *)?(.+)$/m.exec(log);
  if (!m) return null;
  const rest = log.slice(m.index);
  const l = /^l\.(\d+) ?(.*)$/m.exec(rest);
  let message = m[2];
  if (/Undefined control sequence/.test(message) && l) {
    const c = /(\\[a-zA-Z]+)\s*$/.exec(l[2]);
    if (c) message = `Unknown command ${c[1]}`;
  }
  return { message, line: l ? Number(l[1]) : 0 };
}
