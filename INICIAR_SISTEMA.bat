@echo off
chcp 65001 >nul
title SmartDocs - Organizador de Comprovantes SAPORE
echo =======================================================
echo   SMARTDOCS - ORGANIZADOR DE COMPROVANTES SAPORE
echo =======================================================
echo.

cd /d "%~dp0"

:: 1. Verifica se existe o node.exe portatil dentro da pasta runtime\
if exist "%~dp0runtime\node.exe" (
    echo [OK] Usando motor Node.js portatil incluso na pasta...
    set "PATH=%~dp0runtime;%PATH%"
    goto :RUN_SERVER
)

:: 2. Verifica se o Node ja esta instalado no Windows da maquina
where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo [OK] Node.js detectado no sistema...
    goto :RUN_SERVER
)

:: 3. Se nao tiver Node instalado nem na pasta runtime, baixa o Node portatil automaticamente (sem precisar de admin)
echo [AVISO] Node.js nao encontrado nesta maquina.
echo Baixando motor portatil automaticamente (nao requer instalacao nem permissao de administrador)...
mkdir "%~dp0runtime_tmp" 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ProgressPreference = 'SilentlyContinue'; " ^
  "$url = 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip'; " ^
  "Invoke-WebRequest -Uri $url -OutFile '%~dp0runtime_tmp\node.zip'; " ^
  "Expand-Archive -Path '%~dp0runtime_tmp\node.zip' -DestinationPath '%~dp0runtime_tmp' -Force; " ^
  "Move-Item -Path '%~dp0runtime_tmp\node-v22.14.0-win-x64' -Destination '%~dp0runtime' -Force; " ^
  "Remove-Item -Path '%~dp0runtime_tmp' -Recurse -Force"

if exist "%~dp0runtime\node.exe" (
    echo [OK] Motor portatil configurado com sucesso!
    set "PATH=%~dp0runtime;%PATH%"
) else (
    echo [ERRO] Nao foi possivel baixar o motor automaticamente.
    pause
    exit /b 1
)

:RUN_SERVER
echo.
echo Iniciando SmartDocs na porta 4000...
start "" http://localhost:4000
cd "%~dp0server"
node --import tsx src/index.ts
pause
