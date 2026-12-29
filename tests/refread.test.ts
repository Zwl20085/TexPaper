import { expect, test } from 'vitest';
import { parseRef } from '../src/model/fields';
import { newOnes, readRefs } from '../src/import/refread';

const read = (s: string) => readRefs(s).map((x) => x.node.textContent),
  one = (s: string) => {
    const l = read(s);
    expect(l.length).toBe(1);
    return l[0];
  };
const WANT =
  'A. Bee and C. D. Dee, “A study of drives,” IEEE Trans. Power Electron., vol. 35, no. 4, pp. 100–110, 2020.';
test('one reference in every style that Google Scholar and CNKI give', () => {
  expect(
    one('Bee, A., & Dee, C. D. (2020). A study of drives. IEEE Transactions on Power Electronics, 35(4), 100-110.'),
  ).toBe(WANT);
  expect(
    one('Bee A, Dee C D. A study of drives[J]. IEEE Transactions on Power Electronics, 2020, 35(4): 100-110.'),
  ).toBe(WANT);
  expect(
    one('Bee, Ann, and Carl D. Dee. "A study of drives." IEEE Transactions on Power Electronics 35.4 (2020): 100-110.'),
  ).toBe(WANT);
  expect(
    one('A. Bee and C. D. Dee, “A study of drives,” IEEE Trans. Power Electron., vol. 35, no. 4, pp. 100–110, 2020.'),
  ).toBe(WANT);
  expect(
    one('Bee, A., Dee, C., & Eff, E. (2021). Which one? In 2021 IEEE Energy Conversion Congress (pp. 5-9). IEEE.'),
  ).toContain('A. Bee, C. Dee, and E. Eff, “Which one?” in 2021 IEEE Energy Conversion Congress, 2021, pp. 5–9.');
  expect(one('张三, 李四, 王五, 等. 永磁电机的控制[J]. 电工技术学报, 2019, 34(2): 1-9.')).toBe(
    '张三 et al., “永磁电机的控制,” 电工技术学报, vol. 34, no. 2, pp. 1–9, 2019.',
  );
  expect(one('Bee A. Machines[M]. Hoboken: Wiley, 2013.')).toBe('A. Bee, Machines, Hoboken: Wiley, 2013.');
  expect(one('Bee A. Drives[D]. London: Some University, 2018.')).toBe(
    'A. Bee, “Drives,” Ph.D. dissertation, Some University, London, 2018.',
  );
  expect(one('Bee, A. (2020). A study. Some Journal, 3, 12. https://doi.org/10.1000/xyz')).toBe(
    'A. Bee, “A study,” Some Journal, vol. 3, p. 12, 2020, doi: 10.1000/xyz.',
  );
});
test('what is in no known style stays letter for letter', () => {
  for (const s of [
    'Some report by the committee, 2001.',
    'Smith and others (2020). Something odd',
    '国家标准 GB/T 12325, 2008.',
  ])
    expect(one(s)).toBe(s);
});
test('several at once, also mixed', () => {
  const bib = '@article{k1, author={Bee, Ann}, title={First}, journal={J}, year=2001}',
    ris = 'TY  - JOUR\nAU  - Dee, Carl\nTI  - Second\nJO  - J\nPY  - 2002\nER  - ',
    enw = '%0 Journal Article\n%T Third\n%A Eff, Eve\n%J J\n%D 2003';
  const l = read(
    `[1] A. Fox, “Zero,” J, 2000.\n[2] G. Hay, “Half,”\nJ, 2000.\n\n${bib}\n\n${ris}\n\n${enw}\n\nBee, A. (2004). Fourth. J, 4(1), 1-2.`,
  );
  expect(l.length).toBe(6);
  ['Zero', 'Half', 'First', 'Second', 'Third', 'Fourth'].forEach((w, i) => expect(l[i]).toContain(w));
  expect(read(`${bib}\n${bib.replace('k1', 'k2').replace('First', 'Next')}`).length).toBe(2);
  expect(read('@string{pe = "IEEE Trans. X"}\n@article{a, title={T}, journal=pe, year=2001}')[0]).toContain(
    'IEEE Trans. X',
  );
  expect(read('')).toEqual([]);
  expect(read('@article{bad, title={never closed').length).toBeLessThan(2);
});
test('the italics of a pasted journal come back', () => {
  const f = readRefs('A. Bee, “A,” IEEE Trans. X, vol. 1, 2020.')[0].node;
  let it = '';
  f.forEach((n) => {
    if (n.marks.length) it += n.text;
  });
  expect(it).toBe('IEEE Trans. X');
});
test('the same paper comes in once, and a taken key is replaced', () => {
  const l = readRefs(
      '@article{a, title={A long enough title}, year=2001}\n@article{b, title={A Long Enough Title}, year=2001}\n@article{a, title={Another long title}, year=2002}',
    ),
    r = newOnes(l, []);
  expect(r.add.length).toBe(2);
  expect(r.twice).toBe(1);
  expect(new Set(r.add.map((x) => x.node.attrs.id)).size).toBe(2);
  expect(r.ids[1]).toBe('a');
  expect(newOnes(l, [{ id: 'z', text: '“A long enough title,” 2001.' }]).ids[0]).toBe('z');
});
test('Chicago, Harvard and Vancouver, and what IEEE Xplore gives [SS2] [SS3]', () => {
  expect(
    one(
      'Bee, Ann, and Carl D. Dee. "A study of drives." IEEE Transactions on Power Electronics 35, no. 4 (2020): 100-110.',
    ),
  ).toBe(WANT);
  expect(
    one('Bee, A. and Dee, C.D., 2020. A study of drives. IEEE Transactions on Power Electronics, 35(4), pp.100-110.'),
  ).toBe(WANT);
  expect(
    one('Bee A, Dee CD. A study of drives. IEEE Transactions on Power Electronics. 2020 Mar 3;35(4):100-10.'),
  ).toBe(WANT.replace(' 2020', ' Mar. 2020'));
  const x =
    'A. Bee and C. Dee, "A study of drives," in IEEE Transactions on Systems, Man, and Cybernetics: Systems, vol. 35, no. 4, pp. 100-110, April 2020, doi: 10.1109/X.2020.1.\nkeywords: {Motors;Torque, rotor;Drives},';
  for (const s of [x, x.replace('\n', ' ')]) {
    const f = readRefs(s);
    expect(f.length).toBe(1);
    expect(f[0].node.textContent).toBe(
      'A. Bee and C. Dee, "A study of drives," IEEE Transactions on Systems, Man, and Cybernetics: Systems, vol. 35, no. 4, pp. 100-110, April 2020, doi: 10.1109/X.2020.1.',
    );
    expect(parseRef(f[0].node.content).type).toBe('article');
  }
  expect(
    one(
      'A. Bee, "T," in 2021 IEEE Energy Conversion Congress and Exposition (ECCE), Rome, Italy, 2021, pp. 1-5, doi: 10.1/x. keywords: {a;b}',
    ),
  ).toContain('in 2021 IEEE');
  expect(one('A. Bee, “T,” in Proc. IEEE Conf. Trans. Things, vol. 2, 2001.')).toContain(' in Proc.');
});
