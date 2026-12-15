// Fase 12: regras do aplicativo de Windows que não dependem do Electron (testadas em tests/desktop.test.js).
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PORT = 7777;
export const APP_NAME = 'Draft Rivals';
/** Nome antigo do jogo: a pasta de dados de quem já jogava continua sendo usada. */
export const LEGACY_APP_NAME = 'KJH FUT BASKA';

/**
 * Pasta de dados do usuário. Com o nome novo, o Electron usaria %APPDATA%\Draft Rivals; quem já
 * tem %APPDATA%\KJH FUT BASKA (perfis, moedas, coleção) continua nela. Nada é movido nem apagado.
 */
export function resolveUserDataDir(appDataDir, exists = fs.existsSync) {
  const fresh = path.join(appDataDir, APP_NAME);
  const legacy = path.join(appDataDir, LEGACY_APP_NAME);
  return !exists(fresh) && exists(legacy) ? legacy : fresh;
}

/** Lê as opções da linha de comando do atalho: `--hospedar` liga o modo de jogar com amigos. */
export function parseArgs(argv = []) {
  const out = { hosting: null, smoke: false };
  for (const a of argv) {
    if (a === '--hospedar' || a === '--host') out.hosting = true;
    else if (a === '--so-este-pc' || a === '--local') out.hosting = false;
    else if (a === '--smoke') out.smoke = true;
  }
  return out;
}

/** Pastas do aplicativo dentro da pasta de dados do usuário (no Windows, %APPDATA%\Draft Rivals, ou a pasta antiga KJH FUT BASKA). */
export function appPaths(userData) {
  return {
    dataDir: path.join(userData, 'dados'), // banco (kjh.sqlite), fotos e artes importadas
    cardsDir: path.join(userData, 'minhas-cartas'), // artes de carta do usuário, lidas ao abrir
    configFile: path.join(userData, 'config.json'),
    updateFile: path.join(userData, 'atualizacao.json'), // versão nova que o usuário pediu para não lembrar
  };
}

export function readConfig(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      hosting: c.hosting === true,
      port: Number.isInteger(c.port) && c.port > 0 && c.port < 65536 ? c.port : DEFAULT_PORT,
    };
  } catch {
    return { hosting: false, port: DEFAULT_PORT };
  }
}

export function writeConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ hosting: !!config.hosting, port: config.port ?? DEFAULT_PORT }, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Onde o servidor escuta. Hospedando: todas as placas de rede, sempre na mesma porta (o endereço
 * que os amigos guardam não muda). Só este computador: apenas 127.0.0.1, ninguém da rede entra.
 */
export function listenOptions({ hosting, port = DEFAULT_PORT }) {
  return hosting ? { host: '0.0.0.0', port } : { host: '127.0.0.1', port };
}

/** Título da janela, com o endereço para os amigos quando está hospedando. */
export function windowTitle({ hosting, lan = [] }) {
  if (!hosting) return APP_NAME;
  return lan.length ? `${APP_NAME} — hospedando para amigos: ${lan[0]}` : `${APP_NAME} — hospedando para amigos (sem rede local)`;
}

/**
 * Copia os dados da versão de navegador ("Jogar Draft Rivals.bat", antes "Jogar KJH.bat") (pasta data/ com kjh.sqlite) para a pasta do aplicativo.
 * O banco atual do aplicativo é guardado como kjh.sqlite.antes-da-importacao. Devolve o que foi copiado.
 */
export function importLegacyData(fromDir, toDir) {
  const src = path.join(fromDir, 'kjh.sqlite');
  if (!fs.existsSync(src)) throw new Error(`Não achei o arquivo kjh.sqlite em ${fromDir}. Escolha a pasta "data" do jogo antigo.`);
  if (path.resolve(fromDir) === path.resolve(toDir)) throw new Error('Essa já é a pasta de dados do aplicativo.');
  fs.mkdirSync(toDir, { recursive: true });
  const dst = path.join(toDir, 'kjh.sqlite');
  const copied = [];
  if (fs.existsSync(dst)) fs.copyFileSync(dst, `${dst}.antes-da-importacao`);
  fs.copyFileSync(src, dst);
  copied.push('kjh.sqlite');
  for (const dir of fs.readdirSync(fromDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue; // fotos, artes de carta, recortes
    fs.cpSync(path.join(fromDir, dir.name), path.join(toDir, dir.name), { recursive: true, force: true });
    copied.push(`${dir.name}/`);
  }
  return copied;
}

// ---- Aviso de nova versão da versão portátil (a instalada se atualiza sozinha com electron-updater) ----

export const RELEASE_BASE = 'https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo';
export const UPDATE_URL = `${RELEASE_BASE}/versao-app.txt`; // gravado pelo GitHub Actions depois de publicar os .exe
export const INSTALLER_URL = `${RELEASE_BASE}/Draft-Rivals-Instalador.exe`;
export const PORTABLE_URL = `${RELEASE_BASE}/Draft-Rivals-Portatil.exe`;

const COMMIT_RE = /^[0-9a-f]{40}$/;

/** Commit com que este aplicativo foi gerado (electron/build-info.json, escrito pelo GitHub Actions). */
export function readBuildInfo(file) {
  try {
    const info = JSON.parse(fs.readFileSync(file, 'utf8'));
    return COMMIT_RE.test(info.commit) ? { commit: info.commit } : null;
  } catch {
    return null; // rodando do código (npm run app): não há como comparar, não avisa
  }
}

/**
 * Compara o commit do app com o da release "jogo". Sem internet, resposta estranha ou demora:
 * devolve null (nunca atrapalha abrir o jogo).
 */
export async function checkForUpdate({ local, fetchImpl = fetch, url = UPDATE_URL, timeoutMs = 8000 }) {
  if (!local?.commit) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('demorou')), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const remote = String(await res.text()).trim();
    if (!COMMIT_RE.test(remote)) return null;
    return { available: remote !== local.commit, local: local.commit, remote };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Avisa uma vez por versão nova: "Agora não" guarda o commit e só volta a avisar quando sair outra. */
export function shouldNotify(check, ignoredCommit) {
  return !!check?.available && check.remote !== ignoredCommit;
}

export function readIgnoredUpdate(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).ignored ?? null; } catch { return null; }
}

export function writeIgnoredUpdate(file, commit) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ignored: commit }));
}
