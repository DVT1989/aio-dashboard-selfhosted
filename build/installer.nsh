; The exe carries our own icon and name now (signAndEditExecutable); the shortcuts point at the same icon file.
; Recreating a shortcut drops its AppUserModelID; set it again so Windows ties the running app (taskbar, Start,
; notifications) to these shortcuts and shows "AIO Dashboard" with our icon instead of the exe's own "Electron".
!macro customInstall
  IfFileExists "$newDesktopLink" 0 +3
    CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\resources\icon.ico" 0
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  IfFileExists "$newStartMenuLink" 0 +3
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\icon.ico" 0
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
!macroend
