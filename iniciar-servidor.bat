@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODE_BIN="
where node >nul 2>nul && set "NODE_BIN=node"
if "%NODE_BIN%"=="" if exist "%APPDATA%\fnm\aliases\default\node.exe" set "NODE_BIN=%APPDATA%\fnm\aliases\default\node.exe"
if "%NODE_BIN%"=="" (
  for /d %%D in ("%APPDATA%\fnm\node-versions\v*") do (
    if exist "%%D\installation\node.exe" set "NODE_BIN=%%D\installation\node.exe"
  )
)

if "%NODE_BIN%"=="" (
  echo [ERRO] Node.js nao encontrado. Instale o Node.js 22+ ou ative o fnm.
  pause
  exit /b 1
)

echo Iniciando Enel RJ Monitor com: %NODE_BIN%
"%NODE_BIN%" server.mjs
pause
