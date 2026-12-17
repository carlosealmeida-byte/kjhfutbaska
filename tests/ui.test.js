// Fase 4: perfis visuais, componentes estáticos da interface e rotas que a
// interface consome. Jogadores aqui são SINTÉTICOS (fonte 'demo').
// A verificação no navegador (capturas dos 90 modelos da galeria, fps e fluxos) fica em
// scripts/visual-check.mjs (npm run test:visual).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { memoryDb, demoPlayer, demoCard } from './helpers.js';
import { createServer } from '../server/index.js';
import { teamAbbr } from '../server/cards/view.js';
import { resolveProfile, MATERIAL_BG } from '../public/js/profiles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const PROFILES = json('public/config/reveal-profiles.json').profiles;
const RARITIES = [
  ...json('server/catalog/football.rarities.json').rarities,
  ...json('server/catalog/basketball.tiers.json').tiers,
];
const CARD_CSS = read('public/css/card.css');
const FX_JS = read('public/js/fx.js');

async function withServer(ctx, fn) {
  const server = createServer(ctx);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
    ctx.db.close();
  }
}

test('reveal-profiles cobre as 59 raridades/tiers do catálogo com todos os campos', () => {
  assert.equal(RARITIES.length, 59);
  const required = ['primaryColor', 'secondaryColor', 'accentColor', 'textColor', 'background', 'enterAnimation', 'particles', 'intensity'];
  for (const r of RARITIES) {
    const p = resolveProfile(PROFILES, r.id);
    assert.ok(p, `sem perfil: ${r.id}`);
    for (const k of required) assert.ok(p[k] != null, `${r.id}: falta ${k}`);
    assert.match(p.primaryColor, /^#[0-9a-f]{6}$/i, `${r.id}: cor inválida`);
    assert.ok(p.intensity >= 1 && p.intensity <= 5, `${r.id}: intensidade fora de 1–5`);
  }
});

test('cada fundo, entrada e partícula usados nos perfis existe no CSS/JS', () => {
  const ids = Object.keys(PROFILES);
  const used = { bg: new Set(), enter: new Set(), shape: new Set() };
  for (const id of ids) {
    const p = resolveProfile(PROFILES, id);
    if (p.background) used.bg.add(p.background);
    if (p.enterAnimation) used.enter.add(p.enterAnimation);
    if (p.particles?.shape) used.shape.add(p.particles.shape);
  }
  for (const bg of [...used.bg, ...Object.values(MATERIAL_BG)]) assert.ok(CARD_CSS.includes(`[data-bg="${bg}"]`), `fundo sem CSS: ${bg}`);
  for (const e of used.enter) assert.ok(CARD_CSS.includes(`.enter-${e}`), `entrada sem CSS: ${e}`);
  const shapesBlock = FX_JS.slice(FX_JS.indexOf('const SHAPES'), FX_JS.indexOf('};', FX_JS.indexOf('const SHAPES')));
  for (const s of used.shape) assert.match(shapesBlock, new RegExp(`\\b${s}\\s*[(:]`), `partícula sem desenho: ${s}`);
  // a variedade é real: não é um único fundo repetido
  assert.ok(used.bg.size >= 25, `só ${used.bg.size} fundos distintos`);
});

test('resolveProfile herda por extends, filhos sobrescrevem e ciclos não travam', () => {
  const book = {
    a: { primaryColor: '#111111', particles: { shape: 'dot', count: 10 } },
    b: { extends: 'a', particles: { count: 30 } },
    x: { extends: 'y', glow: 1 },
    y: { extends: 'x', glow: 2 },
  };
  assert.deepEqual(resolveProfile(book, 'b'), { primaryColor: '#111111', particles: { shape: 'dot', count: 30 } });
  assert.equal(resolveProfile(book, 'nao_existe'), null);
  const cyc = resolveProfile(book, 'x');
  assert.equal(cyc.glow, 1);
  assert.equal('extends' in cyc, false);
});

test('public/ só tem código e configuração próprios (sem imagens de terceiros; fontes só OFL locais; sons só CC0/CC-BY com crédito)', () => {
  const allowed = new Set(['.html', '.css', '.js', '.json', '.svg']);
  const fontsDir = path.join(PUB, 'fonts');
  const audioDir = path.join(PUB, 'audio');
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else files.push(f);
    }
  };
  walk(PUB);
  assert.ok(files.length > 5);
  for (const f of files) {
    // Exceção única: fontes com licença SIL OFL, copiadas para public/fonts junto com a licença.
    if (path.dirname(f) === fontsDir && /\.(woff2|txt)$/.test(f)) continue;
    // Exceção do áudio (Fase 3): sons CC0/CC-BY em public/audio, cada um listado com crédito em sons.json.
    if (path.dirname(f) === audioDir && /\.(ogg|mp3|wav|txt)$/.test(f)) continue;
    assert.ok(allowed.has(path.extname(f)), `tipo não permitido em public/: ${path.relative(ROOT, f)}`);
  }
  const sounds = files.filter((f) => /\.(ogg|mp3|wav)$/.test(f));
  if (sounds.length) {
    const man = JSON.parse(fs.readFileSync(path.join(audioDir, 'sons.json'), 'utf8'));
    const credited = new Map(man.creditos.flatMap((c) => Object.keys(c.arquivos ?? {}).map((a) => [a, c])));
    for (const f of sounds) {
      const c = credited.get(path.basename(f));
      assert.ok(c, `som sem crédito em sons.json: ${path.basename(f)}`);
      assert.match(c.licenca, /^(CC0|CC-BY)\b/, `licença não permitida para ${path.basename(f)}: ${c.licenca}`);
      assert.ok(Object.values(man.sons).includes(path.basename(f)), `som fora da lista: ${path.basename(f)}`);
    }
    assert.match(fs.readFileSync(path.join(audioDir, 'LICENSE-Kenney.txt'), 'utf8'), /Creative Commons Zero, CC0/);
  }
  const fonts = files.filter((f) => f.endsWith('.woff2'));
  if (fonts.length) assert.match(fs.readFileSync(path.join(fontsDir, 'OFL-BarlowCondensed.txt'), 'utf8'), /SIL Open Font License/);
  for (const f of files.filter((x) => x.endsWith('.css') || x.endsWith('.html'))) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /@import\s+url|fonts\.googleapis|url\(\s*["']?https?:|https?:\/\/[^"')\s]+\.(png|jpe?g|webp|gif|woff2?)/i, `recurso externo em ${path.relative(ROOT, f)}`);
  }
});

test('todos os JS da interface têm sintaxe válida (erro de digitação não chega ao navegador)', () => {
  const js = fs.readdirSync(path.join(PUB, 'js')).filter((f) => f.endsWith('.js'));
  assert.ok(js.length > 10);
  for (const f of js) {
    try { execFileSync(process.execPath, ['--check', path.join(PUB, 'js', f)], { stdio: 'pipe' }); }
    catch (e) { assert.fail(`sintaxe inválida em public/js/${f}: ${String(e.stderr).split('\n').slice(0, 4).join(' ')}`); }
  }
});

test('servidor entrega a interface: MIME, fallback de rota e bloqueio de travessia', async () => {
  await withServer(await memoryDb(), async (base) => {
    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await index.text(), /<script type="module" src="\/?js\/app\.js"/);

    const css = await fetch(`${base}/css/card.css`);
    assert.match(css.headers.get('content-type'), /text\/css/);
    const js = await fetch(`${base}/js/card.js`);
    assert.match(js.headers.get('content-type'), /javascript/);
    const cfg = await fetch(`${base}/config/reveal-profiles.json`);
    assert.match(cfg.headers.get('content-type'), /json/);

    // rota da interface sem extensão cai no index (SPA)
    const spa = await fetch(`${base}/colecao`);
    assert.equal(spa.status, 200);
    assert.match(spa.headers.get('content-type'), /text\/html/);

    for (const bad of ['/js/../../server/index.js', '/%2e%2e/package.json', '/..%2fpackage.json', '/css/%00.css', '/nao-existe.js', '/foto.png']) {
      const r = await fetch(`${base}${bad}`);
      assert.ok([400, 404].includes(r.status), `${bad}: ${r.status}`);
    }
    // /api desconhecida continua 404 em JSON, não o index
    const api = await fetch(`${base}/api/nada`);
    assert.equal(api.status, 404);
    assert.match(api.headers.get('content-type'), /json/);
  });
});

test('/api/:sport/cards devolve a carta pronta para exibir e filtra por nome sem acento, posição e liga', async () => {
  const ctx = await memoryDb();
  const { repos } = ctx;
  repos.players.upsertLeague({ id: 'lg_demo', sport: 'football', name: 'Liga Demo Teste' });
  repos.players.upsertTeam({ id: 'tm_demo', sport: 'football', league_id: 'lg_demo', name: 'Associação Demo Teste FC', colors: ['#112233'] });
  const p1 = demoPlayer(repos, 'football', 1, { full_name: 'José Démo Testé', team_id: 'tm_demo' });
  const p2 = demoPlayer(repos, 'football', 2, { primary_position: 'ZAG' });
  demoCard(repos, 'football', p1, { team_id: 'tm_demo', league_id: 'lg_demo' });
  demoCard(repos, 'football', p2, { position: 'ZAG', rarity_id: 'fb_bronze', overall: 60 });

  await withServer(ctx, async (base) => {
    const all = await (await fetch(`${base}/api/football/cards`)).json();
    assert.equal(all.total, 2);
    const c = all.cards[0];
    assert.equal(c.overall, 80); // ordenado por overall
    for (const k of ['id', 'player_name', 'position', 'attributes', 'origin', 'origin_info', 'rarity', 'team', 'league', 'player']) assert.ok(k in c, `falta ${k}`);
    assert.equal(c.rarity.id, 'fb_ouro');
    assert.ok(c.rarity.visual?.material, 'raridade sem material visual');
    assert.equal(c.team.name, 'Associação Demo Teste FC');
    assert.equal(c.team.abbr, 'ADT');
    assert.deepEqual(c.team.colors, ['#112233']);
    assert.equal(c.league.id, 'lg_demo');
    assert.equal(c.image, null); // sem foto licenciada: a interface usa a silhueta própria

    const byName = await (await fetch(`${base}/api/football/cards?q=${encodeURIComponent('jose demo teste')}`)).json();
    assert.equal(byName.total, 1);
    assert.equal(byName.cards[0].player_id, p1.id);
    const byAccent = await (await fetch(`${base}/api/football/cards?q=${encodeURIComponent('TÉSTE')}`)).json(); // 'Testé' sem acento e maiúsculo
    assert.equal(byAccent.total, 1);
    assert.equal((await (await fetch(`${base}/api/football/cards?q=${encodeURIComponent('DÉMO')}`)).json()).total, 2); // 'Démo' e 'Demo'

    const zag = await (await fetch(`${base}/api/football/cards?position=ZAG`)).json();
    assert.deepEqual(zag.cards.map((x) => x.player_id), [p2.id]);
    const lg = await (await fetch(`${base}/api/football/cards?league=lg_demo`)).json();
    assert.deepEqual(lg.cards.map((x) => x.player_id), [p1.id]);
    const byNameSort = await (await fetch(`${base}/api/football/cards?sort=name`)).json();
    assert.deepEqual(byNameSort.cards.map((x) => x.player_id), [p2.id, p1.id]); // "Jogador Demo 2" < "José Démo Testé"
    const one = await (await fetch(`${base}/api/cards/${c.id}`)).json();
    assert.equal(one.id, c.id);
    assert.ok('previous_versions' in one && 'derived_cards' in one);

    const leagues = await (await fetch(`${base}/api/football/leagues`)).json();
    assert.ok(leagues.some((l) => l.id === 'lg_demo'));
    const attrs = await (await fetch(`${base}/api/basketball/attributes`)).json();
    assert.ok(attrs.positions && attrs.attribute_sets);
  });
});

test('teamAbbr gera siglas de exibição sem logotipos', () => {
  assert.equal(teamAbbr('Sport Club Corinthians Paulista'), 'CP');
  assert.equal(teamAbbr('Los Angeles Lakers'), 'LAL');
  assert.equal(teamAbbr('Flamengo'), 'FLA');
  assert.equal(teamAbbr('1. FC Köln'), 'KOL');
  assert.equal(teamAbbr(null), null);
});

// ------------------------------------------------ catálogo visual (galeria de estilos)
const STYLES = json('server/catalog/card-styles.json');
const TEMPLATES_CSS = read('public/css/templates.css') + read('public/css/myteam.css');
const ART_JS = read('public/js/art.js');
const CARD_JS = read('public/js/card.js');

test('catálogo de estilos: ids únicos, conceitos separados e todas as raridades jogáveis cobertas', () => {
  const ids = STYLES.styles.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'id duplicado');
  assert.ok(STYLES.styles.length >= 90);
  const tpl = new Map(STYLES.templates.map((t) => [t.id, t]));
  const eds = new Set(STYLES.editions.map((e) => e.id));
  for (const s of STYLES.styles) {
    // tier, raridade, série, edição e template são campos distintos
    for (const k of ['sport', 'name', 'category', 'kind', 'tier', 'rarity_id', 'series', 'editions', 'template', 'options', 'status']) assert.ok(k in s, `${s.id}: falta ${k}`);
    assert.equal(tpl.get(s.template)?.sport, s.sport, `${s.id}: template de outra modalidade`);
    for (const o of s.options) assert.equal(tpl.get(o)?.sport, s.sport, `${s.id}: opção ${o} inválida`);
    for (const e of s.editions) assert.ok(eds.has(e), `${s.id}: edição ${e} desconhecida`);
    assert.ok(['jogavel', 'so_galeria'].includes(s.status));
    assert.equal(s.status === 'jogavel', !!s.rarity_id, `${s.id}: status x rarity_id`);
    if (s.sport === 'football') assert.equal(s.tier, null, `${s.id}: futebol não tem tier`);
    // todo modelo tem perfil visual próprio
    assert.ok(PROFILES[s.id], `${s.id}: sem perfil`);
    assert.equal(resolveProfile(PROFILES, s.id).template, s.template, `${s.id}: perfil com outro template`);
  }
  const playable = new Set(STYLES.styles.map((s) => s.rarity_id).filter(Boolean));
  for (const r of RARITIES) assert.ok(playable.has(r.id), `raridade sem modelo na galeria: ${r.id}`);
});

test('referências: fonte com URL ou marcada "não verificada"; nunca "oficial" sem domínio oficial', () => {
  const official = /^https:\/\/(www\.)?(ea\.com|nba\.2k\.com)\//i;
  for (const s of STYLES.styles) {
    const r = s.reference;
    assert.ok(r?.concept, `${s.id}: sem conceito de referência`);
    if (!r.sources.length) assert.match(r.evidence, /não verificada/, `${s.id}: sem fonte e sem aviso`);
    for (const src of r.sources) {
      if (src.type === 'oficial') assert.match(src.url, official, `${s.id}: "oficial" fora do domínio oficial`);
      if (src.url) assert.match(src.url, /^https:\/\//, `${s.id}: URL inválida`);
      else assert.equal(src.type, 'imagem_do_usuario');
    }
  }
});

test('templates: cada template e decoração usados têm CSS e montador', () => {
  for (const t of STYLES.templates) {
    assert.ok(TEMPLATES_CSS.includes(`[data-tpl="${t.id}"]`) || TEMPLATES_CSS.includes(`[data-tpl^="${t.id.split('-')[0]}"]`) || CARD_JS.includes(`'${t.id}'`), `template sem CSS: ${t.id}`);
    assert.match(CARD_JS, new RegExp(`['"]?${t.id}['"]?: \\{ sport: '${t.sport}'`), `template sem montador: ${t.id}`);
  }
  for (const id of Object.keys(PROFILES)) {
    const p = resolveProfile(PROFILES, id);
    if (p.deco && p.deco !== 'none') assert.ok(TEMPLATES_CSS.includes(`[data-deco="${p.deco}"]`), `decoração sem CSS: ${p.deco}`);
    // Família MyTEAM: a identidade vem da arte do tier (art.js), não de motivos CSS.
    if (p.art) assert.ok(ART_JS.includes(`${p.art.kind}`) && /^[a-zA-Z]+$/.test(p.art.kind), `arte desconhecida: ${p.art.kind}`);
    if (p.series?.motif && !String(p.template ?? '').startsWith('myteam')) assert.ok(TEMPLATES_CSS.includes(`[data-motif="${p.series.motif}"]`), `motivo sem CSS: ${p.series.motif}`);
  }
});

test('/api/:sport/styles une o catálogo às raridades do banco (inclui as criadas pelo usuário)', async () => {
  const ctx = await memoryDb();
  ctx.db.run(`INSERT INTO card_rarities (id, sport, name, category, sort_order, enabled, visual_json) VALUES ('fb_minha', 'football', 'Minha Raridade', 'event', 999, 1, '{"material":"neon"}')`);
  await withServer(ctx, async (base) => {
    const fb = await (await fetch(`${base}/api/football/styles`)).json();
    assert.ok(fb.templates.every((t) => t.sport === 'football'));
    const ouro = fb.styles.find((s) => s.id === 'fb_ouro');
    assert.equal(ouro.rarity.id, 'fb_ouro');
    assert.equal(ouro.status, 'jogavel');
    assert.equal(ouro.active, true);
    const mine = fb.styles.find((s) => s.id === 'fb_minha');
    assert.equal(mine.kind, 'criada');
    assert.equal(mine.reference, null);
    const bk = await (await fetch(`${base}/api/basketball/styles`)).json();
    const mitico = bk.styles.find((s) => s.id === 'bk_s_mitico');
    assert.equal(mitico.kind, 'serie');
    assert.equal(mitico.rarity.id, 'bk_t09_antimateria'); // série sobre um tier, sem virar tier
    assert.equal(mitico.rarity_id, null);
  });
});

test('composição em camadas: os 28 estilos do basquete têm especificação completa e arte própria (sem troca só de cor)', async () => {
  const { ART_KINDS, artSvg } = await import('../public/js/art.js');
  const MYTEAM_CSS = read('public/css/myteam.css');
  const bk = STYLES.styles.filter((s) => s.sport === 'basketball');
  assert.equal(bk.length, 28);
  const kinds = new Set();
  for (const s of bk) {
    const p = resolveProfile(PROFILES, s.id);
    assert.equal(p.template, 'myteam-pro', `${s.id}: não usa a composição em camadas`);
    assert.ok(s.options.includes('myteam-pro') && s.options.length > 1, `${s.id}: o desenho anterior deve continuar como opção`);
    const sp = p.pro;
    assert.ok(sp, `${s.id}: sem especificação`);
    assert.ok(ART_KINDS.includes(sp.art.kind), `${s.id}: arte desconhecida ${sp.art.kind}`);
    assert.ok(sp.art.colors.length >= 4 && sp.art.colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)), `${s.id}: cores da arte`);
    assert.ok(['chamfer', 'stepped', 'round', 'deco', 'notch', 'crystal'].includes(sp.frame), `${s.id}: contorno ${sp.frame}`);
    if (sp.frame !== 'chamfer' && sp.frame !== 'notch') assert.ok(MYTEAM_CSS.includes(`[data-outline="${sp.frame}"]`), `${s.id}: contorno sem recorte da face`);
    assert.ok(['hex', 'shield', 'circle', 'diamond'].includes(sp.badge), `${s.id}: selo ${sp.badge}`);
    assert.ok(['chevron', 'flat', 'arc', 'wing'].includes(sp.plateShape), `${s.id}: placa ${sp.plateShape}`);
    assert.ok(sp.ornament == null || ['goat', 'gem', 'laurel', 'rune', 'deco', 'star'].includes(sp.ornament), `${s.id}: ornamento ${sp.ornament}`);
    assert.ok(sp.mark && sp.frameColors?.length >= 3 && /^#/.test(sp.plate), `${s.id}: marca/moldura/placa`);
    assert.match(sp.showcase ?? '', /^bkp_/, `${s.id}: sem jogador de amostra`);
    assert.ok(sp.grade === 'custom' || MYTEAM_CSS.includes(`[data-grade="${sp.grade}"]`), `${s.id}: tratamento ${sp.grade} sem CSS`);
    const svg = artSvg(sp.art);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && !/NaN|undefined/.test(svg), `${s.id}: SVG inválido`);
    kinds.add(sp.art.kind);
  }
  // Cada estilo tem a própria composição de fundo: nenhuma arte é só a de outro estilo com outra cor.
  assert.equal(kinds.size, bk.length, 'há estilos repetindo a mesma arte');
});

test('matéria viva e moldura de cristal: efeito por material, só transform/opacity, desliga com reduced-motion', async () => {
  const { shieldPts, frameSvg } = await import('../public/js/mtpro.js');
  const { artSvg } = await import('../public/js/art.js');
  const css = read('public/css/myteam.css');
  const js = read('public/js/mtpro.js');
  const lives = new Set();
  for (const [id, raw] of Object.entries(PROFILES)) {
    const live = raw.pro?.live;
    if (!live) continue;
    lives.add(live);
    assert.ok(js.includes(`${live}(fx`), `${id}: matéria viva ${live} sem construtor`);
    assert.ok(css.includes(`[data-live="${live}"]`), `${id}: matéria viva ${live} sem CSS`);
  }
  assert.ok(lives.has('magma') && lives.size >= 5, 'magma e pelo menos mais quatro matérias');
  // as animações da matéria viva só mexem em transform/opacity
  const block = css.slice(css.indexOf('MATÉRIA VIVA'));
  for (const kf of block.matchAll(/@keyframes lv-[\w-]+ \{([\s\S]*?)\}\s*\n/g)) {
    const props = [...kf[1].matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    for (const pr of props) assert.ok(['opacity', 'transform'].includes(pr), `keyframe com ${pr}`);
  }
  assert.ok(/prefers-reduced-motion[\s\S]*pro-fx i \{ animation: none/.test(block), 'reduced-motion desliga a matéria viva');
  // magma = vulcão
  const magma = resolveProfile(PROFILES, 'bk_t11_magma');
  assert.equal(magma.pro.art.kind, 'volcano');
  const v = artSvg(magma.pro.art);
  assert.ok(v.includes('clipPath id="cone"') && !/NaN|undefined/.test(v), 'vulcão com cone');
  // cristal: escudo com coroa e ponta; o recorte da face no CSS usa os mesmos pontos
  const pts = shieldPts(0);
  const poly = pts.map(([x, y]) => `${(x / 160 * 100).toFixed(2)}% ${(y / 224 * 100).toFixed(2)}%`).join(', ');
  assert.ok(css.includes(`polygon(${poly})`), 'recorte da face igual ao contorno do escudo');
  const f = frameSvg({ frame: 'crystal', frameColors: ['#fff', '#f0a', '#503'], plate: '#100', badge: 'hex', plateShape: 'chevron', mark: 'X' });
  const f2 = frameSvg({ frame: 'crystal', frameColors: ['#fff', '#f0a', '#503'], plate: '#100', badge: 'hex', plateShape: 'chevron', mark: 'X' });
  assert.ok(f.back.includes('clip-rule="evenodd"') && !/NaN/.test(f.back + f.front), 'faixa de cristal');
  const strip = (x) => x.replace(/p[0-9a-z]+/g, '');
  assert.equal(strip(f.back), strip(f2.back), 'desenho estável (semente)');
});

test('abertura de pacotes: matéria da melhor carta (erupção, raios, bolhas…) só a partir do nível 3', () => {
  const js = read('public/js/packfx.js');
  for (const shape of ['ember', 'bubble', 'confetti', 'pixel', 'flake', 'star', 'bolt']) assert.ok(js.includes(`case '${shape}'`), `matéria ${shape}`);
  assert.ok(/themed = lvl >= 3/.test(js), 'carta comum não ganha tema');
  assert.ok(js.includes('fx.erupt(') && js.includes('fx.strike('), 'erupção do magma e raios');
  const css = read('public/css/packs.css');
  assert.ok(!/rotateY\(-1080deg\)/.test(css), 'entrada sem giro que mostra a frente antes da virada');
});

test('abertura de pacotes: nível do efeito, tempos por nível e cena só com transform/opacity', async () => {
  const { effectLevel, timingFor } = await import('../public/js/packfx.js');
  assert.equal(effectLevel({ overall: 70 }, { intensity: 1 }), 1);
  assert.equal(effectLevel({ overall: 91 }, { intensity: 2 }), 4, 'ouro 91 ganha explosão');
  assert.equal(effectLevel({ overall: 80 }, { intensity: 5 }), 5, 'tier alto manda');
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/css/packs.css'), 'utf8');
  for (const sel of ['[data-phase="charge"]', '[data-phase="rip"]', '[data-phase="hold"]', '[data-phase="impact"]', '[data-phase="summary"]', 'backface-visibility', 'prefers-reduced-motion']) assert.ok(css.includes(sel), sel);
  // desempenho: nada de mix-blend-mode na cena (era o que travava) e a carta grande sem filtro
  assert.ok(!/mix-blend-mode/.test(css), 'sem mix-blend-mode na abertura');
  assert.ok(css.includes('.kcard.pk-hero { filter: none'), 'carta revelada sem drop-shadow animado');
  for (let l = 2; l <= 5; l++) assert.ok(timingFor(l).charge > timingFor(l - 1).charge && timingFor(l).flip >= timingFor(l - 1).flip, 'efeito mais longo quanto maior o nível');
  assert.equal(timingFor(1).hold, 0, 'carta comum não tem suspense');
  assert.equal(timingFor(3).clue, 0, 'pistas só nos níveis 4 e 5');
  assert.ok(timingFor(5).clue > 0);
});
