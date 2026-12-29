# Round 18: very large SVG figures in the installed app

The author of the app wants to know how it copes with drawings of 20, 30 and 100 MB. `make-svg.mjs` makes made-up drawings on your computer and needs only Node: `node make-svg.mjs C:\some\empty\folder 1,20,30,100`. A third argument limits the kinds, such as `wave,photo`. The kinds are wave, photo, mesh, glyph and text.

Close other work first. These files can freeze the app or use much memory. Stop a kind after a crash or after 10 minutes, and do nothing that your user has not allowed.

For each drawing, a new paper with a few pages of text:
1. Insert > Figure with the file: seconds until the figure shows, "Not responding" or not, memory in Task Manager, any message.
2. Type two lines near the figure, scroll, undo and redo: do letters come late?
3. Wait for the PDF pane. Save, close, open again. Export to Word and to PDF. Times and file sizes. Does Word open the file and show the picture?
4. With the backup file on, type again: how large does it get?

Order: 20 MB of each kind, then 30, and 100 last. If a kind already takes minutes at 20 MB, leave out the larger ones.

If the app gives you a console, `page-watch.js` measures how long the window stands still: paste it, `svgStart()` before a step and `svgStop('wave 20')` after it. Otherwise use a watch. It sends nothing anywhere.
