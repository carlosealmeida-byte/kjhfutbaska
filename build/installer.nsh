; Fase 12: atalho extra criado pelo instalador (electron-builder inclui este arquivo no NSIS).
; "Hospedar para amigos" abre o jogo com o servidor aberto na rede local (argumento --hospedar).
; Os dados do jogador ficam em %APPDATA%\Draft Rivals (ou na pasta antiga %APPDATA%\KJH FUT BASKA,
; que continua sendo usada por quem já jogava) e não são apagados ao desinstalar.

!macro customInstall
  ; atalhos com o nome antigo do jogo (instalações anteriores)
  Delete "$DESKTOP\Hospedar para amigos (KJH).lnk"
  Delete "$SMPROGRAMS\Hospedar para amigos (KJH).lnk"
  Delete "$DESKTOP\KJH FUT BASKA.lnk"
  Delete "$SMPROGRAMS\KJH FUT BASKA.lnk"
  CreateShortCut "$DESKTOP\Hospedar para amigos (Draft Rivals).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--hospedar" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$SMPROGRAMS\Hospedar para amigos (Draft Rivals).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--hospedar" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  ; ícone novo (logo B): o Windows guarda o ícone antigo do atalho em cache; avisa para redesenhar
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  Delete "$DESKTOP\Hospedar para amigos (Draft Rivals).lnk"
  Delete "$SMPROGRAMS\Hospedar para amigos (Draft Rivals).lnk"
  Delete "$DESKTOP\Hospedar para amigos (KJH).lnk"
  Delete "$SMPROGRAMS\Hospedar para amigos (KJH).lnk"
!macroend
