# Word check

Test files for checking the editor's Word export in Microsoft Word. The papers, authors, data and references are made up. This branch shares no history with `main` and must not be merged.

`files/N-name.docx` is the exported Word file. `files/N-name.pdf` is the LaTeX PDF of the same paper, which shows how it should look. Page breaks and figure positions may differ; content, numbers and formatting should not.

| File | What it covers |
|---|---|
| `0-word-check` | Every feature in one paper. Start here |
| `1` to `5` | Five complete trial papers |
| `6-sample-paper` | The sample that opens with the editor |

All files come from commit `d597084` of the editor, except papers 1 and 2 (`775fe0a`).

## How to check

Work on copies, never on the files in this folder. Do steps 1 to 3 for every file, and step 4 with `0-word-check.docx`.

1. **Open** the copy in desktop Word. Note any repair message, unreadable-content message or other dialog, with its exact text.
2. **Before changing anything**, export it to PDF from Word (File > Export). Turn each page into a PNG of about 110 dpi.
3. **Update all fields** (select all, F9; also in headers, footers and footnotes). Export and picture the pages again. Compare with step 2: did any number, citation or cross-reference change, or show "Error! Reference source not found"? If Word asks about anything, note it.
4. **Look closely** at these in `0-word-check.docx`, comparing with the PDF:
   1. Equations (1) to (9) and the three in a sentence. Any empty dotted box, missing symbol, wrong line alignment, or red text? Is the number at the right edge? Can you click into an equation and edit it?
   2. Section II, "Run-in heading": does the text continue on the same line as the heading, in upright type?
   3. Headers and footers. Page 1: journal line left, number right, "Footer on page 1". Page 2: number left, journal line right. Page 3: "AUTHOR et al." left, number right. Later pages: "Footer on later pages".
   4. Appendix subsections must be "A. First step" and "B. Second step", not C and D.
   5. The big first letter: G two lines high, with "aN devices" beside it.
   6. Figures: Fig. 1 is an EMF, Fig. 2(a) an SVG, Fig. 2(b) a PNG. All visible and sharp when zoomed in? Fig. 3 spans both columns: does it cover any text?
   7. Tables I to VI: line styles, bold header row, decimal points lined up, no number broken over two lines. Table VII: merged cells.
   8. Cross-references: Ctrl+click on "[1]", "(1)", "Fig. 1", "Table I" and "Section II-A" in the first paragraph. Does each jump to the right place?
   9. Track changes: in section IV, "inserted words" and "deleted words" must appear as changes by "Reviewer A". Try Accept on one and Reject on the other.
   10. Greek letters in the second paragraph: all visible, in the same font as the text?
5. **Speed**: roughly how long does each file take to open, and does typing feel slow?

In paper 3, check equation (1). In paper 1, check the aligned equations and the run-in Heading 3 text. In `2-electrical-machines.docx`, please check these two places and send a screenshot of each, even if they are right:

- **W12:** equations (2) and (3) in Section II. Each has two lines aligned at the equals sign. Is there any empty dotted box, most likely at the start of the second line of (2)? Expected: none, on screen and in the PDF saved from Word.
- **W13:** Section IV-A, headings "1) Effect of temperature:" and "2) Effect of manufacturing tolerance:". Expected: the paragraph starts on the same line as the heading, only the heading is italic, and the paragraph text is upright and justified.

If PowerPoint or Visio is installed, there is a separate optional check: make a small drawing with a line, an arrow, a filled shape, a label with θ and a subscript, and rotated text. Save it as EMF. If Node.js 22 or newer is there, run the editor (`main` branch, `npm ci`, `npm run dev`), open it in Chrome or Edge, then (a) drop the EMF file onto the page and (b) copy the drawing and paste it with Ctrl+V. Report what appears, with a screenshot next to the original.

## What to send back

A short table with one row per check: file, check, OK or problem, and what you saw. Attach screenshots of each problem, and pages 1 to 4 of `0-word-check` as Word shows them. State the Word version and build, and the Windows or macOS version. Say plainly what you could not check. Do not guess a result.

Keep personal details out of the pictures: capture only the page area, not the title bar, account name, desktop or other windows.
