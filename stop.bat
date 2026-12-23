@echo off
setlocal
cd /d "%~dp0"
if exist "target\release\PopleafStudio.exe" "target\release\PopleafStudio.exe" --quit
