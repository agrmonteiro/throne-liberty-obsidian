; uninstall-cleanup.nsh
; Custom installer pages (dependencies links) & uninstall app data cleanup

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Tier2 Command Lab"
  !define MUI_WELCOMEPAGE_TEXT "Este assistente instalará o Tier2 Command Lab no seu computador.$\r$\n$\r$\nPara usar o Overlay de combate ao vivo e a Sincronização da Conta (Login), instale as dependências abaixo:$\r$\n- Python 64 bits: https://www.python.org/downloads/windows/$\r$\n- Npcap (marcar Loopback): https://npcap.com/#download$\r$\n$\r$\nNa tela final você poderá abrir esses links diretamente no navegador.$\r$\n$\r$\nClique em Avançar para continuar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !endif

  Function OpenDependenciesLinks
    ${StdUtils.ExecShellAsUser} $0 "https://www.python.org/downloads/windows/" "open" ""
    ${StdUtils.ExecShellAsUser} $0 "https://npcap.com/#download" "open" ""
  FunctionEnd

  !define MUI_FINISHPAGE_TEXT "O Tier2 Command Lab foi instalado com sucesso.$\r$\n$\r$\nDependências para o Overlay ao vivo e Sincronização da Conta:$\r$\n- Python 64 bits: https://www.python.org/downloads/windows/$\r$\n- Npcap (com Loopback): https://npcap.com/#download"
  !define MUI_FINISHPAGE_SHOWREADME ""
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Abrir links das dependências no navegador (Python 64 bits e Npcap)"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "OpenDependenciesLinks"
  !define MUI_FINISHPAGE_LINK "Guia de instalação e links das dependências (GitHub Release)"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/agrmonteiro/tier2-command-lab-releases/releases/latest"
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnInstall
  ; Em atualizacao (isUpdated) nunca pergunta nem remove dados do usuario
  ${ifNot} ${isUpdated}
  ; Ask user if they want to remove app data (AppData\Roaming)
  MessageBox MB_YESNO|MB_ICONQUESTION \
    "Deseja remover todos os dados do app (builds salvas, configurações)?$\nEsta ação é irreversível." \
    IDNO skip_appdata

  ; Remove AppData\Roaming\Tier2 Command Lab
  RMDir /r "$APPDATA\Tier2 Command Lab"

  skip_appdata:

  ; Ask user if they want to remove local app storage (cache/logs)
  MessageBox MB_YESNO|MB_ICONQUESTION \
    "Deseja remover o cache local do Tier2 Command Lab?$\nVocê pode manter para agilizar uma reinstalação futura." \
    IDNO skip_localdata

  ; Remove local app storage
  RMDir /r "$LOCALAPPDATA\Tier2 Command Lab"
  ; Remove auto-updater cache
  RMDir /r "$LOCALAPPDATA\throne-liberty-updater"

  skip_localdata:
  ${endIf}
!macroend
