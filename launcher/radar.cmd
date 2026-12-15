@echo off
setlocal
set "NODE_EXE=node.exe"
if exist "%~dp0..\runtime\node.exe" set "NODE_EXE=%~dp0..\runtime\node.exe"
"%NODE_EXE%" "%~dp0..\dist\server\server\cli.js" %*
exit /b %ERRORLEVEL%
