# TexPaper for AI agents and scripts

TexPaper comes with one command, `texpaper`, that reads, changes, checks and exports papers. The same operations are offered to AI agents over the Model Context Protocol (MCP). Both work on `.texpaper` files on your computer, and no window has to be open.

## Connect an agent

In the installed app, choose **File > Connect an AI agent…**. It shows the exact line for Claude Code, the settings for Claude Desktop, Cursor and other MCP clients, and the path of the command, each with a Copy button.

From the code, run `npm install && npm run build`, and use `node dist-cli/texpaper.mjs` for the command. For Claude Code:

```bash
claude mcp add --scope user --transport stdio texpaper -- node /path/to/ieee-paper-editor/dist-cli/texpaper.mjs mcp
```

## How it behaves

- **Edits are tracked changes.** They carry the name of the agent, and you accept or reject them in Review. Every edit is checked before it is saved: accepting it must give the text that was asked for, and rejecting it the old text. `--no-track` turns recording off. Changes of format, such as a figure's width, and added references are not recorded.
- **It works on the saved file.** An agent does not see what you have not saved, so save before you ask for something. When the file changes, the open app shows the new version, and one `Ctrl+Z` takes it back. Unsaved words of yours stay, and the changes of the file come in beside them. Only when both changed the same block does the app ask which version to keep.
- **Text goes in and out as LaTeX.** `read` shows each block with a handle such as `[3fa9c1]`, and the other commands take that handle. It is made from the content, so it stays valid while other places change. Once the block itself has changed, the old handle is refused, and an agent cannot overwrite words it has not seen.
- **Several agents can work on one paper.** Changes to a file are made one after the other, so none is lost.
- **Mistakes are refused with a reason**, such as a lone `%` or `$`, a brace that is not closed, a label that is used twice, or the deletion of a reference that is still cited.
- **Your papers stay on your computer.** An agent, however, sends what it reads to the company that runs it.

## Commands

| Command | Does |
| --- | --- |
| `outline` | Title, journal, sections with handles and word counts, totals |
| `read` | The paper, or a section or block, as LaTeX or plain text |
| `search` | Finds words |
| `replace` | Changes some words |
| `edit` | Replaces one block |
| `insert`, `delete` | Adds or removes blocks |
| `add-references` | Adds BibTeX or RIS entries |
| `add-figure` | Adds a figure from picture files |
| `setup` | Journal, page header, paper size |
| `changes`, `resolve-changes` | Lists, accepts or rejects tracked changes |
| `check` | Builds the paper with LaTeX and reports errors, pages, journal rules and points of style |
| `export` | PDF, Word, LaTeX project or plain text |
| `new`, `import` | A new paper, or one from `.tex` or `.zip` |
| `mcp` | Serves all of these to an agent |

`texpaper help <command>` lists the options. An example:

```bash
texpaper outline paper.texpaper
texpaper read paper.texpaper --section II
texpaper replace paper.texpaper --find 'ten percent' --with '10\%' --author "My script"
texpaper check paper.texpaper
texpaper export paper.texpaper paper.pdf
```

A command that fails writes the reason to standard error and ends with code 1.

## Limits

- `.docx` files cannot be read. Import works from LaTeX.
- Word files, and SVG, EMF, WMF and TIFF pictures, are made by the app in a hidden window. Run from the code, they need `npm install` in `desktop/` as well.
- PDF, Word and LaTeX output is the same as from the buttons in the app.
