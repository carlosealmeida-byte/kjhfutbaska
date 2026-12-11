; Fase 12: atalho extra criado pelo instalador (electron-builder inclui este arquivo no NSIS).
; "Hospedar para amigos" abre o jogo com o servidor aberto na rede local (argumento --hospedar).
; Os dados do jogador ficam em %APPDATA%\KJH FUT BASKA e não são apagados ao desinstalar.

!macro customInstall
  CreateShortCut "$DESKTOP\Hospedar para amigos (KJH).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--hospedar" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$SMPROGRAMS\Hospedar para amigos (KJH).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--hospedar" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

!macro customUnInstall
  Delete "$DESKTOP\Hospedar para amigos (KJH).lnk"
  Delete "$SMPROGRAMS\Hospedar para amigos (KJH).lnk"
!macroend
