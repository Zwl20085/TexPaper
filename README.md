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

To give your group a link, switch on GitHub Pages once (Settings > Pages > Source > GitHub Actions). Each push to `main` then publishes the app.

## What it does

- **Word-style editing.** Ribbon, heading styles, lists, tables with merged cells, find and replace, undo, and the usual shortcuts.
- **Automatic numbers.** Sections, figures, tables, equations and citations number themselves the way IEEEtran does. References sort by first citation.
- **Equations.** Type visually or in LaTeX. `Alt+=` starts one in a sentence, `Ctrl+Shift+E` one on its own line. Typing `$x^2$` works too.
- **Figures.** Drop in PNG, JPG, SVG or PDF. Subfigures and two-column figures are supported.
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
- LaTeX blocks (for example `algorithm`) appear in Word as highlighted source text for you to redo there. The export lists them.
- An `align` with several numbers is imported as one equation with one number.
- Only packages in the bundle can be used. Chinese, Japanese and Korean text is not supported by the PDF fonts; the status bar warns you.
- It does not open `.docx` files. Pasting from Word keeps headings, lists, tables and bold or italic text.

## Development

`npm test` runs the unit tests, and `npm run build && npm run test:e2e` drives the built app in Chrome. `node scripts/build-tex-bundle.mjs` rebuilds the TeX files and needs a local TeX Live.

## Licence

AGPL-3.0-or-later, because the LaTeX engine is. See [THIRD_PARTY.md](THIRD_PARTY.md). This project is not affiliated with IEEE.
