// @vitest-environment node
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { Attic, cuts, shaOf } from '../src/files/attic';
import { gather, historyName, proof, sort, stem, type Item } from '../src/files/tidy';

const noise = (n: number, seed: number) => {
  const d = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    d[i] = x >> 16;
  }
  return d;
};
const paper = async (text: string, pics: Record<string, Uint8Array>) => {
  const z = new JSZip(),
    date = new Date(Date.UTC(1980, 0, 1));
  z.file('main.tex', text, { date });
  for (const [n, d] of Object.entries(pics)) z.file(`figures/${n}`, d, { date, createFolders: false });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};
const say = () => {},
  whole = async (a: Attic) => new Uint8Array(await a.whole().arrayBuffer()),
  big = noise(400000, 1),
  other = noise(400000, 2);

describe('old versions in one file', () => {
  it('gives every file back byte for byte, and keeps a picture once', async () => {
    const f = [
        await paper('one', { 'a.png': big }),
        await paper('two', { 'a.png': big }),
        await paper('three', { 'renamed.png': big, 'b.png': other }),
      ],
      a = Attic.start('P'),
      s: string[] = [];
    for (const [i, d] of f.entries()) s.push(await a.add(`v${i}`, i, d));
    const b = await Attic.open(new Blob([(await whole(a)) as BlobPart]));
    for (const [i, d] of f.entries()) expect(await b.restore(s[i])).toEqual(d);
    expect(b.whole().size).toBeLessThan(810000);
    expect(b.list().map((v) => v.name)).toEqual(['v0', 'v1', 'v2']);
  });
  it('never mixes up two pictures with one name', async () => {
    const x = await paper('t', { 'fig.png': big }),
      y = await paper('t', { 'fig.png': other }),
      a = Attic.start('P'),
      i = await a.add('x', 0, x),
      j = await a.add('y', 0, y);
    expect(await a.restore(i)).toEqual(x);
    expect(await a.restore(j)).toEqual(y);
  });
  it('takes any file, also one that is no zip', async () => {
    const a = Attic.start('P');
    for (const d of [
      new Uint8Array(0),
      noise(100, 3),
      noise(90000, 4),
      (await paper('t', { 'a.png': big })).slice(0, 300000),
    ])
      expect(await a.restore(await a.add('x', 0, d))).toEqual(d);
    expect(cuts(noise(5000, 5))).toEqual([]);
  });
  it('goes on in a file that is there, by adding to its end', async () => {
    const x = await paper('x', { 'a.png': big }),
      y = await paper('y', { 'a.png': big }),
      a = Attic.start('P'),
      i = await a.add('x', 0, x),
      first = await whole(a),
      b = await Attic.open(new Blob([first as BlobPart]));
    expect(b.fresh().size).toBe(0);
    await b.add('x', 0, x);
    expect(b.fresh().size).toBe(0);
    const j = await b.add('y', 1, y),
      all = await whole(b);
    expect(all.slice(0, first.length)).toEqual(first);
    expect(all.length - first.length).toBeLessThan(3000);
    const c = await Attic.open(new Blob([all as BlobPart]));
    expect(await c.restore(i)).toEqual(x);
    expect(await c.restore(j)).toEqual(y);
  });
  it('a damaged place costs only what needs it, and is noticed', async () => {
    const x = await paper('x', { 'a.png': big }),
      y = await paper('y', { 'b.png': other }),
      a = Attic.start('P'),
      i = await a.add('x', 0, x),
      at = a.whole().size,
      j = await a.add('y', 1, y),
      good = await whole(a);
    for (const make of [
      (d: Uint8Array) => {
        d[at - 200000] ^= 1;
        return d;
      },
      (d: Uint8Array) => new Uint8Array([...d.slice(0, 200000), ...d.slice(200100)]),
      (d: Uint8Array) => {
        d.fill(0, 60, 90);
        return d;
      },
    ]) {
      const bad = make(good.slice()),
        b = await Attic.open(new Blob([bad as BlobPart]));
      await expect(b.restore(i)).rejects.toThrow();
      expect(await b.restore(j)).toEqual(y);
      expect(await proof(new Blob([bad as BlobPart]), [i, j], say)).not.toBe('');
      await b.add('x', 0, x);
      const c = new Blob([(await whole(b)) as BlobPart]);
      expect(await proof(c, [i, j], say)).toBe('');
    }
    const cut = await Attic.open(new Blob([good.slice(0, good.length - 50) as BlobPart]));
    expect(await cut.restore(i)).toEqual(x);
    expect(cut.has(j)).toBe(false);
    await cut.add('y', 1, y);
    expect(await proof(new Blob([(await whole(cut)) as BlobPart]), [i, j], say)).toBe('');
    await expect(Attic.open(new Blob(['something else']))).rejects.toThrow();
  });
  it('keeps small versions with their pictures, and does not store a picture again that is in the version', async () => {
    const a = Attic.start('P'),
      i = await a.add('x', 0, await paper('x', { 'a.png': big })),
      n = a.whole().size;
    await a.under(i, {
      text: 'abc',
      count: 1,
      assets: [
        { name: 'a.png', mime: 'image/png', w: 1, h: 1, data: big },
        { name: 'gone.png', mime: 'image/png', w: 2, h: 2, data: noise(5000, 7), preview: noise(50, 8) },
      ],
    });
    expect(a.whole().size - n).toBeLessThan(7000);
    const s = await (await Attic.open(a.whole())).small(i);
    expect(s!.text).toBe('abc');
    expect(s!.assets.map((p) => [p.name, p.data.length, p.preview?.length])).toEqual([
      ['a.png', 400000, undefined],
      ['gone.png', 5000, 50],
    ]);
    expect(await shaOf(s!.assets[0].data)).toBe(await shaOf(big));
  });
  it('knows which files belong together, and leaves the newest and the open one', () => {
    const f = (name: string, time = 0) => ({ name, time, size: 1 }),
      l = [
        f('261229-PMSM loss-v2-ZWT.texpaper'),
        f('261220-PMSM loss-v0-ZWT.texpaper'),
        f('261221-pmsm loss-v1-LI.texpaper'),
        f('261221-PMSM loss-v1-ZWT.texpaper', 1),
        f('261229-PMSM loss-v2-LI.texpaper'),
        f('261229-Other-v0-ZWT.texpaper'),
        f('PMSM loss-old versions.texhistory'),
        f('notes.docx'),
      ];
    expect(sort(l, 'PMSM loss').old.map((x) => x.name.slice(7, -9))).toEqual([
      'PMSM loss-v0-ZWT',
      'pmsm loss-v1-LI',
      'PMSM loss-v1-ZWT',
    ]);
    expect(sort(l, 'PMSM loss').stay.length).toBe(2);
    expect(sort(l, 'PMSM loss', '261220-PMSM loss-v0-ZWT.texpaper').old.length).toBe(2);
    expect(sort(l, 'PMSM loss', '', 5).old.length).toBe(5);
    expect(stem('a (1).texpaper')).toBe('a');
    expect(historyName('PMSM loss')).toBe('PMSM loss-old versions.texhistory');
  });
  it('gathers and proves', async () => {
    const d = await paper('x', { 'a.png': big }),
      it: Item = { name: '261229-P-v0-Z.texpaper', size: d.length, time: 5, read: async () => d },
      a = Attic.start('P'),
      m = await gather(a, [it], [], true, say);
    expect(await proof(a.whole(), [...m.values()], say)).toBe('');
    expect(await proof(a.whole(), ['nope'], say)).toMatch(/missing/);
  });
});
