<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="TexPaper" width="276">
  </picture>
</h1>

An editor for IEEE Transactions papers. Write in a window that feels like a word processor. Behind it the paper is LaTeX: the real IEEEtran class builds the page on the right while you type. When you are done, export a Word file, a PDF, or the LaTeX project.

![The editor with the sample paper](docs/screenshot.png)

**[Try it in your browser](https://zwl20085.github.io/TexPaper/).** Everything runs on your own computer. Your paper is not uploaded.

## Why we made it

If you have written a paper in Microsoft Word, you may know this evening. The deadline is close. The paper has forty equations and a dozen figures. You move one figure and the page jumps. The window stops answering, then it closes, and the last hour of work was not saved.

That happened to us too many times. Word is a powerful program that serves an enormous range of documents, and our group and our co-authors still use it every day. But a long two-column paper full of equations and cross-references is a hard case, and we were losing time and patience to it.

LaTeX handles that kind of paper beautifully, and the same source always gives the same pages. Many of us still don't want to write in code. We like seeing the page, clicking on a word and changing it.

So we made the editor we wished for. It looks familiar, it stays quick on a long paper, it keeps a record of your edits, and it still hands your supervisor a Word file at the end. We built it for one job, the IEEE Transactions paper, so that it can do that job well.

Writing up your research should be one of the good parts. We hope this gives you some of that back: a calm evening, a paper that behaves, and time to enjoy life.

It is young software and still has bugs. Turn on the backup file, keep your own copies, and [tell us](https://github.com/Zwl20085/TexPaper/issues) what goes wrong.

## Install it

You can use TexPaper [online](https://zwl20085.github.io/TexPaper/) or as an app on your computer. The app saves papers as `.texpaper` files that open with a double-click, writes straight back to the file you opened, and works without the internet. A `.texpaper` file is a zip of `main.tex`, your figures and any spoken comments (in `review/`), so nothing is locked in.

**Windows 10 or 11.** Download `TexPaper-Setup.exe` (127 MB) from the [newest release](https://github.com/Zwl20085/TexPaper/releases/latest) and run it. It installs for you only and needs no administrator. To start a paper in a folder, right-click there and choose *New > TexPaper paper*. When a new version is out, the app downloads the changed part by itself and says so in the bottom bar. The version is put in place when you click there or close the app.

The installer has no paid signature. Windows may therefore say “Windows protected your PC”: choose *More info*, then *Run anyway*. If Smart App Control is on in Windows Security, it can block the app, and Windows has no exception for a single app. Use the online version then.

**Mac.** Build it from the code. You need [Node.js](https://nodejs.org) 22 or newer and git:

```bash
git clone https://github.com/Zwl20085/TexPaper
cd TexPaper && sh desktop/build-mac.sh
```

This puts TexPaper in Applications. To update, run `git pull && sh desktop/build-mac.sh` in the same folder. We have not been able to test it on a Mac yet, so please tell us how it goes.

For the name on your tracked changes, the app reads the name from Office or your computer's account. It stays on your computer and in the files you save. The app connects to GitHub to look for updates.

While you are in another program, the app sends a Windows or Mac notification when an export is ready for you to save or did not work, when saving failed, when another program or an AI agent changed your open paper, and when a new version is ready. Click it to go to the paper. You can turn them off in the notification settings of Windows or macOS.

## Run it from the code

```bash
npm install
npm run dev
```

Then open the address it prints. Use a current Chrome or Edge for the two-column page view; browsers without that feature show the text in one column. Tested in Chrome 159 only.

The online version is served by GitHub Pages from the `gh-pages` branch. `npm run build && sh scripts/publish.sh` puts a new build on that branch.

## What it does

- **Familiar editing.** Tabs and buttons, heading styles, lists, tables with merged cells, find and replace, undo, and the usual shortcuts. Right-click for the options that fit the place, with paste choices. Font and Paragraph windows open from the corner of their groups. Spaces and paragraph marks are shown, and never printed.
- **AutoCorrect.** Puts common slips right while you type: a small letter at the start of a sentence, “i” for “I”, a space before a comma, a missing space after one, “the the”, “10 khz”, Chinese punctuation in English text. `e.g.`, `Fig. 3`, symbols in italics and “where” after an equation stay as they are. `Ctrl+Z` takes one correction back; the switch is in **Review**.
- **Spelling.** Misspelled words get a red line, in American or British English. Right-click one for corrections, or press `F7` for the next.
- **Insert from the keyboard.** `Ctrl+Shift+C` refers to something and `Ctrl+/` puts in something new. Each opens a small menu at the cursor: press the letter of a kind, type a few letters or a number to filter, press Enter. View > Shortcuts lists all keys.
- **Symbols.** One window with 570 signs, sorted into pages, from Greek and arrows to circled numbers.
- **Automatic numbers.** Sections, figures, tables, equations and citations number themselves the way IEEEtran does. References sort by first citation.
- **Equations.** Type visually or in LaTeX. `Alt+=` starts one in a sentence, `Ctrl+Shift+E` one on its own line. Typing `$x^2$` works too.
- **Journals.** File > New starts a paper for TPEL, TIE, TII, TIA, TTE, TMECH or TEC with its page size, look and running header. Layout > Check compares the paper with the published rules we could find for that journal.
- **Edit on the finished page.** Edit on this page, above the LaTeX pages, or Review > Edit final page (Ctrl+Alt+P) hides the editor and leaves the printed pages, which you click and type on. The text still goes into the same document, so Track Changes, undo and saving work as before. New letters show at once, and LaTeX sets the page again shortly after. In a whole book only the chapter with the cursor is set while you type; contents, index and later page numbers follow when you pause.
- **Books.** File > New > Book, or Book in the journal list of the Layout tab, starts a single-column manuscript for Wiley-IEEE Press: parts, chapters, preface and appendices, numbers by chapter, a reference list in every chapter, contents and index. One chapter is on screen at a time, so a book of several hundred pages types like a short paper. Book > Build all pages makes the whole PDF. The look follows the publisher's written instructions; the publisher's own template is not included.
- **Figures.** Drop in or paste PNG, JPG, SVG, PDF and EMF, including shapes copied from PowerPoint and Visio. Vector drawings stay vector. Drag a figure wider than its column and it spans both. Insert > Picture grid puts several pictures into one figure, in rows and columns like a table: click a cell to choose its picture, click (a), (b), … to write its caption. Right-click a picture and choose *Invert colours* to turn a dark screenshot light; the original stays in the paper, and the same click brings it back.
- **Very large pictures.** A drawing over 2 MB (SVG, EMF, WMF) is made smaller when you add it and stays a drawing: lines move by no more than 0.02 mm in print, and every peak of a waveform stays. A picture over 8 MB (PNG, JPG, TIFF, BMP) keeps up to 600 dpi over the full page. A card on the screen says what was done, and your own file is never changed. The same works without the app: `node scripts/shrink-svg.ts big.svg small.svg`.
- **Tables.** Paste from Excel or Word, pick a design, and let Auto align set text left and numbers on their decimal points. Add rows and columns by right-click, with the plus at the edge of the table, or with Enter behind the end of a row. A table can span both columns.
- **Nomenclature.** Insert > Nomenclature makes the list of symbols before the introduction: type `V_dc`, Enter, its meaning, Enter. It takes group headings and rows from Excel or Word, and a table or typed lines can be turned into one. LaTeX gets an `IEEEdescription`.
- **Layout.** Double-click a header or footer to edit it. Font size, line spacing and space before and after a paragraph work as in Word.
- **Two screens.** Second screen, above the LaTeX page or in the View tab, puts the finished pages in a window of their own. Write on one screen and see the paper on the other, up to date as you type. The installed app opens that window on the other screen by itself; from the browser you drag it there once.
- **Track Changes.** One click starts it, with no questions asked. Insertions and deletions are recorded by author, in text, lists and table rows. They stay as real revisions in the Word file. Formatting changes are not recorded.
- **Spoken comments.** A supervisor with little time can press Review > Record comments and talk while reading. The sound goes into the `.texpaper` file, together with where the mouse was and what was clicked or selected. Whoever opens the file presses play, and the page follows the speaker. No camera is used and nothing is uploaded. Word, PDF and LaTeX exports do not contain the recording.
- **Backup file.** The installed app adds every change to a `.paperbackup` file beside the paper, with or without Track Changes, and there is nothing to set up. On the website, choose a folder once (Chrome or Edge). Open that file on any computer to go back to an earlier state.
- **References.** Paste several at once, as BibTeX, RIS, EndNote, or copied from a paper, Google Scholar (APA, MLA) or CNKI (GB/T 7714), and get IEEE-formatted entries.
- **Boxes instead of punctuation.** Click an author, a reference, a citation or the name in a biography, and its fields open. Commas, quotation marks and “and” are set for you. “Edit as text on the page” gives the line back to the keyboard.
- **Word export.** Equations become native Word equations, citations and cross-references become Word fields, and style names and page sizes are modelled on the IEEE Transactions template.
- **Assist, if you want it.** A separate tab checks for doubled words, unexplained abbreviations and figures you never mention, counts words against the journal's limits, and lists all your changes for the reply to the reviewers. The editor works fully without it.
- **AI agents and scripts.** A command line and an MCP server come with the app, so an agent such as Claude Code can read a paper, change it, check it and export it. Its edits arrive as tracked changes under its own name. File > Connect an AI agent… shows how, and [docs/agents.md](docs/agents.md) has the details.
- **Open your own LaTeX.** File > Open reads a `.tex` file or a zipped project. Anything the editor does not know is kept as a LaTeX block.

| Shortcut | Does |
| --- | --- |
| `Ctrl+Alt+1` / `2` / `3` / `0` | Heading 1 / 2 / 3 / body text |
| `Ctrl+Shift+C` | Menu at the cursor for referring to literature, a figure, table, equation or section |
| `Ctrl+/` | Menu at the cursor for a new table, figure, equation, heading, footnote and more |
| `Ctrl+Shift+R` | Box for a cross-reference |
| `Alt+Enter` | Box for the author line, reference or citation at the cursor |
| `Ctrl+click` on a citation | Jump to the reference |
| `F7` | Next misspelled word |
| `Ctrl+Shift+8` | Show or hide spaces and paragraph marks |
| `Ctrl` + mouse wheel over the text | Zoom in or out |
| `Ctrl+S` | Save (`.texpaper`). A new paper asks for its place first; after that Save goes straight back to its file |
| `Ctrl+Shift+S`, in the app also `F12` | Save as another file |
| `Ctrl+O`, in the app also `Ctrl+N` | Open a paper, start a blank one |

**File names with versions.** File > Academic Save names each version as many research groups do by hand: `261229-PMSM loss model-v3-ZWT`, which is the date, a short title, the version and the initials of the person who saved it. The title and the version go with the paper, so a co-author who opens it only gives their own initials, once. Every Academic Save makes a new file and raises the version by one. It counts by itself and cannot be typed; another short title starts again at `v0`. The initials are kept on your computer, and nothing about the computer is written into the paper.

**Old versions in one file.** Each version is a complete file, so the same pictures are on your disk many times. File > Academic Save > Tidy old versions… puts the older ones into one `.texhistory` file that keeps each picture only once, and restores every version from it as a test. The newest version stays a file of its own. The small versions that your computer recorded lie under the version they led to. Open the file to look at any version, to open it, or to save it again exactly as it was. The old files stay where they are, unless you then move them to the bin. The history file holds your small versions, so send others only the paper file.

## Same source, same output

The app ships one pdfTeX build and one fixed set of TeX files, and dates are left out of the output. The same paper gives a byte-identical PDF and Word file. The tests check this.

## Limits

- The page you type on is a close preview. Line breaks and figure positions are decided by LaTeX, on the right.
- Word lays out its own pages, so page breaks in the `.docx` differ from the PDF.
- LaTeX blocks (for example `algorithm`) appear in Word as pictures of what LaTeX prints, with the source as the description.
- The current rules of IEEE Transactions on Industry Applications could not be read, so that journal uses the general IEEE ones. The journals' logos are not included.
- An `align` with several numbers is imported as separate equations, one for each number, so they no longer line up with each other.
- Only packages in the bundle can be used. Simplified Chinese is printed in the font AR PL SungtiL GB (GB 2312). Rare and traditional characters, Japanese kana and Korean are not in the PDF fonts; the status bar warns you.
- Assist > Read aloud uses only English voices that are installed on your computer, so the text stays there. Without such a voice it says so.
- It does not open `.docx` files. Pasting from Word keeps headings, lists, tables and bold or italic text.

## Development

`npm test` runs the unit tests, `node tests/onpage.mjs` and `node tests/onpage-book.mjs whole` try editing on the finished page, and `npm run build && npm run test:e2e` drives the built app in Chrome. `node scripts/build-tex-bundle.mjs` rebuilds the TeX files and needs a local TeX Live.

[docs/code.md](docs/code.md) says where things are in the code, and `npm run format` sets its layout.

The command for agents is in `src/agent/`. `npm run cli` builds it into `dist-cli/texpaper.mjs`, and `npm run build` does so too.

The installed app is in `desktop/`: `npm start` there runs it, `npm test` drives it, and `whats-new.md` holds the text of the next release. When `version` in `desktop/package.json` goes up on main, GitHub Actions builds the installer and leaves a draft release. Installed copies update after someone presses “Publish release” there.

## How it was made

This is an independent project, written from scratch on top of the open-source parts listed in [THIRD_PARTY.md](THIRD_PARTY.md). It contains no Microsoft code, icons or artwork, and the button icons are from Lucide. The `.docx` files follow the published Office Open XML standard and are checked by opening them in Word. Most of the code was written with Claude, an AI model, directed and tested by the people behind the project.

The journal layouts are our own settings, based on each journal's published instructions. No IEEE template file or journal logo is included. Always check your paper against the journal's current template before you submit it.

## Licence

[AGPL-3.0-or-later](LICENSE), because the LaTeX engine inside is AGPL. You may use, change and share the editor. If you share a changed version, or run one for others over a network, you must offer its source under the same licence. The papers you write are yours, and the licence does not touch them.

Licences of the bundled software and fonts are in [THIRD_PARTY.md](THIRD_PARTY.md) and [THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt).

TexPaper is not affiliated with, sponsored by or endorsed by IEEE or Microsoft. IEEE is a trademark of The Institute of Electrical and Electronics Engineers, Incorporated. Microsoft, Word, Excel, PowerPoint and Visio are trademarks of the Microsoft group of companies. The names are used here only to say what the editor works with.
