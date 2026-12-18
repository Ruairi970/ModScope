Unicode true
RequestExecutionLevel user
Name "ModScope Collector"
OutFile "${OUT}/ModScopeCollector.exe"
SetCompressor zlib
ShowInstDetails nevershow
AutoCloseWindow true
Page instfiles
Section
InitPluginsDir
SetOutPath "$PLUGINSDIR\Collector"
File /r "${ROOT}/Collector/*"
HideWindow
ExecWait '"$PLUGINSDIR\Collector\ModScopeCollector.exe"'
IfErrors 0 done
MessageBox MB_OK "Unable to start the collector. Try the portable ZIP."
done:
SetOutPath "$TEMP"
SectionEnd
