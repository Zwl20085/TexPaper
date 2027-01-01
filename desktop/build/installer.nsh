; Quotes around the program, so a double-click works when the Windows user name has a space in it.
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\TexPaper paper\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\TexPaper backup\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\TexPaper history\shell\open\command" "" '"$appExe" "%1"'
  ; New > TexPaper paper, in the menu of the right mouse button on the desktop and in folders. Windows copies this file.
  WriteRegStr SHELL_CONTEXT "Software\Classes\.texpaper\ShellNew" "FileName" "$INSTDIR\templates\new.texpaper"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
; An update runs the uninstaller too, and must not lose these.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey SHELL_CONTEXT "Software\Classes\.texpaper\ShellNew"
    !insertmacro DROP_EXT "texpaper" "TexPaper paper"
    !insertmacro DROP_EXT "paperbackup" "TexPaper backup"
    !insertmacro DROP_EXT "texhistory" "TexPaper history"
    RMDir /r "$LOCALAPPDATA\texpaper-updater"
  ${endif}
!macroend
!macro DROP_EXT EXT CLASS
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${if} $R0 == "${CLASS}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\.${EXT}"
  ${endif}
!macroend
