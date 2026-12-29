@echo off
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\TexPaper.exe" "%~dp0..\resources\app.asar\cli\texpaper.mjs" %*
