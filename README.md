# Sources of the LaTeX engine and TeX files

TexPaper ships a LaTeX engine and a set of TeX files and fonts. This branch holds their sources, as their licences ask. The editor's own source is on the `main` branch, and this branch must not be merged into it.

| File | What it is |
| --- | --- |
| `swiftlatex-v20022022.tar.gz` | The complete, unmodified source of SwiftLaTeX v20022022 as published on GitHub. The engine in `public/tex` is its release build |
| `tex-sources-2023.tar.xz` | Sources, documentation and installed files of every TeX package and font in `public/tex/texmf.bin`, unmodified, from the TeX Live 2023 source archives of Ubuntu 24.04 |
| `licences/` | Full texts of the licences |

`scripts/tex-sources.mjs` on `main` makes the TeX archive, and `scripts/build-tex-bundle.mjs` makes `texmf.bin` from TeX Live. That script also changes the Tempora Greek metrics and encoding: two letter slots hold the plain theta and kappa.
