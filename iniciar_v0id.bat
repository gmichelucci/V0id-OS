@echo off
setlocal
title V0id OS - Sovereign Autonomous Developer Desktop
cd /d "%~dp0ui-launcher"

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
    if exist "%USERPROFILE%\.local\node\node.exe" set "NODE_EXE=%USERPROFILE%\.local\node\node.exe"
)

set "BROWSER_APP="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER_APP=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER_APP=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER_APP=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER_APP=%LocalAppData%\Google\Chrome\Application\chrome.exe"

rem Se a porta 3000 ja estiver ativa, apenas abre a janela do app
netstat -ano | findstr /R ":3000  *.*LISTENING" >nul
if not errorlevel 1 goto :open_now

echo =========================================================================
echo   V0ID OS - INICIANDO APLICATIVO DESKTOP...
echo   URL: http://localhost:3000
echo =========================================================================

rem Aguarda a porta 3000 ficar pronta antes de abrir a janela (sem timeout /t nem aspas quebradas)
start "" /b powershell.exe -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){ try{ $t=New-Object Net.Sockets.TcpClient; $t.Connect('127.0.0.1',3000); $t.Close(); break }catch{}; Start-Sleep -Milliseconds 500 }; $b=$env:BROWSER_APP; if($b -and (Test-Path $b)){ Start-Process -FilePath $b -ArgumentList '--app=http://localhost:3000' } else { Start-Process 'http://localhost:3000' }"

set "NEXT_MODE=start"
if /i "%~1"=="--dev" set "NEXT_MODE=dev"
if not exist ".next\BUILD_ID" set "NEXT_MODE=dev"

echo   Modo: next %NEXT_MODE%
"%NODE_EXE%" node_modules\next\dist\bin\next %NEXT_MODE% -H 127.0.0.1 -p 3000
exit /b %errorlevel%

:open_now
echo V0id OS ja esta rodando na porta 3000. Abrindo janela...
if not defined BROWSER_APP goto :open_default
start "" "%BROWSER_APP%" --app=http://localhost:3000
exit /b 0

:open_default
start "" http://localhost:3000
exit /b 0
