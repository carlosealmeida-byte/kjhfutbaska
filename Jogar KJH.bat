@echo off
rem KJH FUT BASKA - inicia o jogo no Windows com dois cliques.
rem 1) Se o jogo ja estiver aberto, so abre o navegador.
rem 2) Usa o Node.js do computador (versao 20 ou mais nova). Se nao tiver, baixa uma copia
rem    portatil do site oficial (nodejs.org) para a pasta .runtime, confere o SHA-256 e usa ela.
rem    Nada e instalado no Windows.
rem 3) Na primeira vez, instala as dependencias (npm install).
rem 4) Liga o servidor e abre http://localhost:7777 quando ele estiver pronto.
rem Para fechar o jogo: feche esta janela (ou Ctrl+C). O progresso fica salvo.
setlocal
cd /d "%~dp0"
title KJH FUT BASKA
if "%PORT%"=="" set "PORT=7777"
set "URL=http://localhost:%PORT%"

powershell -NoProfile -Command "try{Invoke-WebRequest '%URL%/api/health' -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0}catch{exit 1}" >nul 2>nul
if not errorlevel 1 goto :ja_aberto

rem ---------------------------------------------------------------- Node.js
if exist ".runtime\node\node.exe" goto :node_portatil
where node >nul 2>nul
if errorlevel 1 goto :baixar_node
node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)"
if errorlevel 1 goto :baixar_node
goto :deps

:baixar_node
echo.
echo Node.js 20+ nao encontrado. Baixando uma copia portatil do site oficial (nodejs.org)...
echo Isso acontece so uma vez e fica na pasta .runtime (nada e instalado no Windows).
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {'arm64'} else {'x64'}; $base='https://nodejs.org/dist/latest-v22.x/'; $sums=(Invoke-WebRequest ($base+'SHASUMS256.txt') -UseBasicParsing).Content; if ($sums -is [byte[]]) { $sums=[Text.Encoding]::ASCII.GetString($sums) }; $m=[regex]::Match($sums, '([0-9a-f]{64})\s+(node-v[0-9.]+-win-'+$arch+'\.zip)'); if (-not $m.Success) { throw 'Versao do Node nao encontrada' }; $name=$m.Groups[2].Value; $zip=Join-Path $env:TEMP $name; Write-Host ('Baixando ' + $name + ' ...'); Invoke-WebRequest ($base+$name) -OutFile $zip -UseBasicParsing; if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $m.Groups[1].Value) { throw 'Arquivo baixado nao confere (SHA-256)' }; New-Item -ItemType Directory -Force '.runtime' | Out-Null; Expand-Archive $zip -DestinationPath '.runtime' -Force; if (Test-Path '.runtime\node') { Remove-Item '.runtime\node' -Recurse -Force }; Rename-Item (Join-Path '.runtime' ($name -replace '\.zip$','')) 'node'; Remove-Item $zip; Write-Host 'Node.js pronto.'"
if errorlevel 1 goto :erro_node

:node_portatil
set "PATH=%~dp0.runtime\node;%PATH%"

rem ---------------------------------------------------------------- dependencias
:deps
if exist "node_modules\sql.js\package.json" goto :iniciar
echo.
echo Primeira vez: instalando as dependencias (precisa de internet, leva alguns minutos)...
call npm install --no-audit --no-fund
if errorlevel 1 goto :erro_npm

rem ---------------------------------------------------------------- jogo
:iniciar
if not exist "minhas-cartas\basquete" mkdir "minhas-cartas\basquete" >nul 2>nul
if not exist "minhas-cartas\futebol" mkdir "minhas-cartas\futebol" >nul 2>nul
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 120; $i++) { try { Invoke-WebRequest '%URL%/api/health' -UseBasicParsing -TimeoutSec 1 | Out-Null; Start-Process '%URL%'; break } catch { Start-Sleep -Milliseconds 700 } }"
echo.
echo ==============================================================
echo   KJH FUT BASKA rodando em %URL%
echo   O navegador abre sozinho quando o jogo estiver pronto.
echo   Para fechar o jogo, feche esta janela. O progresso fica salvo.
echo ==============================================================
echo.
node server\index.js
if errorlevel 1 goto :erro_servidor
goto :fim

:ja_aberto
echo O jogo ja esta aberto. Abrindo o navegador...
start "" "%URL%"
goto :fim

:erro_node
echo.
echo Nao consegui baixar o Node.js. Verifique a internet ou instale o Node.js 22 em https://nodejs.org
goto :pausa
:erro_npm
echo.
echo A instalacao das dependencias falhou. Verifique a internet e rode este arquivo de novo.
goto :pausa
:erro_servidor
echo.
echo O servidor parou com erro (veja a mensagem acima).
echo Se a porta %PORT% estiver ocupada por outro programa, feche-o ou rode: set PORT=7788 e depois este arquivo.
goto :pausa
:pausa
pause
:fim
endlocal
