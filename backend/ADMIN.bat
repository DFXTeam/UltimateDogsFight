@echo off
title Ultimate Dogs Fight - Admin (titulos y usuarios)
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"

echo.
echo  Comandos disponibles (pega el comando y Enter):
echo   node admin.js list                      ver usuarios y titulos
echo   node admin.js titles                    ver ids de titulos/banners validos
echo   node admin.js grant Usuario developer   dar un titulo
echo   node admin.js grant-banner Usuario dfxbanner
echo   node admin.js revoke Usuario developer  quitar un titulo
echo   node admin.js make-admin Usuario        hacer admin a alguien
echo.
echo  Escribi tu comando aca abajo. Ejemplo:  node admin.js list
echo  (Ctrl+C o cerrar la ventana para salir)
echo.

cmd /k
