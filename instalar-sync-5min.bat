@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Instalando tarefa agendada silenciosa a cada 5 minutos (EnelRJ-Monitor-Sync-5min)...
schtasks /Create /F /SC MINUTE /MO 5 /TN "EnelRJ-Monitor-Sync-5min" /TR "wscript.exe \"%~dp0scripts\run-sync-hidden.vbs\""
if errorlevel 1 (
  echo [ERRO] Nao foi possivel criar a tarefa agendada.
) else (
  echo [OK] Sincronizacao automatica a cada 5 minutos ativada!
  echo Executando primeira sincronizacao agora...
  wscript.exe "%~dp0scripts\run-sync-hidden.vbs"
)
pause
