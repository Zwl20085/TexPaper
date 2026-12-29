# Third-party software

The built app contains the parts below. Each keeps its own licence. The licence texts of the JavaScript libraries are in [public/THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt), which is built by `node scripts/build-notices.mjs` and ships with the app.

## LaTeX engine, TeX files and fonts

| Part | Source | Licence |
| --- | --- | --- |
| `public/tex/swiftlatexpdftex.js`, `.wasm` (unmodified) | [SwiftLaTeX v20022022](https://github.com/SwiftLaTeX/SwiftLaTeX/releases/tag/v20022022) | AGPL-3.0 |
| `public/tex/texmf.bin`: LaTeX and IEEEtran | TeX Live 2023, as packaged by Ubuntu 24.04 | LPPL-1.3 or later |
| `public/tex/texmf.bin`: other LaTeX packages | TeX Live 2023, as packaged by Ubuntu 24.04 | Mostly LPPL. `algorithms` is LGPL-2.0 or later, `enumitem` is MIT, and `cite`, `ulem` and `cancel` have their own free terms. Each file names its licence |
| `public/tex/texmf.bin`: Computer Modern, AMS and Euler fonts | AMSFonts | OFL-1.1 |
| `public/tex/texmf.bin`: Times, Helvetica and Courier clones | URW base fonts | GPL, with an exception for documents that embed them |
| `public/tex/texmf.bin`: Tempora (Greek; two letter slots remapped in its metrics) | [CTAN](https://ctan.org/pkg/tempora) | GPL-2.0 |
| `public/tex/cjk.bin`: the CJK package 4.8.5 and `ifpdf.sty` | Ubuntu packages `latex-cjk-common` and `texlive-latex-base` | GPL-2.0 or later; LPPL-1.3c |
| `public/tex/cjk.bin`, `src/data/hanzi.json`: the Chinese font AR PL SungtiL GB, cut into parts of 256 characters, and the list of its characters. Copyright 1994-1999 Arphic Technology Co., Ltd. | Ubuntu package [latex-cjk-chinese-arphic-gbsn00lp](https://packages.ubuntu.com/noble/latex-cjk-chinese-arphic-gbsn00lp), unmodified | Arphic Public License, full text in `public/tex/ARPHIC-LICENSE.txt` |
| `public/fonts`: fonts used when a drawing with text becomes a PDF, cut down and renamed PaperSans and PaperSerif | [Liberation Fonts](https://github.com/liberationfonts/liberation-fonts). Digitized data copyright 2010 Google Corporation; copyright 2012 Red Hat, Inc. | OFL-1.1 |
| `src/data/glyphs.json`, `src/data/marks.ttf`: outlines of symbols and the signs for spaces. Taken from DejaVu Sans, partly changed; the font is renamed | [DejaVu Fonts](https://dejavu-fonts.github.io/). Copyright 2003 Bitstream, Inc. DejaVu changes are in the public domain | Bitstream Vera licence, full text in `src/data/DEJAVU-LICENSE.txt` |

`scripts/build-tex-bundle.mjs` lists the files in `texmf.bin` and builds it. `scripts/build-cjk-bundle.mjs` does the same for `cjk.bin`.

**Sources and licence texts:** the [tex-sources branch](https://github.com/Zwl20085/ieee-paper-editor/tree/tex-sources) holds the complete source of the engine, the sources and documentation of every TeX package and font in `texmf.bin`, and the full licence texts. Anyone who shares the built app should share these too, or link to them. `scripts/tex-sources.mjs` builds the archive; run it again when the bundle changes.

## JavaScript libraries

| Part | Licence |
| --- | --- |
| ProseMirror, KaTeX (with its fonts), MathLive (with its fonts), svg2pdf.js, jsPDF, UTIF.js | MIT |
| JSZip | MIT, chosen from MIT or GPL-3.0 |
| DOMPurify | Apache-2.0, chosen from Apache-2.0 or MPL-2.0 |
| PDF.js, emf-converter | Apache-2.0 |
| Lucide icons, some from Feather | ISC and MIT |
| nspell (spelling checker) | MIT |
| dictionary-en, dictionary-en-gb (English word lists from [SCOWL](http://wordlist.sourceforge.net) and Hunspell) | MIT and BSD |

Smaller libraries that these bring in are listed in the notices file.

## Installable version

| Part | Licence |
| --- | --- |
| Electron, electron-updater | MIT |
| Chromium, inside Electron | BSD-3-Clause and others, listed in `LICENSES.chromium.html` beside the installed app |

## Logo

The mark was drawn for this project. The name is set in [Source Serif 4](https://github.com/adobe-fonts/source-serif) (OFL-1.1) and converted to outlines, so no font file is included.

## Names

IEEE, Microsoft, Word, Excel, PowerPoint and Visio are trademarks of their owners. This project is not affiliated with or endorsed by any of them. It contains no IEEE template file, no journal logo and no Microsoft artwork.
