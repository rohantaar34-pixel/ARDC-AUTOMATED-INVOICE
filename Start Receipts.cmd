@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0ARDC Receipts.exe" (
  start "" "%~dp0ARDC Receipts.exe"
  exit /b
)
title ARDC Receipts
node server.js --open
if errorlevel 1 (
  echo The receipt service could not start. Check the message above.
  pause
)
