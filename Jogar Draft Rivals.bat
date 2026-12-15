@echo off
rem Draft Rivals - inicia o jogo no Windows com dois cliques.
rem 1) Se o jogo ja estiver aberto, so abre o navegador.
rem 2) Usa o Node.js do computador (versao 20 ou mais nova). Se nao tiver, baixa uma copia
rem    portatil do site oficial (nodejs.org) para a pasta .runtime, confere o SHA-256 e usa ela.
rem    Nada e instalado no Windows.
rem 3) Na primeira vez, instala as dependencias do jogo (npm install --omit=dev: sem o Electron, que e so do instalador).
rem 4) Liga o servidor; ele mesmo abre http://localhost:7777 no navegador quando estiver pronto.
rem 5) Se o jogo foi baixado pelo botao do GitHub (tem versao.txt), confere se ha versao nova
rem    e se atualiza sozinho. Seus dados (data, minhas-cartas) nunca sao tocados.
rem Para fechar o jogo: feche esta janela (ou Ctrl+C). O progresso fica salvo.
setlocal
cd /d "%~dp0"
title Draft Rivals
if "%PORT%"=="" set "PORT=7777"
set "URL=http://localhost:%PORT%"
set "HEALTH=http://127.0.0.1:%PORT%/api/health"

powershell -NoProfile -Command "try{Invoke-WebRequest '%HEALTH%' -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0}catch{exit 1}" >nul 2>nul
if not errorlevel 1 goto :ja_aberto

rem ---------------------------------------------------------------- atualizacao automatica
if not exist "versao.txt" goto :node
set "REL=https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo"
echo Procurando atualizacao do jogo...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $local=(Get-Content 'versao.txt' -Raw).Trim(); try { $remote=(Invoke-WebRequest '%REL%/versao.txt' -UseBasicParsing -TimeoutSec 6).Content } catch { Write-Host 'Sem internet ou GitHub fora do ar: seguindo com a versao atual.'; exit 0 }; if ($remote -is [byte[]]) { $remote=[Text.Encoding]::ASCII.GetString($remote) }; $remote=$remote.Trim(); if (-not $remote -or $remote -eq $local) { Write-Host 'O jogo ja esta na versao mais nova.'; exit 0 }; Write-Host 'Versao nova encontrada. Baixando e atualizando...'; $tmp=Join-Path $env:TEMP ('kjh-' + [guid]::NewGuid()); New-Item -ItemType Directory $tmp | Out-Null; $zip=Join-Path $tmp 'jogo.zip'; Invoke-WebRequest '%REL%/Draft-Rivals.zip' -OutFile $zip -UseBasicParsing; Expand-Archive $zip -DestinationPath $tmp -Force; $src=Join-Path $tmp 'Draft-Rivals'; if (-not (Test-Path (Join-Path $src 'server\index.js'))) { throw 'Pacote de atualizacao invalido' }; robocopy $src . /E /NFL /NDL /NJH /NJS /NP /XD data minhas-cartas .runtime node_modules /XF 'Jogar Draft Rivals.bat' | Out-Null; if ($LASTEXITCODE -ge 8) { throw 'Falha ao copiar os arquivos' }; Copy-Item (Join-Path $src 'Jogar Draft Rivals.bat') '.jogar-novo.bat' -Force; if (Test-Path 'node_modules\.kjh-ok') { Remove-Item 'node_modules\.kjh-ok' }; Remove-Item $tmp -Recurse -Force; exit 3"
if errorlevel 3 goto :reiniciar
goto :node

:reiniciar
echo Jogo atualizado. Reiniciando...
start "Draft Rivals" cmd /c "timeout /t 1 /nobreak >nul & move /y .jogar-novo.bat "Jogar Draft Rivals.bat" >nul & "Jogar Draft Rivals.bat""
exit

rem ---------------------------------------------------------------- Node.js
:node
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
if exist "node_modules\.kjh-ok" goto :iniciar
echo.
echo Instalando as dependencias (primeira vez ou depois de atualizar; precisa de internet)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto :erro_npm
echo ok> "node_modules\.kjh-ok"

rem ---------------------------------------------------------------- jogo
:iniciar
if not exist "minhas-cartas\basquete" mkdir "minhas-cartas\basquete" >nul 2>nul
if not exist "minhas-cartas\futebol" mkdir "minhas-cartas\futebol" >nul 2>nul
set "KJH_OPEN=1"
echo.
echo ==============================================================
echo   Draft Rivals rodando em %URL%
echo   O navegador abre sozinho. Se nao abrir, digite o endereco acima no navegador.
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
