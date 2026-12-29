/** Right text that AutoCorrect must leave alone, found by typing 110 sentences of papers. An open one uses it.fails. */
import { expect, it } from 'vitest';
import { fix, type Place } from '../src/editor/autofix';
const p: Place = { where: 'prose', opens: true, han: false };
const typed = (x: string) => {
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
  },
  stays = (...l: string[]) => {
    for (const x of l) expect(typed(`${x} `)).toBe(`${x} `);
  };
it('[AC1] no word is taken out that belongs there twice', () =>
  stays(
    'The switch is turned on on the rising edge.',
    'What it is is a buck converter.',
    'The signal that comes in in the next cycle.',
    'It is dealt with with care.',
    'The terms 1, 2, . . . and n.',
  ));
it('[AC2] i as a symbol at the start of a sentence stays small', () =>
  stays(
    'The sum runs over all phases. i is the phase index.',
    'Two currents are used. i and v are measured.',
    'It is small. i flows in the coil.',
  ));
it('[AC3] no capital after a unit with a full stop', () =>
  stays('The board is 5 in. long and 3 ft. wide.', 'It took 5 min. to start.'));
it('[AC4] no capital after f(.), and none for a) in a list', () =>
  stays('The functions f(.) and g(.) are smooth.', 'The steps are as follows. a) charge, b) hold.'));
it('[AC5] correct sentences of papers stay letter for letter', () =>
  stays(
    'The current is 5 A, i.e., half of 10 A. The gain (cf. Section II) is 3 dB.',
    'Here, id and iq are the d- and q-axis currents. id is zero.',
    'It is a p-n junction. n-type material is used.',
    'The term is d/dt. da/dt is zero. dc-link and ac-dc converters.',
    'We set k=1,2,3 at 1.5 p.u. in steady state, with 50 kHz, 5 mHz, and 5 MVar.',
    'Open config.json and main.py at www.ieee.org/a,b.',
    'The Ph.D. thesis from the U.K. shows the a.c. side.',
  ));
