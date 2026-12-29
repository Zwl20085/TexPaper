import { expect, test } from 'vitest';
import { fix, type Place } from '../src/editor/autofix';

/** Types a text letter by letter, with the corrections, as the editor does. */
function typed(x: string, at: Partial<Place> = {}): string {
  const p: Place = { where: 'prose', opens: true, han: false, ...at };
  let t = '';
  for (const c of x) {
    t += c;
    for (let i = 0; i < 3; i++) {
      const f = fix(t, p);
      if (!f) break;
      t = t.slice(0, f.from) + f.text + t.slice(f.to);
    }
  }
  return t;
}
const same = (l: string[], at: Partial<Place> = {}) => {
  for (const x of l) expect(typed(x, at)).toBe(x);
};

test('a sentence begins with a capital', () => {
  expect(typed('the converter works. it is fast! is it? yes, it is ')).toBe(
    'The converter works. It is fast! Is it? Yes, it is ',
  );
  expect(typed('three-phase inverters are used [1]. “this is new.” we show it ')).toBe(
    'Three-phase inverters are used [1]. “This is new.” We show it ',
  );
  expect(typed('see (5). the gain is 3.5. then it falls in 2020. a test ')).toBe(
    'See (5). The gain is 3.5. Then it falls in 2020. A test ',
  );
  expect(typed('It uses \ufffc. the rest ')).toBe('It uses \ufffc. The rest ');
});
test('no capital in the middle of a sentence', () =>
  same([
    'Many ways, e.g. the buck, i.e. the first ',
    'As in Fig. 3 and Eq. (5) and Figs. two and three ',
    'Smith et al. show that ',
    'Losses, cooling, etc. are low ',
    'Lee vs. the rest ',
    'The U.S. grid and J. smith are ',
    'Wait... then go ',
    'At 5 p.m. the test ',
    'No. of turns and approx. ten ',
    'Use this: the rest ',
    'The value 3.5 is ',
  ]));
test('no capital for variables, units and names with small letters', () =>
  same([
    'x is large. dq currents. d-axis current ',
    'It ends. dSPACE is used. iGaN is new. kV is the unit. sin is odd. dc-link voltage ',
    'It ends. x1 is set. www.ieee.org is it. igbt modules ',
    'It ends. αβ frames ',
  ]));
test('a block that goes on with a sentence keeps its small letter', () =>
  same(['where the gain is '], { opens: false }));
test('i alone', () => {
  expect(typed('i think so. i am here, and i have it, so i’m sure ')).toBe(
    'I think so. I am here, and I have it, so I’m sure ',
  );
  expect(typed('i propose this. i found it. ')).toBe('I propose this. I found it. ');
  same([
    'The current i is large, and i and v are small ',
    'For node i and j ',
    'The index (i) of phase i, ',
    'Both j and i have a limit ',
    'That is, i.e. the first ',
  ]);
});
test('spaces around commas and full stops', () => {
  expect(typed('We use GaN , SiC ; and Si . It works : yes ! Is it ? Si . No ')).toBe(
    'We use GaN, SiC; and Si. It works: yes! Is it? Si. No ',
  );
  expect(typed('It is [1] , and \ufffc , here,, too  many  spaces ')).toBe(
    'It is [1], and \ufffc, here, too many spaces ',
  );
  expect(typed('The voltage,current and power;torque work.The rest ')).toBe(
    'The voltage, current and power; torque work. The rest ',
  );
  same([
    'A gain of .5 and x := 3 at 1 : 2 ',
    'The set (a,b) of 1,000 and Vdc,ref in file.m ',
    'See ieee.org/a,b ',
    'Name     here ',
  ]);
});
test('words, names and units', () => {
  expect(typed('It didnt do teh the the job,THis works. teh end ')).toBe('It didn’t do the job, This works. The end ');
  expect(typed('At 10 khz and 5 KW, 48kv and 3 db. in matlab on monday, ')).toBe(
    'At 10 kHz and 5 kW, 48kV and 3 dB. In MATLAB on Monday, ',
  );
  expect(typed('As Smith et al showed, and Lee et. al. found ')).toBe('As Smith et al. showed, and Lee et al. found ');
  same(['It may march on. PCBs, ICs and MOSFETs at 5 mHz, 5 MW ', 'I know that that had had two IDs ']);
});
test('Chinese punctuation in English text', () => {
  expect(typed('It works，and well。so do we（see [1]）； yes at 1，000 ')).toBe(
    'It works, and well. So do we (see [1]); yes at 1,000 ',
  );
  same(['GaN，SiC。'], { han: true });
});
test('tables, names and symbols keep their text', () => {
  expect(typed('losses at 10 khz , max ', { where: 'cell' })).toBe('losses at 10 kHz, max ');
  same(['i ', 'the gain . ', 'ms , '], { where: 'words' });
});
