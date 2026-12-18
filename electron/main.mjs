// Fase 12: aplicativo de Windows (Electron). Sobe o mesmo servidor do "npm start" dentro do app e
// abre o jogo numa janela própria. Dados do usuário em %APPDATA%\Draft Rivals (ou na pasta antiga KJH FUT BASKA) (sobrevivem a
// atualizações e à desinstalação). Modo "Hospedar para amigos": servidor aberto na rede local.
import { app, BrowserWindow, Menu, dialog, shell, clipboard } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, appPaths, resolveUserDataDir, readConfig, writeConfig, listenOptions, windowTitle, importLegacyData, DEFAULT_PORT,
  readBuildInfo, checkForUpdate, shouldNotify, readIgnoredUpdate, writeIgnoredUpdate, PORTABLE_URL } from './config.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = parseArgs(process.argv.slice(1));
// Nome novo (Draft Rivals) sem perder os dados de quem já jogava com o nome antigo.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', resolveUserDataDir(app.getPath('appData')));
const paths = appPaths(app.getPath('userData'));
let config = readConfig(paths.configFile);
if (args.hosting !== null) config = { ...config, hosting: args.hosting };

let win = null;
let game = null; // { url, port, host, lan, close }
let quitting = false;
const build = readBuildInfo(path.join(ROOT, 'electron', 'build-info.json')); // null fora do app gerado
let update = null; // portátil: { available, local, remote } da última checagem
// Instalado: o próprio app baixa a versão nova (só o que mudou) e instala ao reiniciar.
// state: idle | checking | downloading | ready | error
const upd = { state: 'idle', version: null, percent: 0, manual: false, updater: null };
const isPortable = !!process.env.PORTABLE_EXECUTABLE_FILE;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // o segundo clique (ou o atalho "Hospedar para amigos" com o jogo já aberto) só traz a janela
  app.on('second-instance', (_e, argv) => {
    const second = parseArgs(argv.slice(1));
    if (second.hosting !== null && second.hosting !== config.hosting) setHosting(second.hosting);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(boot).catch(fatal);
}

function fatal(err) {
  console.error(err);
  if (!args.smoke) dialog.showErrorBox('Draft Rivals não conseguiu abrir', String(err?.message ?? err));
  app.exit(1);
}

/** Pasta minhas-cartas do usuário, com o LEIA-ME para saber o que colocar nela. */
function prepareCardsDir() {
  fs.mkdirSync(paths.cardsDir, { recursive: true });
  for (const sub of ['futebol', 'basquete']) fs.mkdirSync(path.join(paths.cardsDir, sub), { recursive: true });
  const readme = path.join(paths.cardsDir, 'LEIA-ME.md');
  const src = path.join(ROOT, 'minhas-cartas', 'LEIA-ME.md');
  if (!fs.existsSync(readme) && fs.existsSync(src)) fs.copyFileSync(src, readme);
}

/** Pasta onde a extensão "Baixar Cartas" salva (a pasta Downloads do Windows, mesmo se foi mudada de lugar). */
function extensionCardsDir() {
  if (process.env.KJH_DOWNLOADS_CARDS_DIR !== undefined) return process.env.KJH_DOWNLOADS_CARDS_DIR;
  return path.join(app.getPath('downloads'), '2kdb-cartas');
}

async function startGame() {
  const { startServer } = await import('../server/index.js');
  const opts = listenOptions(config);
  try {
    game = await startServer({ ...opts, dataDir: paths.dataDir, cardsDir: paths.cardsDir, downloadsCardsDir: extensionCardsDir() });
  } catch (err) {
    if (err?.code !== 'EADDRINUSE') throw err;
    if (config.hosting) {
      throw new Error(`A porta ${opts.port} já está em uso (o jogo pelo "Jogar Draft Rivals.bat" ou outro programa está aberto?). Feche-o e abra de novo.`);
    }
    game = await startServer({ ...opts, port: 0, dataDir: paths.dataDir, cardsDir: paths.cardsDir, downloadsCardsDir: extensionCardsDir() }); // só este PC: qualquer porta livre serve
  }
  return game;
}

async function boot() {
  prepareCardsDir();
  await startGame();
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0e14', title: windowTitle(game), show: !args.smoke,
    icon: path.join(ROOT, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  // links para fora do jogo (fontes, licenças das fotos, guia) abrem no navegador
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(game.url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  buildMenu();
  await win.loadURL(game.url);
  if (args.smoke) return smoke();
  checkUpdate({ quiet: true }); // em segundo plano: sem internet, nada acontece
}

/**
 * Atualização dentro do app (versão instalada): electron-updater lê latest.yml na release "jogo",
 * baixa em segundo plano só os blocos que mudaram (blockmap) e instala em silêncio ao reiniciar,
 * no mesmo lugar, sem abrir navegador nem instalador. Perfis e coleções ficam na pasta de dados.
 */
async function installedUpdater() {
  if (upd.updater) return upd.updater;
  const { autoUpdater } = (await import('electron-updater')).default;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  autoUpdater.on('checking-for-update', () => { upd.state = 'checking'; buildMenu(); });
  autoUpdater.on('update-not-available', () => {
    upd.state = 'idle'; buildMenu();
    if (upd.manual) dialog.showMessageBox(win, { type: 'info', message: 'Você já está na versão mais recente.', detail: `Versão ${app.getVersion()}.`, buttons: ['OK'] });
  });
  autoUpdater.on('update-available', (info) => { upd.state = 'downloading'; upd.version = info.version; upd.percent = 0; buildMenu(); });
  autoUpdater.on('download-progress', (p) => {
    upd.percent = Math.round(p.percent);
    win?.setProgressBar(p.percent / 100); // barra verde no ícone da barra de tarefas
    if (upd.percent % 10 === 0) buildMenu();
  });
  autoUpdater.on('update-downloaded', async (info) => {
    upd.state = 'ready'; upd.version = info.version; win?.setProgressBar(-1); buildMenu();
    const { response } = await dialog.showMessageBox(win, {
      type: 'info', title: 'Atualização pronta', buttons: ['Reiniciar agora', 'Depois'], defaultId: 0, cancelId: 1,
      message: `A versão ${info.version} do Draft Rivals já foi baixada.`,
      detail: 'Reinicie para usar a versão nova. Se escolher "Depois", ela é instalada quando você fechar o jogo. Perfis, moedas e coleções continuam os mesmos.',
    });
    if (response === 0) restartToUpdate();
  });
  autoUpdater.on('error', (err) => {
    const wasManual = upd.manual;
    upd.state = 'error'; win?.setProgressBar(-1); buildMenu();
    if (wasManual) dialog.showMessageBox(win, { type: 'warning', message: 'Não deu para atualizar agora.', detail: `Sem internet ou o GitHub não respondeu. Tente mais tarde.\n\n${String(err?.message ?? err).slice(0, 200)}`, buttons: ['OK'] });
  });
  upd.updater = autoUpdater;
  return autoUpdater;
}

function restartToUpdate() {
  if (upd.state !== 'ready' || !upd.updater) return;
  quitting = true; // o before-quit não segura: fecha o servidor e deixa o instalador rodar
  shutdown().finally(() => upd.updater.quitAndInstall(true, true)); // silencioso e abre o jogo de novo
}

/**
 * Procura versão nova. Instalado: atualiza dentro do app. Portátil (um .exe só, não se atualiza):
 * compara com a release "jogo" e oferece baixar o portátil novo.
 */
async function checkUpdate({ quiet }) {
  if (build && !isPortable) {
    if (upd.state === 'ready') return restartToUpdate();
    if (['checking', 'downloading'].includes(upd.state)) return;
    upd.manual = !quiet;
    try { await (await installedUpdater()).checkForUpdates(); } catch { /* o evento 'error' já avisou */ }
    return;
  }
  if (!build) {
    if (!quiet) dialog.showMessageBox(win, { type: 'info', message: 'Esta cópia foi aberta pelo código (npm run app).', detail: 'O aviso de nova versão só funciona no aplicativo instalado ou portátil.', buttons: ['OK'] });
    return;
  }
  const check = await checkForUpdate({ local: build });
  if (check) { update = check; buildMenu(); }
  if (!check) {
    if (!quiet) dialog.showMessageBox(win, { type: 'warning', message: 'Não deu para verificar agora.', detail: 'Sem internet ou o GitHub não respondeu. Tente mais tarde.', buttons: ['OK'] });
    return;
  }
  if (!check.available) {
    if (!quiet) dialog.showMessageBox(win, { type: 'info', message: 'Você já está na versão mais recente.', detail: `Versão ${app.getVersion()} (${check.local.slice(0, 7)}).`, buttons: ['OK'] });
    return;
  }
  if (quiet && !shouldNotify(check, readIgnoredUpdate(paths.updateFile))) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'info', title: 'Nova versão', buttons: ['Baixar o portátil novo', 'Agora não'], defaultId: 0, cancelId: 1,
    message: 'Saiu uma versão nova do Draft Rivals.',
    detail: `Sua versão: ${check.local.slice(0, 7)} · nova: ${check.remote.slice(0, 7)}.\n\nA versão portátil não se atualiza sozinha: baixe o Draft-Rivals-Portatil.exe novo. Perfis, moedas e coleções continuam (ficam na pasta de dados do jogo). Quer atualizar sem baixar de novo? Use o instalador: depois dele, o jogo se atualiza sozinho.`,
  });
  if (response === 0) shell.openExternal(PORTABLE_URL);
  else writeIgnoredUpdate(paths.updateFile, check.remote); // não lembra de novo desta versão
}

/** Usado no teste: confere que a página do jogo carregou dentro do app e sai. */
async function smoke() {
  const ready = await win.webContents.executeJavaScript(
    'new Promise((r) => { const t = Date.now(); (function w() { if (document.body?.dataset.ready === "1") r(true); else if (Date.now() - t > 20000) r(false); else setTimeout(w, 100); })(); })');
  const health = await fetch(`${game.url}/api/health`).then((r) => r.json());
  const result = { ready, health_ok: health.ok, host: game.host, data: fs.existsSync(path.join(paths.dataDir, 'kjh.sqlite')), version: app.getVersion(), commit: build?.commit ?? null };
  console.log(`SMOKE ${JSON.stringify(result)}`);
  // no Windows o console de um app gráfico nem sempre aparece: o resultado também vai para um arquivo
  fs.writeFileSync(path.join(app.getPath('userData'), 'smoke.json'), JSON.stringify(result));
  await shutdown();
  app.exit(ready && health.ok ? 0 : 1);
}

async function setHosting(on) {
  config = { ...config, hosting: on };
  writeConfig(paths.configFile, config);
  const old = game;
  game = null;
  await old?.close();
  try {
    await startGame();
  } catch (err) {
    dialog.showErrorBox('Não deu para mudar o modo', String(err?.message ?? err));
    config = { ...config, hosting: !on };
    writeConfig(paths.configFile, config);
    await startGame();
  }
  win?.setTitle(windowTitle(game));
  buildMenu();
  await win?.loadURL(`${game.url}/${new URL(win.webContents.getURL()).hash}`);
  if (on) showFriendsAddress();
}

function showFriendsAddress() {
  if (!game) return;
  if (!config.hosting) {
    dialog.showMessageBox(win, { type: 'info', title: 'Jogar com amigos', message: 'O jogo está aberto só para este computador.', detail: 'Ligue "Hospedar para amigos" no menu Jogo (ou abra pelo atalho "Hospedar para amigos") para os amigos entrarem.', buttons: ['OK'] });
    return;
  }
  const lan = game.lan;
  const detail = lan.length
    ? `Os amigos na mesma rede (Wi-Fi ou cabo) abrem no navegador:\n\n${lan.join('\n')}\n\nSe o Windows perguntar sobre o firewall, permita em "Redes privadas". Pela internet: Tailscale ou ZeroTier (veja o guia).`
    : 'Este computador não está em nenhuma rede local agora. Conecte ao Wi-Fi ou cabo e abra este aviso de novo.';
  dialog.showMessageBox(win, { type: 'info', title: 'Hospedando para amigos', message: 'Endereço para os amigos', detail, buttons: lan.length ? ['Copiar endereço', 'OK'] : ['OK'], defaultId: lan.length ? 0 : 0 })
    .then(({ response }) => { if (lan.length && response === 0) clipboard.writeText(lan[0]); });
}

async function importOldData() {
  const pick = await dialog.showOpenDialog(win, { title: 'Escolha a pasta "data" da versão de navegador (Jogar Draft Rivals.bat ou Jogar KJH.bat)', properties: ['openDirectory'] });
  if (pick.canceled || !pick.filePaths[0]) return;
  const ok = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Importar', 'Cancelar'], cancelId: 1, title: 'Importar dados',
    message: 'Trocar os dados deste aplicativo pelos do jogo antigo?',
    detail: 'Perfis, moedas e coleções do jogo antigo passam a valer aqui. O banco atual fica guardado como kjh.sqlite.antes-da-importacao na pasta de dados.',
  });
  if (ok.response !== 0) return;
  const old = game;
  game = null;
  await old?.close(); // grava e fecha o banco antes de trocar o arquivo
  let copied = [];
  try { copied = importLegacyData(pick.filePaths[0], paths.dataDir); } catch (err) { dialog.showErrorBox('Não deu para importar', String(err?.message ?? err)); }
  await startGame();
  await win.loadURL(game.url);
  if (copied.length) dialog.showMessageBox(win, { type: 'info', message: 'Dados importados', detail: `Copiado: ${copied.join(', ')}`, buttons: ['OK'] });
}

function buildMenu() {
  const template = [
    {
      label: 'Jogo',
      submenu: [
        { label: 'Hospedar para amigos', type: 'checkbox', checked: config.hosting, click: (item) => setHosting(item.checked) },
        { label: 'Endereço para os amigos…', click: showFriendsAddress },
        { type: 'separator' },
        { label: 'Abrir pasta de dados', click: () => shell.openPath(paths.dataDir) },
        { label: 'Abrir pasta minhas-cartas', click: () => shell.openPath(paths.cardsDir) },
        { label: 'Abrir pasta das cartas baixadas (extensão)', click: () => { const d = extensionCardsDir(); if (d) { fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } } },
        { label: 'Importar dados da versão de navegador (.bat)…', click: importOldData },
        { type: 'separator' },
        { label: 'Abrir no navegador', click: () => game && shell.openExternal(game.url) },
        { role: 'reload', label: 'Recarregar' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
        { type: 'separator' },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      label: 'Ajuda',
      submenu: [
        { label: 'Como jogar com amigos (guia)', click: () => shell.openExternal('https://github.com/carlosealmeida-byte/kjhfutbaska/blob/main/docs/MULTIPLAYER.md') },
        { label: 'Página do jogo no GitHub', click: () => shell.openExternal('https://github.com/carlosealmeida-byte/kjhfutbaska') },
        updateMenuItem(),
        { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' },
        { type: 'separator' },
        { label: `Versão ${app.getVersion()}${build ? ` (${build.commit.slice(0, 7)})` : ''} · porta ${game?.port ?? DEFAULT_PORT}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function updateMenuItem() {
  if (build && !isPortable) {
    const label = { checking: 'Procurando nova versão…', downloading: `Baixando a versão ${upd.version ?? 'nova'}… ${upd.percent}%`, ready: `Reiniciar e atualizar para ${upd.version}` }[upd.state] ?? 'Procurar nova versão…';
    return { label, enabled: !['checking', 'downloading'].includes(upd.state), click: () => checkUpdate({ quiet: false }) };
  }
  return { label: update?.available ? 'Nova versão disponível — baixar…' : 'Procurar nova versão…', click: () => (update?.available ? shell.openExternal(PORTABLE_URL) : checkUpdate({ quiet: false })) };
}

async function shutdown() {
  const g = game;
  game = null;
  await g?.close().catch(() => {});
}

// grava o banco antes de sair (o servidor guarda tudo em memória e escreve no arquivo)
app.on('before-quit', (e) => {
  if (quitting) return;
  quitting = true;
  e.preventDefault();
  // atualização baixada e o jogador escolheu "Depois": instala agora, em silêncio, sem reabrir
  // (app.exit pula o evento 'quit' em que o electron-updater instalaria sozinho)
  shutdown().finally(() => (upd.state === 'ready' ? upd.updater.quitAndInstall(true, false) : app.exit(0)));
});
app.on('window-all-closed', () => app.quit());
