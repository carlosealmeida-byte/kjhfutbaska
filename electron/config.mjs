// Fase 12: regras do aplicativo de Windows que não dependem do Electron (testadas em tests/desktop.test.js).
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PORT = 7777;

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

/** Pastas do aplicativo dentro da pasta de dados do usuário (no Windows, %APPDATA%\KJH FUT BASKA). */
export function appPaths(userData) {
  return {
    dataDir: path.join(userData, 'dados'), // banco (kjh.sqlite), fotos e artes importadas
    cardsDir: path.join(userData, 'minhas-cartas'), // artes de carta do usuário, lidas ao abrir
    configFile: path.join(userData, 'config.json'),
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
  if (!hosting) return 'KJH FUT BASKA';
  return lan.length ? `KJH FUT BASKA — hospedando para amigos: ${lan[0]}` : 'KJH FUT BASKA — hospedando para amigos (sem rede local)';
}

/**
 * Copia os dados da versão "Jogar KJH.bat" (pasta data/ com kjh.sqlite) para a pasta do aplicativo.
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
