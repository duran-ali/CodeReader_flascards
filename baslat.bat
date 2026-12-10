@echo off
chcp 65001 >nul
cd /d "%~dp0"
title CodeReader Studio

echo ==================================================
echo   CodeReader Studio Baslatiliyor...
echo ==================================================
echo.

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    node "%~dp0scripts\dev-server.mjs" --open
    if %ERRORLEVEL% NEQ 0 (
        echo.
        echo [HATA] Sunucu calistirilirken bir sorun olustu.
        pause
    )
    exit /b %ERRORLEVEL%
)

where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo Node.js bulunamadi, Python yerel sunucusu kullaniliyor...
    echo Tarayici aciliyor: http://127.0.0.1:4173
    start "" "http://127.0.0.1:4173"
    python -m http.server 4173 --bind 127.0.0.1
    if %ERRORLEVEL% NEQ 0 (
        echo.
        echo [HATA] Python sunucusu baslatilamadi.
        pause
    )
    exit /b %ERRORLEVEL%
)

echo [HATA] Bu uygulamayi calistirmak icin Node.js veya Python kurulu olmalidir.
echo Node.js indirmek icin: https://nodejs.org/
pause
exit /b 1
