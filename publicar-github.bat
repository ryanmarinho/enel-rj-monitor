@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==============================================================
echo   Publicar Monitor Enel RJ no GitHub Pages (Coleta a cada 5min)
echo ==============================================================
echo.
echo Passo 1: Autenticando GitHub CLI com permissao para criar repositorio e workflows...
echo (Se abrir o navegador, basta confirmar o login na sua conta GitHub.)
echo.
gh auth login -h github.com -p https -w -s repo,workflow
if errorlevel 1 (
  echo [ERRO] Falha na autenticacao do GitHub.
  pause
  exit /b 1
)

echo.
echo Passo 2: Criando repositorio publico enel-rj-monitor e enviando codigo...
gh repo create enel-rj-monitor --public --source=. --remote=origin --push --description "Painel interativo em tempo real de monitoramento de energia da Enel RJ (atualizado a cada 5 min) - PC e Android PWA"
if errorlevel 1 (
  echo Repositorio ja pode existir; configurando remote e enviando main...
  for /f "delims=" %%U in ('gh api user --jq .login') do set "GH_USER=%%U"
  git remote remove origin 2>nul
  git remote add origin "https://github.com/%GH_USER%/enel-rj-monitor.git"
  git push -u origin main
)

for /f "delims=" %%U in ('gh api user --jq .login') do set "GH_USER=%%U"
echo.
echo Passo 3: Ativando GitHub Pages (via GitHub Actions)...
gh api --method POST "repos/%GH_USER%/enel-rj-monitor/pages" -f build_type=workflow 2>nul

echo.
echo Passo 4: Disparando primeira coleta de dados e deploy do site...
gh workflow run collect-enel.yml
gh workflow run deploy-pages.yml

echo.
echo ==============================================================
echo   PRONTO! Em ~1 minuto seu painel estara no ar em:
echo   https://%GH_USER%.github.io/enel-rj-monitor/
echo ==============================================================
echo.
pause
