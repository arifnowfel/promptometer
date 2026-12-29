; Runs KeepSettingsOnUpgrade, in installer-english.nsh, when the window opens.
!define MUI_CUSTOMFUNCTION_GUIINIT KeepSettingsOnUpgrade

; Removes what Tauri leaves behind, and the saved history only if the person asked for that.
; Without that box ticked the history is kept, so say where it is.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\${BUNDLEID}"
    DeleteRegKey HKCU "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUKEY}"
    ${If} $DeleteAppDataCheckboxState = 1
      ; Only our own files, in case the folder holds anything else
      Delete "$APPDATA\ai-usage-dashboard\history.db*"
      Delete "$APPDATA\ai-usage-dashboard\settings.json*"
      Delete "$APPDATA\ai-usage-dashboard\ccusage-config-*.json"
      RMDir "$APPDATA\ai-usage-dashboard"
    ${EndIf}
    ${If} ${FileExists} "$APPDATA\ai-usage-dashboard\*.*"
      DetailPrint "Your usage history is still in $APPDATA\ai-usage-dashboard"
      ${If} $PassiveMode <> 1
        ${If} $DeleteAppDataCheckboxState = 1
          MessageBox MB_OK|MB_ICONEXCLAMATION "Promptometer was removed, but some of its saved files could not be deleted. Close the web version if it is open, then delete this folder:$\r$\n$\r$\n$APPDATA\ai-usage-dashboard" /SD IDOK
        ${Else}
          MessageBox MB_OK|MB_ICONINFORMATION "Promptometer was removed. Your saved usage history was kept, in case you install it again:$\r$\n$\r$\n$APPDATA\ai-usage-dashboard$\r$\n$\r$\nDelete that folder if you no longer want it." /SD IDOK
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
