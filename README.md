# IEEE Paper Editor

Write an IEEE Transactions paper in a window that works like Word. Behind it, the paper is LaTeX: the real IEEEtran class builds the page on the right while you type. When you are done, export a Word file, a PDF, or the LaTeX project.

![The editor with the sample paper](docs/screenshot.png)

Everything runs inside the browser. Nothing is installed and nothing is uploaded.

## Run it

```bash
npm install
npm run dev
```

Then open the address it prints. Use a current Chrome or Edge for the two-column page view; browsers without that feature show the text in one column. Tested in Chrome 159 only.

The newest version runs at https://zwl20085.github.io/ieee-paper-editor/, served by GitHub Pages from the `gh-pages` branch. `npm run build && sh scripts/publish.sh` puts a new build on that branch.

## What it does

- **Word-style editing.** Ribbon, heading styles, lists, tables with merged cells, find and replace, undo, and the usual shortcuts.
- **Automatic numbers.** Sections, figures, tables, equations and citations number themselves the way IEEEtran does. References sort by first citation.
- **Equations.** Type visually or in LaTeX. `Alt+=` starts one in a sentence, `Ctrl+Shift+E` one on its own line. Typing `$x^2$` works too.
- **Journals.** File > New for a journal starts a paper for TPEL, TIE, TII, TIA, TTE, TMECH or TEC with its page size, look and running header. Layout > Check compares the paper with the published rules we could find for that journal.
- **Figures.** Drop in or paste PNG, JPG, SVG, PDF and EMF, including shapes copied from PowerPoint and Visio. Vector drawings stay vector. Drag a figure wider than its column and it spans both. Subfigures are supported.
- **Tables.** Paste from Excel or Word, pick a design, and let Auto align set text left and numbers on their decimal points. A table can span both columns.
- **Layout.** Double-click a header or footer to edit it. Font size, line spacing and space before and after a paragraph work as in Word.
- **Track Changes.** Insertions and deletions are recorded by author, in text, lists and table rows. They stay as real revisions in the Word file. Formatting changes are not recorded.
- **Backup file.** Choose a folder once (Chrome or Edge), and every change is added to a `.paperbackup` file there, with or without Track Changes. Open that file on any computer to go back to an earlier state.
- **References.** Paste BibTeX and get IEEE-formatted entries.
- **Word export.** Equations become native Word equations, citations and cross-references become Word fields, and style names and page sizes are modelled on the IEEE Transactions template.
- **Open your own LaTeX.** File > Open reads a `.tex` file or a zipped project. Anything the editor does not know is kept as a LaTeX block.

| Shortcut | Does |
| --- | --- |
| `Ctrl+Alt+1` / `2` / `3` / `0` | Heading 1 / 2 / 3 / body text |
| `Ctrl+Shift+C` | Citation |
| `Ctrl+Shift+R` | Cross-reference |
| `Ctrl+click` on a citation | Jump to the reference |
| `Ctrl+S` | Save as a LaTeX project (`.zip`) |

## Same source, same output

The app ships one pdfTeX build and one fixed set of TeX files, and dates are left out of the output. The same paper gives a byte-identical PDF and Word file. The tests check this.

## Limits

- The page you type on is a close preview. Line breaks and figure positions are decided by LaTeX, on the right.
- Word lays out its own pages, so page breaks in the `.docx` differ from the PDF.
- LaTeX blocks (for example `algorithm`) appear in Word as pictures of what LaTeX prints, with the source as the description.
- The current rules of IEEE Transactions on Industry Applications could not be read, so that journal uses the general IEEE ones. The journals' logos are not included.
- An `align` with several numbers is imported as separate equations, one for each number, so they no longer line up with each other.
- Only packages in the bundle can be used. Chinese, Japanese and Korean text is not supported by the PDF fonts; the status bar warns you.
- It does not open `.docx` files. Pasting from Word keeps headings, lists, tables and bold or italic text.

## Development

`npm test` runs the unit tests, and `npm run build && npm run test:e2e` drives the built app in Chrome. `node scripts/build-tex-bundle.mjs` rebuilds the TeX files and needs a local TeX Live.

## Licence

AGPL-3.0-or-later, because the LaTeX engine is. See [THIRD_PARTY.md](THIRD_PARTY.md). This project is not affiliated with IEEE.
