@echo off
title Ultimate Dogs Fight - Servidor de cuentas
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"
echo Iniciando servidor de cuentas (MongoDB Atlas)...
echo Deja esta ventana abierta mientras juegas. Ctrl+C para cerrarlo.
echo.
node server.js
echo.
echo El servidor se detuvo. Revisa el mensaje de arriba.
pause
