; Quotes around the program, so a double-click works when the Windows user name has a space in it.
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\TexPaper paper\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\TexPaper backup\shell\open\command" "" '"$appExe" "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
