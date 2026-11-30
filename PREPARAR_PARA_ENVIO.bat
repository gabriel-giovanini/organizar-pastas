@echo off
chcp 65001 >nul
title Gerar Pasta Pronta Para Envio
echo =======================================================
echo   CRIANDO PASTA PRONTA PARA ENVIAR (SMARTDOCS_PORTATIL)
echo =======================================================
echo.

cd /d "%~dp0"
set "DEST=%~dp0SMARTDOCS_PORTATIL"

echo [1/4] Preparando estrutura em "%DEST%"...
if exist "%DEST%" rmdir /s /q "%DEST%"
mkdir "%DEST%\runtime"
mkdir "%DEST%\server"
mkdir "%DEST%\web\dist"

echo [2/4] Copiando motor Node.js portatil...
for /f "delims=" %%i in ('where node') do (
    copy /Y "%%i" "%DEST%\runtime\node.exe" >nul
    goto :AFTER_NODE
)
:AFTER_NODE

echo [3/4] Copiando servidor e bibliotecas (server + node_modules)...
robocopy "%~dp0server\src" "%DEST%\server\src" /E /NFL /NDL /NJH /NJS >nul
robocopy "%~dp0server\node_modules" "%DEST%\server\node_modules" /E /NFL /NDL /NJH /NJS >nul
copy /Y "%~dp0server\package.json" "%DEST%\server\" >nul
copy /Y "%~dp0server\tsconfig.json" "%DEST%\server\" >nul

echo [4/4] Copiando interface compilada (web\dist) e atalho de inicializacao...
robocopy "%~dp0web\dist" "%DEST%\web\dist" /E /NFL /NDL /NJH /NJS >nul
copy /Y "%~dp0package.json" "%DEST%\" >nul
copy /Y "%~dp0INICIAR_SISTEMA.bat" "%DEST%\" >nul

echo.
echo =======================================================
echo   PRONTO! Pasta criada em:
echo   %DEST%
echo =======================================================
echo Agora basta clicar com o botao direito na pasta "SMARTDOCS_PORTATIL",
echo escolher "Compactar para arquivo ZIP" e enviar para a pessoa!
echo.
explorer "%~dp0"
pause
