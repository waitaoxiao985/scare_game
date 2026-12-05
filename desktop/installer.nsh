!macro customInstall
  CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}"
  FileOpen $0 "$APPDATA\${APP_PACKAGE_NAME}\force-fullscreen-on-next-launch" w
  FileWrite $0 "1"
  FileClose $0
!macroend
