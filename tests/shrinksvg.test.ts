import { describe, expect, it } from 'vitest';
import { shrinkSvg } from '../src/files/shrinksvg';

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="800" height="500" viewBox="0 0 800 500">${body}</svg>`;
/** The points of the first path in drawing units. */
function points(s: string): [number, number][] {
  const k = Number(/scale\(([\d.]+)\)/.exec(s)![1]),
    d = / d="([^"]*)"/.exec(s)![1],
    t = d.match(/[a-z]|-?\d*\.?\d+/g)!;
  let x = 0,
    y = 0,
    m = '';
  const r: [number, number][] = [];
  for (let i = 0; i < t.length;) {
    if (/[a-z]/.test(t[i])) m = t[i++];
    if (m === 'z') continue;
    if (m === 'h') x += Number(t[i++]);
    else if (m === 'v') y += Number(t[i++]);
    else {
      x += Number(t[i++]);
      y += Number(t[i++]);
    }
    r.push([x * k, y * k]);
  }
  return r;
}

describe('shrinking large SVG drawings', () => {
  it('keeps a single spike among 300,000 points, and the band of the ripple', () => {
    const p = Array.from({ length: 300000 }, (_, i) => [
      (i / 300000) * 800,
      i === 123457 ? 20 : 250 + (i % 2 ? 4 : -4),
    ]);
    const r = shrinkSvg(
      svg(
        `<path fill="none" stroke="#00f" stroke-width=".5" d="M${p.map((q) => `${q[0].toFixed(4)} ${q[1]}`).join('L')}"/>`,
      ),
    );
    expect(r.report.after).toBeLessThan(r.report.before / 7);
    const out = points(r.svg),
      ys = out.map((q) => q[1]);
    expect(Math.min(...ys)).toBeCloseTo(20, 1);
    expect(Math.max(...ys)).toBeCloseTo(254, 1);
    const s = out.find((q) => q[1] < 21)!;
    expect(Math.abs(s[0] - p[123457][0])).toBeLessThan(0.1);
    for (let x = 1; x < 800; x += 7) {
      const near = out.filter((q) => Math.abs(q[0] - x) < 0.3).map((q) => q[1]);
      expect(Math.max(...near) - Math.min(...near)).toBeGreaterThan(7.9);
    }
  });
  it('never joins see-through markers that overlap', () => {
    const r = shrinkSvg(
      svg(
        '<circle cx="100" cy="100" r="9" fill="red" fill-opacity=".4"/><circle cx="105" cy="100" r="9" fill="red" fill-opacity=".4"/><circle cx="300" cy="100" r="9" fill="red" fill-opacity=".4"/>',
      ),
    );
    expect(r.svg.match(/<path/g)).toHaveLength(2);
  });
  it('keeps the order of shapes that touch', () => {
    const r = shrinkSvg(
      svg(
        '<rect width="50" height="50" fill="red"/><rect x="20" width="50" height="50" fill="blue"/><rect x="40" width="50" height="50" fill="red"/>',
      ),
    );
    expect([...r.svg.matchAll(/fill="(#\w+)"/g)].map((m) => m[1])).toEqual(
      ['#ff0000', '#0000ff', '#ff0000'].map((c) => c.replace(/#(.)\1(.)\2(.)\3/, '#$1$2$3')),
    );
  });
  it('drops what is fully covered, and nothing that shows', () => {
    const dots = Array.from({ length: 3000 }, () => '<circle cx="100" cy="100" r="3" fill="#0a0"/>').join('');
    const r = shrinkSvg(
      svg(
        `${dots}<rect x="50" y="50" width="100" height="100" fill="#fff"/><circle cx="300" cy="100" r="3" fill="#0a0"/>`,
      ),
    );
    expect(r.report.hidden).toBe(3000);
  });
  it('joins the cells of a mesh and draws each edge once', () => {
    let s = '';
    for (let i = 0; i < 40; i++)
      for (let j = 0; j < 40; j++)
        s += `<path d="M${i * 10} ${j * 10}h10v10h-10z" fill="${i < 20 ? '#f00' : '#00f'}" stroke="#444" stroke-width=".5"/>`;
    const r = shrinkSvg(svg(s));
    expect(r.report.meshCells).toBe(1600);
    expect(r.svg.match(/<path/g)).toHaveLength(3);
    expect(r.svg).toContain('fill="#f00"');
  });
  it('keeps text, gradients and style sheets', () => {
    const r = shrinkSvg(
      svg(
        '<style>.a{fill:url(#g)} text{font-weight:bold}</style><defs><linearGradient id="g"><stop stop-color="red"/></linearGradient><linearGradient id="unused"/></defs><rect class="a" width="9" height="9"/><text x="10" y="20">V<tspan dy="2">dc</tspan> &amp; I</text>',
      ),
    );
    expect(r.svg).toContain('id="g"');
    expect(r.svg).not.toContain('unused');
    expect(r.svg).toContain('V<tspan dy="2">dc</tspan> &amp; I');
    expect(r.svg).toContain('font-weight="700"');
  });
  it('says so when it cannot read a drawing', () => {
    expect(() => shrinkSvg('<svg viewBox="0 0 9 9"><path d="M0 0L')).toThrow();
    expect(() => shrinkSvg(svg('<path d="M0 0Lx"/>'))).toThrow(/path/);
  });
});
