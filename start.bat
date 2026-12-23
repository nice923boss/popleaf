@echo off
setlocal
cd /d "%~dp0"
set "EXE=target\release\PopleafStudio.exe"
if not exist "%EXE%" call "%~dp0build.bat"
if not exist "%EXE%" (
  echo Popleaf is not built. See the messages above.
  pause
  exit /b 1
)
start "" "%EXE%" %*
