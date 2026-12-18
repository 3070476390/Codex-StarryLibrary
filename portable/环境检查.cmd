@echo off
setlocal
start "" /wait "%~dp0Codex-StarryLibrary.exe" --check
set "result=%errorlevel%"
if "%result%"=="0" (
  echo OK - Codex, Node.js and wallpaper files found.
) else (
  echo Check failed ^(code %result%^). Check Store Codex, Node.js and the extracted files.
)
pause
exit /b %result%
