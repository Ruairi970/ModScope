Unicode true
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
File /r "${SRC}/*"
WriteUninstaller "$INSTDIR\Uninstall.exe"
CreateShortcut "$SMPROGRAMS\ModScope.lnk" "$INSTDIR\ModScope.exe"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope" "DisplayName" "ModScope"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
!include "${REMOVE}"
Delete "$SMPROGRAMS\ModScope.lnk"
DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ModScope"
Delete "$INSTDIR\Uninstall.exe"
RMDir "$INSTDIR"
SectionEnd
