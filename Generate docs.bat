@echo off
rem Double-click to regenerate the Doxygen docs (docs\html\index.html) and open them in the browser.
rem Runs HTML Utility Files\doxygen\docs.ps1, which finds the portable Node and Doxygen in .tools\.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "HTML Utility Files\doxygen\docs.ps1"
if errorlevel 1 (
  echo.
  echo Generating the docs failed. See the messages above.
  pause
  exit /b 1
)
start "" "docs\html\index.html"
