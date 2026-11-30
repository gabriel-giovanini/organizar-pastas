@echo off
chcp 65001 >nul
title SmartDocs - Link Externo Publico
echo =======================================================
echo   GERANDO LINK PUBLICO PARA ACESSO EXTERNO (PORTA 4000)
echo =======================================================
echo.
echo Certifique-se de que o sistema ja esta rodando na porta 4000.
echo Copie o link https://....lhr.life que aparecera abaixo e envie para a pessoa:
echo.
ssh -o StrictHostKeyChecking=no -R 80:localhost:4000 nokey@localhost.run
pause

