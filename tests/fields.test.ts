import { Fragment } from 'prosemirror-model';
import { expect, test } from 'vitest';
import { formatEntry, parseBibtex } from '../src/import/bibtex';
import {
  buildPeople,
  buildRef,
  gradeText,
  letters,
  parsePeople,
  parseRef,
  valueOf,
  type Person,
} from '../src/model/fields';
import { schema } from '../src/model/schema';

/** _italics_ in the text. */
const line = (s: string) =>
  Fragment.fromArray(
    s
      .split('_')
      .map((x, i) => (x ? schema.text(x, i % 2 ? [schema.marks.em.create()] : []) : null))
      .filter((x) => !!x),
  );
const back = (f: Fragment) => {
  let o = '';
  f.forEach((n) => {
    o += n.marks.some((m) => m.type.name === 'em') ? `_${n.text}_` : (n.text ?? '*');
  });
  return o;
};
const show = (s: string) => {
  const r = parseRef(line(s));
  return { type: r.type, ...Object.fromEntries(r.pieces.map((p) => [p.k, letters(p.v)])) };
};
const edit = (s: string, v: Record<string, string>, type?: never) =>
  back(buildRef(parseRef(line(s)), new Map(Object.entries(v).map(([k, x]) => [k, line(x)])), type));

const J =
  'A. Bee, C. Dee, and E. Eff, “A title, with commas,” _IEEE Trans. Syst., Man, Cybern._, vol. 3, no. 2, pp. 10–20, Jan. 2020, doi: 10.1109/ABC.2020.1.';
const C =
    'A. Bee and C. Dee, “On things,” in _Proc. IEEE Energy Convers. Congr. Expo._, Detroit, MI, USA, Oct. 2022, pp. 1–6.',
  B = 'L. Lamp, _A System_, 2nd ed. Reading, MA, USA: Addison, 1994.',
  T = 'A. Bee, “My work,” Ph.D. dissertation, Dept. Elect. Eng., Some Univ., Town, U.K., 2019.',
  W = 'Maker, “Data sheet.” Accessed: Jan. 1, 2024. [Online]. Available: https://example.com/a,b.pdf';
const ALL = [
  J,
  C,
  B,
  T,
  W,
  'D. K. Nuth, _The Book_. Reading, MA, USA: Addison, 1984.',
  'A. Bee, “Is it so?” _J. Test_, vol. 1, p. 5, 2001.',
  'A. Bee _et al._, “Plain,” IEEE Trans. Ind. Electron., vol. 5, no. 1, Art. no. 123, Oct. 5, 2020.',
  'Just some words, 2001',
  'A. B',
  '“No author,” 2003.',
  '_Guide for Things_, IEEE Standard 519, 2014.',
  'A. Bee, "Straight", Journal, vol 7, 2000.',
  'A. Bee, “Early,” _IEEE Trans. X_, early access, Mar. 3, 2021, doi: 10.1/x.',
  '.',
  ' “” ',
];

test('a reference that nobody changes stays letter for letter, whatever it looks like', () => {
  for (const s of ALL) {
    expect(back(buildRef(parseRef(line(s)), new Map()))).toBe(back(line(s)));
    const r = parseRef(line(s));
    expect(back(buildRef(r, new Map(r.pieces.map((p) => [p.k, p.v]))))).toBe(back(line(s)));
  }
});
test('the parts of a reference are found', () => {
  expect(show(J)).toEqual({
    type: 'article',
    author: 'A. Bee, C. Dee, and E. Eff',
    title: 'A title, with commas',
    journal: 'IEEE Trans. Syst., Man, Cybern.',
    volume: '3',
    number: '2',
    pages: '10–20',
    date: 'Jan. 2020',
    doi: '10.1109/ABC.2020.1',
  });
  expect(show(C)).toEqual({
    type: 'conference',
    author: 'A. Bee and C. Dee',
    title: 'On things',
    booktitle: 'Proc. IEEE Energy Convers. Congr. Expo.',
    place: 'Detroit, MI, USA',
    date: 'Oct. 2022',
    pages: '1–6',
  });
  expect(show(B)).toEqual({
    type: 'book',
    author: 'L. Lamp',
    title: 'A System',
    edition: '2nd',
    publisher: 'Reading, MA, USA: Addison',
    date: '1994',
  });
  expect(show(T)).toEqual({
    type: 'thesis',
    author: 'A. Bee',
    title: 'My work',
    thesis: 'Ph.D. dissertation',
    school: 'Dept. Elect. Eng., Some Univ., Town, U.K.',
    date: '2019',
  });
  expect(show(W)).toMatchObject({
    type: 'web',
    author: 'Maker',
    title: 'Data sheet',
    url: 'https://example.com/a,b.pdf',
  });
  expect(show(ALL[7])).toMatchObject({
    author: 'A. Bee et al.',
    journal: 'IEEE Trans. Ind. Electron.',
    volume: '5',
    more: 'Art. no. 123',
    date: 'Oct. 5, 2020',
  });
  expect(show(ALL[6])).toMatchObject({ title: 'Is it so?', journal: 'J. Test', pages: '5', date: '2001' });
  expect(show('Just some words, 2001')).toEqual({ type: 'text', text: 'Just some words, 2001' });
});
test('a changed field changes only its own words, and new and emptied ones bring and take their signs', () => {
  expect(edit(J, { volume: '4' })).toBe(J.replace('vol. 3', 'vol. 4'));
  expect(edit(J, { number: '' })).toBe(J.replace(' no. 2,', ''));
  expect(edit(J, { doi: '' })).toBe(J.replace(', doi: 10.1109/ABC.2020.1', ''));
  expect(edit(J, { author: '' })).toBe(J.slice(J.indexOf('“')));
  expect(edit(J, { pages: '7-9' })).toBe(J.replace('10–20', '7–9'));
  expect(edit(J, { pages: '7' })).toBe(J.replace('pp. 10–20', 'p. 7'));
  expect(edit(J, { title: 'Why?' })).toBe(J.replace('A title, with commas,”', 'Why?”'));
  expect(edit(J, { journal: 'Proc. IEEE' })).toBe(J.replace('IEEE Trans. Syst., Man, Cybern.', 'Proc. IEEE'));
  expect(edit(C, { doi: 'https://doi.org/10.1/z' })).toBe(C.replace('1–6.', '1–6, doi: 10.1/z.'));
  expect(edit(B, { edition: '' })).toBe(B.replace('_, 2nd ed. ', '_. '));
  expect(edit(ALL[5], { edition: '3rd ed.' })).toBe(ALL[5].replace('_. R', '_, 3rd ed. R'));
  expect(edit('A. Bee, “X,” _J_, 2001.', { volume: '2', number: '3' })).toBe('A. Bee, “X,” _J_, vol. 2, no. 3, 2001.');
  expect(edit('', { author: 'A. Bee', title: 'New', journal: 'Proc. IEEE', date: '2024' })).toBe(
    'A. Bee, “New,” _Proc. IEEE_, 2024.',
  );
  expect(edit('', { title: 'New', url: 'https://a.b/c' }, 'web' as never)).toBe(
    '“New,” [Online]. Available: https://a.b/c',
  );
  expect(edit(J, {}, 'book' as never)).toMatch(/^A\. Bee, C\. Dee, and E\. Eff, _A title, with commas_, /);
  expect(edit('Just words 1.', { title: 'T', text: 'x' }, 'article' as never)).toBe('“T.”');
});
test('what BibTeX gives can be read back', () => {
  const src =
    '@article{a, author={Bee, Ann and Dee, Carl}, title={A {PWM} study of $x^2$}, journal={IEEE Transactions on Power Electronics}, volume=3, number=4, pages={1--9}, month=jan, year=2020, doi={10.1/q}}\n@inproceedings{b, author={Bee, Ann}, title={T}, booktitle={Proc. X}, address={Rome, Italy}, year=2021, pages={5}}\n@book{c, author={Bee, Ann}, title={Machines}, edition={2nd}, publisher={Wiley}, address={Hoboken, NJ, USA}, year=2013}\n@phdthesis{d, author={Bee, Ann}, title={T}, school={Uni X}, year=2020}\n@misc{e, author={Bee, Ann}, title={Site}, year=2020, url={https://a.b/c}}';
  const l = parseBibtex(src).map(formatEntry),
    r = l.map((n) => parseRef(n.content));
  expect(r.map((x) => x.type)).toEqual(['article', 'conference', 'book', 'thesis', 'web']);
  l.forEach((n, i) => expect(buildRef(r[i], new Map()).eq(n.content)).toBe(true));
  expect(letters(valueOf(r[0], 'journal'))).toBe('IEEE Trans. Power Electron.');
  expect(letters(valueOf(r[2], 'edition'))).toBe('2nd');
  expect(letters(valueOf(r[1], 'place'))).toBe('Rome, Italy');
});

const A = 'First A. Author, _Member, IEEE_, and Second B. Author',
  names = (s: string) =>
    parsePeople(line(s)).list.map((p) => [letters(p.name), letters(p.member)].filter(Boolean).join(' | '));
const people = (s: string, f: (l: Person[]) => Person[]) => {
  const p = parsePeople(line(s));
  return back(buildPeople(p, f(p.list.map((x, from) => ({ name: x.name, member: x.member, from })))));
};
test('authors are found, with membership, and stay as they are when nothing changes', () => {
  expect(names(A)).toEqual(['First A. Author | Member, IEEE', 'Second B. Author']);
  expect(names('A. Bee and C. Dee')).toEqual(['A. Bee', 'C. Dee']);
  expect(
    names('A. Bee, _Graduate Student Member, IEEE_, C. Dee, _Fellow, IEEE, ASME_, Sandy Anderson, Jr., and D. Land'),
  ).toEqual([
    'A. Bee | Graduate Student Member, IEEE',
    'C. Dee | Fellow, IEEE, ASME',
    'Sandy Anderson, Jr.',
    'D. Land',
  ]);
  expect(names('张三，李四')).toEqual(['张三', '李四']);
  for (const s of [
    A,
    'A. Bee and C. Dee',
    'A. Bee, C. Dee',
    'A. Bee, C. Dee, and D. Land ',
    'A. Bee; C. Dee',
    'A. Bee,  and C. Dee*',
    'A, B, ',
    '',
    'Solo',
    '张三，李四',
    'and',
    ', A',
  ])
    expect([s, people(s, (l) => l)]).toEqual([s, back(line(s))]);
});
test('adding, moving and removing authors sets commas and “and” right', () => {
  const p = (n: string, m = ''): Person => ({ name: line(n), member: gradeText(m) });
  expect(people(A, (l) => [...l, p('Third C. Author', 'Fellow, IEEE')])).toBe(
    'First A. Author, _Member, IEEE_, Second B. Author, and Third C. Author, _Fellow, IEEE_',
  );
  expect(people(A, (l) => [l[1], l[0]])).toBe('Second B. Author and First A. Author, _Member, IEEE_');
  expect(people(A, (l) => [l[1]])).toBe('Second B. Author');
  expect(people(A, (l) => [{ ...l[0], member: Fragment.empty }, l[1]])).toBe('First A. Author and Second B. Author');
  expect(people('', () => [p('A. Bee'), p('')])).toBe('A. Bee');
  expect(people('A. Bee, C. Dee', (l) => [l[0], { ...l[1], name: line('X. Yz') }])).toBe('A. Bee, X. Yz');
});
test('“Accessed” and “[Online]” stay whole, and a new DOI goes before them [SS1]', () => {
  const a = 'A. Bee, “T,” _J. X_, vol. 1, 2019. Accessed: Mar. 3, 2021. [Online]. Available: https://a.b/c',
    b = 'A. Bee, “T,” 2023, arXiv:2301.01234. [Online]. Available: https://a.b/c';
  for (const s of [a, b, a.replace('Mar. 3,', '3 March')]) {
    expect(back(buildRef(parseRef(line(s)), new Map()))).toBe(s);
    const d = edit(s, { doi: '10.1/z' });
    expect(d).toContain('doi: 10.1/z');
    expect(d).toContain('[Online]. Available: https://a.b/c');
    expect(show(d)).toMatchObject({ doi: '10.1/z', url: 'https://a.b/c' });
  }
  expect(show(a)).toMatchObject({ date: '2019', more: 'Accessed: Mar. 3, 2021', url: 'https://a.b/c' });
  expect(edit(a, { doi: '10.1/z' })).toBe(
    'A. Bee, “T,” _J. X_, vol. 1, 2019, doi: 10.1/z. Accessed: Mar. 3, 2021. [Online]. Available: https://a.b/c',
  );
  expect(edit(b, { doi: '10.1/z' })).toBe(b.replace('01234.', '01234, doi: 10.1/z.'));
  expect(edit(a, { url: '' })).toBe(a.slice(0, a.indexOf(' [Online]')));
});
test('membership in brackets belongs to its author [SS4]', () => {
  const s = 'A. Bee (Member, IEEE), C. Dee (Senior Member, IEEE), and E. Eff';
  expect(names(s)).toEqual(['A. Bee | Member, IEEE', 'C. Dee | Senior Member, IEEE', 'E. Eff']);
  expect(people(s, (l) => l)).toBe(s);
  expect(people(s, (l) => l.slice(0, 2))).toBe('A. Bee (Member, IEEE) and C. Dee (Senior Member, IEEE)');
  expect(people(s, (l) => [l[0], l[1], { ...l[2], member: line('Fellow, IEEE') }])).toBe(
    'A. Bee (Member, IEEE), C. Dee (Senior Member, IEEE), and E. Eff (Fellow, IEEE)',
  );
  expect(people(s, (l) => [{ ...l[0], member: Fragment.empty }, l[1], l[2]])).toBe(s.replace(' (Member, IEEE)', ''));
  expect(names('A. Bee (Member, IEEE) and C. Dee (Bob)')).toEqual(['A. Bee | Member, IEEE', 'C. Dee (Bob)']);
  expect(names('A. Bee (open, and C. Dee')).toEqual(['A. Bee (open', 'C. Dee']);
});
