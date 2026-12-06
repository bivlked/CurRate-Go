@echo off
setlocal enabledelayedexpansion

REM ========================================
REM CurRate-Go Production Build Script
REM ========================================
REM Usage:
REM   build.bat [mode]
REM
REM Modes:
REM   dev       - Debug build (wails build -debug: symbols, DevTools)
REM   prod      - Production build (optimized)
REM
REM Examples:
REM   build.bat dev
REM   build.bat prod
REM
REM Version comes from the sources (internal/app/app.go, wails.json)
REM ========================================

REM Собираем проект из папки скрипта, откуда бы его ни запустили.
REM setlocal вернёт прежнюю папку при выходе
cd /d "%~dp0"

REM Без аргумента - prod; неизвестный режим ниже даёт ошибку, а не тихий prod
set MODE=prod
if not "%~1"=="" set MODE=%~1

echo.
echo ========================================
echo Building CurRate-Go
echo Mode: %MODE%
echo ========================================
echo.

REM Development build
if "%MODE%"=="dev" (
    echo [INFO] Building debug version...
    echo [INFO] wails build -debug: debug symbols, DevTools available
    echo.
    wails build -debug
    if errorlevel 1 (
        echo.
        echo [ERROR] Build failed.
        goto :fail
    )
    goto :check
)

REM Production build
if "%MODE%"=="prod" (
    echo [INFO] Building production version...
    echo [INFO] Optimization flags: -s -w ^(strip symbols, no debug info^)
    echo.
    wails build -clean -ldflags "-s -w"
    if errorlevel 1 (
        echo.
        echo [ERROR] Build failed.
        goto :fail
    )
    goto :check
)

REM Invalid mode
echo [ERROR] Invalid mode: %MODE%
echo [INFO] Valid modes: dev, prod
exit /b 1

:check
REM Небольшая задержка для завершения записи файла
timeout /t 1 /nobreak >nul 2>&1

REM Проверка результата
set EXE_PATH=build\bin\CurRate.exe
if exist "%EXE_PATH%" (
    echo.
    echo ========================================
    echo [SUCCESS] Build completed successfully.
    echo ========================================
    echo.
    echo File: %EXE_PATH%
    echo.
    
    REM Получение размера файла
    for %%A in ("%EXE_PATH%") do (
        set SIZE=%%~zA
        set /a SIZE_MB=!SIZE!/1024/1024
        set /a SIZE_KB=!SIZE!/1024
    )
    
    echo Size: !SIZE_MB! MB ^(!SIZE_KB! KB^)
    echo.
    
    REM Детальная информация о файле
    dir "%EXE_PATH%"
    echo.
    
    echo [INFO] Build output location: %EXE_PATH%
    echo [INFO] You can now distribute this file to users.
    echo.
    exit /b 0
) else (
    echo.
    echo ========================================
    echo [ERROR] Build failed - executable not found!
    echo ========================================
    echo.
    echo [INFO] Expected file: %EXE_PATH%
    echo [INFO] Check the build output above for errors.
    exit /b 1
)

REM exit /b внутри блока ( ... ) не прерывает его остаток: следующий за ним
REM goto :check увёл бы в ветку успеха с кодом 0. Из блока выходим через goto
:fail
exit /b 1

endlocal

