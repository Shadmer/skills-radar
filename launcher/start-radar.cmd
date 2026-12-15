@echo off
setlocal

set "LAUNCHER_DIR=%~dp0"
set "NODE_EXE="
if exist "%LAUNCHER_DIR%..\runtime\node.exe" set "NODE_EXE=%LAUNCHER_DIR%..\runtime\node.exe"

for /f "delims=" %%I in ('where node.exe 2^>nul') do (
  if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
)
if not defined NODE_EXE (
  echo [Skills Radar] Node.js was not found in PATH or "%ProgramFiles%\nodejs\node.exe".
  exit /b 1
)

"%NODE_EXE%" "%LAUNCHER_DIR%radar-ctl.mjs" start %*
exit /b %ERRORLEVEL%
