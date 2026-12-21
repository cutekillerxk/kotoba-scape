@echo off
cd /d "%~dp0"
node scripts/media/cli.mjs studio --open
if errorlevel 1 pause
