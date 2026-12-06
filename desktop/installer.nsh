!macro customInit
  ; 静默升级时沿用当前游戏 exe 所在目录，避免自定义安装盘被重置到默认 Programs 目录。
  ${If} ${Silent}
    ReadEnvStr $0 "XINGFULI_INSTALL_DIR"
    ${If} $0 != ""
      StrCpy $INSTDIR $0
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
  CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}"
  FileOpen $0 "$APPDATA\${APP_PACKAGE_NAME}\force-fullscreen-on-next-launch" w
  FileWrite $0 "1"
  FileClose $0
!macroend
