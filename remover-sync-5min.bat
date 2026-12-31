@echo off
chcp 65001 >nul
schtasks /Delete /F /TN "EnelRJ-Monitor-Sync-5min"
pause
