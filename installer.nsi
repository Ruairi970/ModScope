Unicode true
!include "FileFunc.nsh"
RequestExecutionLevel user
Name "ModScope"
OutFile "${OUT}/ModScope-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\ModScope"
SetCompressor zlib
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Section
SetOutPath "$INSTDIR"
; An update starts while the old ModScope is closing. Wait (up to 2 minutes)
; for it to exit so its files can be replaced, then drop the old app code. If it
; is still running, stop without changing anything: the old copy keeps working.
StrCpy $0 0
wait:
IfFileExists "$INSTDIR\ModScope.exe" 0 copy
ClearErrors
FileOpen $1 "$INSTDIR\ModScope.exe" a
IfErrors 0 free
IntOp $0 $0 + 1
IntCmp $0 240 busy
Sleep 500
Goto wait
busy:
MessageBox MB_OK|MB_ICONEXCLAMATION "ModScope is still running, so it was not updated. Close it and run the installer again." /SD IDOK
Abort
free:
FileClose $1
copy:
RMDir /r "$INSTDIR\resources\app"
; Older builds shipped every locale pack; only English ones are installed now.
RMDir /r "$INSTDIR\locales"
File /r "${SRC}/*"
WriteUninstaller "$INSTDIR\Uninstall.exe"
CreateShortcut "$SMPROGRAMS\ModScope.lnk" "$INSTDIR\ModScope.exe"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope" "DisplayName" "ModScope"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope" "UninstallString" '"$INSTDIR\Uninstall.exe"'
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope" "DisplayVersion" "${VERSION}"
; The in-app updater passes /RELAUNCH so ModScope reopens after a silent install.
${GetParameters} $2
ClearErrors
${GetOptions} $2 "/RELAUNCH" $3
IfErrors +2
Exec '"$INSTDIR\ModScope.exe"'
SectionEnd
Section "Uninstall"
!include "${REMOVE}"
Delete "$SMPROGRAMS\ModScope.lnk"
DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope"
Delete "$INSTDIR\Uninstall.exe"
RMDir "$INSTDIR"
SectionEnd
