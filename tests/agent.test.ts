// @vitest-environment node
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { lockOf } from '../desktop/lock.js';
import '../src/agent/env';
import { blocksOf } from '../src/agent/blocks';
import { openPaper } from '../src/agent/file';
import { checkArgs } from '../src/agent/mcp';
import { OPS } from '../src/agent/ops';

vi.setConfig({ testTimeout: 30000 }); // LaTeX takes its time on a busy computer.
const dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-agent-')),
  P = (n: string) => path.join(dir, n);
let no = 0;
const op = async (name: string, a: Record<string, unknown>, who = 'Bot') => {
  const o = OPS.find((x) => x.name === name)!;
  checkArgs(o, a);
  return o.run(a, who);
};
const words = async (f: string) =>
  blocksOf((await openPaper(f)).doc)
    .map((b) => b.latex)
    .join('\n');
const BODY = String.raw`Losses fall by ten percent, see Fig.~\ref{fig:a}. \textbf{Bold words} stay bold \cite{one}.

\begin{equation}
y = x^2
\label{eq:y}
\end{equation}

where $x$ is the input, as \eqref{eq:y} says.

\begin{itemize}
\item first point
\item second point
\end{itemize}

\begin{table}[t]
\caption{Values}
\label{tab:v}
\begin{tabular}{lc}
\toprule
Name & Value \\
\midrule
a & 1.5 \\
b & 2.5 \\
\bottomrule
\end{tabular}
\end{table}`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DA8J+BgYGB4f9/BgAd9wP9sG1C3QAAAABJRU5ErkJggg==',
  'base64',
);
async function paper() {
  const f = P(`${++no}.texpaper`),
    pic = P('a.png');
  writeFileSync(pic, PNG);
  await op('new', { file: f, journal: 'tpel', title: 'A Title' });
  await op('add_references', {
    file: f,
    bibtex:
      '@article{one, author={Li, Wei}, title={On things}, journal={IEEE Transactions on Power Electronics}, year={2020}}',
  });
  await op('add_figure', { file: f, picture: [pic], caption: 'A dot', label: 'fig:a', section: 'I', track: false });
  await op('insert', { file: f, latex: BODY, section: 'Introduction', track: false });
  return f;
}
const handle = async (f: string, re: RegExp) =>
  blocksOf((await openPaper(f)).doc).find((b) => re.test(b.latex))!.handle;

describe('commands for AI agents', () => {
  it('outline, read and search show the paper with its numbers', async () => {
    const f = await paper(),
      o = await op('outline', { file: f });
    expect(o).toContain('Title: A Title');
    expect(o).toMatch(/\[\w{6}\] I\. Introduction/);
    expect(o).toContain('1 figure, 1 table, 1 equation, 1 reference');
    const t = await op('read', { file: f, section: 'I', format: 'text' });
    expect(t).toContain('see Fig. 1. Bold words stay bold [1].');
    expect(t).toContain('a | 1.5');
    expect(t).not.toContain('Conclusion');
    expect(await op('search', { file: f, query: 'INPUT' })).toMatch(/1 block found/);
    const cut = await op('read', { file: f, max: 200 }),
      from = /from=(\S+),/.exec(cut)![1];
    expect((await op('read', { file: f, from })).startsWith(`[${from}]`)).toBe(true);
    await expect(op('read', { file: f, section: 'Nowhere' })).rejects.toThrow(/No section/);
  });
  it('a block given back as it was read changes nothing', async () => {
    const f = await paper();
    for (const b of blocksOf((await openPaper(f)).doc))
      if (b.latex)
        expect(await op('edit', { file: f, block: b.handle, latex: b.latex }), b.latex).toMatch(/^Nothing changed/);
  });
  it('records the words that differ under the name of the agent, and the author can take it all back', async () => {
    const f = await paper(),
      before = await words(f);
    await op('replace', { file: f, find: 'ten percent', with: '10\\%' }, 'Claude');
    expect(await op('changes', { file: f })).toMatch(
      /2 tracked changes\n1\. Claude deleted “ten percent” in .*\n2\. Claude inserted “10%”/,
    );
    await op('edit', {
      file: f,
      block: await handle(f, /tabular/),
      latex: (await op('read', { file: f, block: [await handle(f, /tabular/)] }))
        .split('\n')
        .slice(1)
        .join('\n')
        .replace('2.5', '3.5'),
    });
    await op('edit', {
      file: f,
      block: await handle(f, /y = x/),
      latex: '\\begin{equation}\ny = x^3\n\\label{eq:y}\n\\end{equation}',
    });
    await op('insert', { file: f, latex: 'New words.\n\n\\subsection{More}\n\nAnd more.', section: 'I' });
    await op('delete', { file: f, block: [await handle(f, /second point/)] });
    await op('edit', { file: f, block: 'title', latex: 'A Better Title' });
    const after = await words(f);
    for (const x of ['10\\%', '3.5', 'x^3', '\\subsection{More}', 'A Better Title']) expect(after).toContain(x);
    for (const x of ['2.5', 'x^2', 'second point', '\\tcins', '\\tcdel']) expect(after).not.toContain(x);
    const g = P('accept.texpaper');
    copyFileSync(f, g);
    await op('resolve_changes', { file: g, action: 'accept' });
    expect(await words(g)).toBe(after);
    expect(await op('changes', { file: g })).toBe('No tracked changes.');
    await op('resolve_changes', { file: f, action: 'reject' });
    expect(await words(f)).toBe(before);
  });
  it('handles stay while other blocks change, and an old one is refused', async () => {
    const f = await paper(),
      h = await handle(f, /input, as/),
      old = await handle(f, /ten percent/);
    await op('insert', { file: f, before: old, latex: 'In front.' });
    await op('replace', { file: f, block: old, find: 'fall', with: 'drop' });
    await op('replace', { file: f, block: h, find: 'input', with: 'current' });
    await expect(op('edit', { file: f, block: old, latex: 'x' })).rejects.toThrow(/Handles change/);
  });
  it('refuses what would damage the paper', async () => {
    const f = await paper(),
      at = readFileSync(f),
      h = await handle(f, /ten percent/),
      eq = await handle(f, /y = x/);
    const no = (n: string, a: object, re: RegExp) => expect(op(n, { file: f, ...a })).rejects.toThrow(re);
    await no('edit', { block: h, latex: 'by 10% more' }, /bare %/);
    await no('edit', { block: h, latex: 'open {brace' }, /braces/);
    await no(
      'edit',
      { block: eq, latex: '\\begin{equation}\ny\n\\label{eq:other}\n\\end{equation}' },
      /Keep \\label\{eq:y\}/,
    );
    await no('replace', { find: 'point', with: 'x' }, /2 times/);
    await no('delete', { block: ['ref:one'] }, /cited 1 time/);
    await no('insert', { latex: '\\begin{equation}a\\label{eq:y}\\end{equation}' }, /used already/);
    await no('export', { to: f }, /another name/);
    await no('new', {}, /exists already/);
    await no('read', { colour: 'x' }, /has no “colour”/);
    expect(readFileSync(f).equals(at)).toBe(true);
    expect(await op('insert', { file: f, latex: 'See \\cite{nobody} and \\foo{x}.' })).toMatch(
      /Kept as LaTeX code[\s\S]*No reference has the key nobody/,
    );
  });
  it('checks and typesets without a page, and names the block with the error', async () => {
    const f = await paper();
    await op('export', { file: f, to: P('a.pdf') });
    await op('export', { file: f, to: P('b.pdf') });
    expect(readFileSync(P('a.pdf')).subarray(0, 5).toString()).toBe('%PDF-');
    expect(readFileSync(P('a.pdf')).equals(readFileSync(P('b.pdf')))).toBe(true);
    expect(await op('check', { file: f })).toContain('builds without problems, 1 page');
    await op('insert', { file: f, latex: 'Bad \\foo{x}.' });
    expect(await op('check', { file: f })).toContain(
      `LaTeX error in [${await handle(f, /foo\{x/)}] text: Unknown command \\foo`,
    );
    await expect(op('export', { file: f, to: P('c.pdf') })).rejects.toThrow(/No PDF was written/);
  });
  it('reads and writes books, and imports LaTeX', async () => {
    const b = P('book.texpaper');
    await op('new', { file: b, journal: 'book', title: 'A Book' });
    await op('insert', { file: b, latex: '\\chapter{Machines}\n\nText.\n\n\\section{Rotors}\n\nMore text.' });
    expect(await op('outline', { file: b })).toMatch(/Machines[\s\S]*\n {2}\[\w+\] \S+ Rotors/);
    expect(await op('check', { file: b })).toContain('builds without problems');
    await op('import', { file: 'tests/stress.tex', to: P('s.texpaper') });
    // Labels that the author did not write are made from the time, and may be short.
    const own = readFileSync('tests/stress.tex', 'utf8'),
      flat = async (x: string) =>
        (await words(x)).replace(/\\label\{\w+:[0-9a-z]+\}/g, (l) => (own.includes(l) ? l : ''));
    expect(await flat(P('s.texpaper'))).toBe(await flat('tests/stress.tex'));
  });
  it('speaks both forms of the Model Context Protocol', () => {
    spawnSync('npx', ['vite', 'build', '-c', 'vite.cli.ts'], { shell: process.platform === 'win32' });
    const M = 'io.modelcontextprotocol/',
      meta = {
        [`${M}protocolVersion`]: '2026-07-28',
        [`${M}clientCapabilities`]: {},
        [`${M}clientInfo`]: { name: 'x', version: '1' },
      };
    const ask = [
      {
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
      },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'server/discover', params: { _meta: meta } },
      { id: 4, method: 'tools/call', params: { name: 'read', arguments: { file: 'none.texpaper' }, _meta: meta } },
      { id: 5, method: 'nope' },
      { id: 6, method: 'tools/list', params: { _meta: { ...meta, [`${M}protocolVersion`]: '1999-01-01' } } },
    ];
    const r = spawnSync('node', ['dist-cli/texpaper.mjs', 'mcp'], {
      input: ask.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n'),
      encoding: 'utf8',
    })
      .stdout.trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(r.map((m) => m.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r[0].result.protocolVersion).toBe('2025-06-18');
    expect(r[1].result.tools).toHaveLength(OPS.length);
    expect(r[1].result.resultType).toBeUndefined();
    expect(r[2].result).toMatchObject({ supportedVersions: ['2026-07-28'], resultType: 'complete' });
    expect(r[3].result.isError).toBe(true);
    expect(r[4].error.code).toBe(-32601);
    expect(r[5].error.code).toBe(-32022);
  });
  it('changes that come at the same moment are all kept, also after a command was stopped', async () => {
    const f = await paper(),
      k = [1, 2, 3, 4, 5, 6];
    await op('insert', { file: f, latex: k.map((i) => `Number a${i}.`).join(' '), track: false });
    const { existsSync } = await import('node:fs'),
      dead = spawnSync(process.execPath, ['-e', '']).pid;
    const lock = await lockOf(f);
    writeFileSync(lock, `${dead} x`);
    await Promise.all(k.map((i) => op('replace', { file: f, find: `Number a${i}`, with: `Number b${i}` })));
    expect(await words(f)).toContain('Number b1. Number b2. Number b3. Number b4. Number b5. Number b6.');
    expect(existsSync(lock)).toBe(false);
  });
  it('rejecting the changes of one author keeps those of another below them', async () => {
    const f = await paper();
    await op('insert', { file: f, latex: 'The ripple is small.', track: false });
    await op('replace', { file: f, find: 'is small', with: 'is very small', author: 'A' });
    await op('replace', { file: f, find: 'very small', with: 'tiny', author: 'B' });
    expect(await words(f)).toContain('ripple is tiny.');
    await op('resolve_changes', { file: f, action: 'reject', author: 'B' });
    expect(await words(f)).toContain('ripple is very small.');
    expect(await op('changes', { file: f })).toMatch(/^1 tracked change\n1\. A inserted “very”/);
  });
  it('finds the first words of the paper, and refuses half math, half entries and wrong numbers', async () => {
    const f = await paper(),
      no = (n: string, a: object, re: RegExp) => expect(op(n, { file: f, ...a })).rejects.toThrow(re);
    await op('replace', { file: f, find: 'Losses fall', with: 'Gains rise' });
    expect(await words(f)).toContain('Gains rise by');
    await no('replace', { find: '$x$', with: '$x' }, /no partner/);
    await no('edit', { block: 'title', latex: 'A $5 part' }, /no partner/);
    await no('insert', { latex: 'With \\(x here.' }, /do not match/);
    await op('insert', { file: f, latex: 'It costs \\$5.\n\nAnd $a \\$ b$.' });
    await no(
      'add_references',
      { bibtex: '@article{ok1, title={Whole}}\n@article{cut, author={Li, W.}, title={Broke' },
      /entry cut is cut off/,
    );
    expect(await op('add_references', { file: f, bibtex: '@misc{t1, title="A (b) {C}", year=2020}' })).toMatch(
      /t1 has no author\./,
    );
    expect(await op('insert', { file: f, latex: 'Some text \\label{eq:lost}.' })).toMatch(
      /Left out: \\label\{eq:lost\}/,
    );
    expect(await op('insert', { file: f, latex: '\\subsection{Kept}\n\\label{sec:kept}' })).not.toContain('Left out');
    await no('read', { max: Number('abc') }, /number above 0/);
    await no('export', { to: P('none/x.tex') }, /there is no folder/);
    const bad = P('bad.texpaper');
    writeFileSync(bad, 'not a zip');
    await expect(op('read', { file: bad })).rejects.toThrow(/damaged, or it is not a paper\.$/);
    const { chmodSync } = await import('node:fs');
    chmodSync(f, 0o444);
    await no('edit', { block: 'title', latex: 'New' }, /read-only/);
    chmodSync(f, 0o644);
  });
});
