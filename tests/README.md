# Tests, and the list of problems

Every problem that was found once is in `regressions.json` (or `regressions-*.json`) with a number, one line on what went wrong, who found it, and the test that guards it. `regressions.test.ts` fails when a problem has no test.

To add one:

1. Write a step that fails because of the problem. Its name starts with the number in brackets, such as `[X4]`.
   - `cases/content.ts`: a small paper that LaTeX, saving and opening, or the Word file got wrong
   - `regress-clipboard.mjs`: cut, copy, paste and drag
   - `regress-writing.mjs`: references, Track Changes, finding, undo and the ribbon
   - `../desktop/saving.mjs`: what the installed app saves, and what it says about it
   - `../desktop/versions.mjs`: the backup beside the paper, and old versions in one file; `tidy.mjs` is the same on the website
2. Add the line to `regressions.json`, with `"open": true` until it is solved. An open problem prints `OPEN` and does not fail the run; when it is right, the run says so and the mark goes.
3. What only a person, real Word or real Windows can show gets `"test": "manual"` and says what to look at.

Use made-up text only.

Run: `npm test`, `node tests/regress-clipboard.mjs`, `node tests/regress-writing.mjs` (after `npm run build`; `CHROME` names the browser), `xvfb-run -a node desktop/saving.mjs`.
