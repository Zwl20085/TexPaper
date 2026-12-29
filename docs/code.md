# Where things are

TexPaper is one page. The paper is a ProseMirror document; LaTeX, PDF and Word are made from it.

| Folder | Holds |
| --- | --- |
| `src/main.ts` | Starts the page |
| `src/app/` | The window: each file is one job of it, such as opening papers, figures or the menu of the right mouse button. The first line of a file says which |
| `src/app/tabs/` | One file for each tab of the ribbon |
| `src/ui/` | Dialogs, menus, the ribbon as a part, the File screen. |
| `src/editor/` | What ProseMirror does with keys, mouse and clipboard, and how the paper looks while typing |
| `src/pages/` | The LaTeX engine and the finished pages, with editing on them |
| `src/files/` | The store of the browser, files, backup, pictures, the installed app |
| `src/import/` | Reading BibTeX, RIS, lists of references and Office equations |
| `src/latex/`, `src/docx/` | Reading and writing LaTeX, writing Word |
| `src/model/` | The paper itself: schema, numbering, page setup, figures, tables, books, journals, Track Changes |
| `src/agent/` | The command `texpaper` and its page `job.html` |
| `src/data/` | Fonts and word lists |

`desktop/` is the installed app, `public/tex/` the LaTeX engine with its files, `tests/` the tests (see [tests/README.md](../tests/README.md)).

## Rules that keep it working

- **State.** `src/app/state.ts` holds the open paper. A value that several files change is in `app` there. Any other value is a `let` in the one file that changes it.
- **Loading.** The files of `src/app/` use each other in circles. That is fine inside functions. While a file loads, it may only use functions, `state.ts` and `frame.ts`. `tests/loading.test.ts` checks this.
- **Order.** The plugins in `newState` and the steps in `dispatchTransaction` (`src/app/editor.ts`) stand in an order that matters.
- **Names people's papers depend on.** Do not rename the databases, the keys in `localStorage` or the attributes in `src/model/schema.ts`.
- **Layout of the text.** `npm run format` sets it. Run it before a commit.
- **Same source, same output.** A change of structure must leave PDF and Word files the same, byte for byte.
