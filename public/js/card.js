// Componente de carta (futebol e basquete). Recebe os dados de /api (server/cards/view.js)
// e o perfil da raridade. Nada de imagens de terceiros: foto só do Commons (com crédito)
// ou silhueta própria.

import { applyProfile } from './profiles.js';
import { artUrl } from './art.js';
import { buildPro } from './mtpro.js';

export const FB_LABELS = {
  outfield: [['pace', 'RIT'], ['shooting', 'FIN'], ['passing', 'PAS'], ['dribbling', 'DRI'], ['defending', 'DEF'], ['physical', 'FÍS']],
  goalkeeper: [['diving', 'ELA'], ['handling', 'MAN'], ['kicking', 'CHU'], ['reflexes', 'REF'], ['speed', 'VEL'], ['positioning', 'POS']],
};

// Categorias exibidas na frente da carta de basquete: médias dos atributos presentes.
export const BK_GROUPS = [
  ['ARR', 'Arremesso', ['mid_range', 'three_point', 'free_throw']],
  ['INF', 'Infiltração', ['close_shot', 'driving_layup', 'driving_dunk', 'standing_dunk', 'post_control']],
  ['ARM', 'Armação', ['ball_handle', 'speed_with_ball', 'pass_accuracy']],
  ['DEF', 'Defesa', ['perimeter_defense', 'interior_defense', 'steal', 'block']],
  ['REB', 'Rebote', ['offensive_rebound', 'defensive_rebound']],
  ['ATL', 'Atleticismo', ['speed', 'agility', 'strength', 'vertical']],
];

export const ORIGIN_TAG = { project: 'Estimado KJH', official: 'Oficial', community: 'Comunidade', user: 'Usuário' };
const LEVEL_RANK = { lendario: 5, hall_fama: 4, ouro: 3, prata: 2, bronze: 1 };

export function groupValue(attrs, keys) {
  const vals = keys.map((k) => attrs?.[k]).filter((v) => Number.isFinite(v));
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
}

const SIL = {
  football: '<svg class="k-sil" viewBox="0 0 100 120" aria-hidden="true"><circle cx="50" cy="38" r="19" fill="currentColor"/><path d="M14 120c2-28 16-44 36-44s34 16 36 44z" fill="currentColor"/></svg>',
  basketball: '<svg class="k-sil" viewBox="0 0 100 120" aria-hidden="true"><circle cx="50" cy="34" r="17" fill="currentColor"/><path d="M20 120l4-34c2-10 10-16 18-16h16c8 0 16 6 18 16l4 34H66l-2-22h-28l-2 22z" fill="currentColor"/></svg>',
};

function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

export function hueOf(str) {
  let x = 0;
  for (const ch of String(str ?? '')) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x % 360;
}

function nameClass(name) {
  const n = String(name ?? '').length;
  return n > 17 ? 'k-name xlong' : n > 13 ? 'k-name long' : 'k-name';
}

function photoLayer(card, sport) {
  const ph = h('div', 'k-photo');
  if (card.image?.url) {
    const img = new Image();
    img.decoding = 'async';
    img.loading = 'lazy';
    img.alt = '';
    img.src = card.image.cutout_url ?? card.image.url;
    if (card.image.cutout_url) ph.dataset.cut = '1';
    img.onerror = () => { ph.innerHTML = SIL[sport]; };
    ph.append(img);
  } else ph.innerHTML = SIL[sport];
  return ph;
}

// ---------------------------------------------------------------- templates
// Cada template tem modalidade, desenho (CSS em css/templates-*.css, seletor [data-tpl]) e
// um montador do conteúdo. Para criar um template novo: registrar aqui + CSS do contorno.
export const TEMPLATES = {
  fut: { sport: 'football', name: 'Escudo', build: buildFut },
  'fut-arc': { sport: 'football', name: 'Escudo em arco', build: buildFut },
  'kjh-octo': { sport: 'football', name: 'Octógono KJH', build: buildOcto },
  myteam: { sport: 'basketball', name: 'MyTEAM padrão', build: (f, c, x) => buildMT(f, c, x, 'std') },
  'myteam-plate': { sport: 'basketball', name: 'Placa lateral (Joias)', build: (f, c, x) => buildMT(f, c, x, 'plate') },
  'myteam-moment': { sport: 'basketball', name: 'Momento', build: (f, c, x) => buildMT(f, c, x, 'moment') },
  'myteam-retro': { sport: 'basketball', name: 'Retrô impresso', build: (f, c, x) => buildMT(f, c, x, 'retro') },
  'myteam-spot': { sport: 'basketball', name: 'Holofote dividido', build: (f, c, x) => buildMT(f, c, x, 'spot') },
  'myteam-pro': { sport: 'basketball', name: 'Composição em camadas (nova)', build: (f, c, x) => buildPro(f, c, { ...x, spec: proSpec(x.profile), splitName, seasonLabel }) },
  'kjh-diag': { sport: 'basketball', name: 'Diagonal KJH', build: buildDiag },
};
const DEFAULT_TPL = { football: 'fut', basketball: 'myteam' };
/** Especificação da composição em camadas do estilo (perfil `pro`; `pilot` = formato antigo do piloto). */
const proSpec = (profile) => profile?.pilot ?? profile?.pro ?? {};

// Desenho padrão escolhido pelo jogador na vitrine da galeria, por raridade/estilo (fica neste aparelho).
const TPL_KEY = 'kjh.cardTemplates';
const readSaved = () => { try { return JSON.parse(localStorage.getItem(TPL_KEY) || '{}') ?? {}; } catch { return {}; } };
/** Desenho que o jogador definiu como padrão para este perfil (ou null). */
export function savedTemplate(profileId) { return (profileId && readSaved()[profileId]) || null; }
/** Grava (ou, com null, apaga) o desenho padrão deste perfil. */
export function setSavedTemplate(profileId, tpl) {
  const all = readSaved();
  if (tpl) all[profileId] = tpl; else delete all[profileId];
  try { localStorage.setItem(TPL_KEY, JSON.stringify(all)); } catch { /* sem armazenamento: vale só na tela */ }
}

/** Template efetivo: pedido explícito > escolhido pelo jogador > perfil da raridade > padrão da modalidade. */
export function templateFor(sport, profile, wanted) {
  for (const t of [wanted, savedTemplate(profile?.id), profile?.template]) if (t && TEMPLATES[t]?.sport === sport) return t;
  return DEFAULT_TPL[sport];
}

const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
/** Separa prenome e sobrenome para a placa de nome (basquete). */
export function splitName(full) {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return ['', parts[0] ?? ''];
  let cut = parts.length - 1;
  if (SUFFIX.test(parts[cut]) && cut > 1) cut -= 1;
  return [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')];
}

function chips(card) {
  const out = [];
  if (card.nation?.iso3) { const n = h('div', 'k-chip', card.nation.iso3); n.title = card.nation.name; out.push(n); }
  if (card.team?.abbr) {
    const t = h('div', 'k-chip team', card.team.abbr);
    t.title = card.team.name;
    t.style.setProperty('--team-h', hueOf(card.team.id));
    out.push(t);
  } else if (card.league?.abbr) { const l = h('div', 'k-chip', card.league.abbr); l.title = card.league.name; out.push(l); }
  return out;
}

function fbStats(card) {
  const stats = h('div', 'k-stats');
  const set = card.position === 'GOL' ? FB_LABELS.goalkeeper : FB_LABELS.outfield;
  for (const [key, label] of set) {
    const v = card.attributes?.[key];
    const s = h('div', `k-stat${Number.isFinite(v) ? '' : ' na'}`);
    s.append(h('b', null, Number.isFinite(v) ? String(v) : '—'), h('span', null, label));
    stats.append(s);
  }
  return stats;
}

function bkKeys(card) {
  const keys = h('div', 'k-keys');
  for (const [abbr, label, ks] of BK_GROUPS.slice(0, 4)) {
    const v = groupValue(card.attributes, ks);
    const k = h('div', `k-key${v == null ? ' na' : ''}`);
    k.title = label;
    k.append(h('b', null, v == null ? '—' : String(v)), h('span', null, abbr));
    keys.append(k);
  }
  return keys;
}

function bkBadges(card) {
  const badges = h('div', 'k-badges');
  const top = [...(card.badges ?? [])].sort((a, b) => (LEVEL_RANK[b.level] ?? 0) - (LEVEL_RANK[a.level] ?? 0)).slice(0, 5);
  for (const b of top) { const g = h('i', 'k-gem'); g.dataset.l = b.level; g.title = `${b.name} (${b.level_name ?? b.level})`; badges.append(g); }
  return badges;
}

function nameEl(playerName) {
  const name = h('div', nameClass(playerName));
  name.append(h('span', null, playerName));
  return name;
}

function buildFut(face, card, ctx) {
  const top = h('div', 'k-top');
  top.append(h('div', 'k-ovr', ctx.ovrText), h('div', 'k-pos', card.position ?? ''), h('div', 'k-divider'), ...chips(card));
  face.append(top, nameEl(ctx.playerName), fbStats(card), ctx.foot);
}

function buildOcto(face, card, ctx) { buildFut(face, card, ctx); }

function buildDiag(face, card, ctx) {
  const ribbon = h('div', 'k-ribbon');
  ribbon.append(h('span', null, card.rarity?.name ?? ''));
  const hex = h('div', 'k-hex');
  hex.append(h('div', 'k-ovr', ctx.ovrText));
  const meta = h('div', 'k-meta');
  meta.append(h('div', 'k-pos', [card.position, ...(card.alt_positions ?? [])].filter(Boolean).join('/')), ...chips(card).reverse());
  face.append(ribbon, h('div', 'k-band'), hex, nameEl(ctx.playerName), meta, bkBadges(card), bkKeys(card), ctx.foot);
}

/** "2026-27" a partir de "bk_2026_27". */
export function seasonLabel(seasonId) {
  const m = /(\d{4})_(\d{2})/.exec(String(seasonId ?? ''));
  return m ? `${m[1]}-${m[2]}` : '';
}
function initials(name) {
  return String(name ?? '').split(/\s+/).filter((w) => w && !SUFFIX.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

/** Foto da família MyTEAM: recorte (fundo removido) quando existe; senão a foto original; sem foto, monograma. */
function mtPhoto(card, playerName) {
  const ph = h('div', 'mt-photo');
  const src = card.image?.cutout_url ?? card.image?.url;
  const mono = () => { ph.replaceChildren(h('div', 'mt-mono', initials(playerName) || '?')); ph.dataset.cut = 'none'; };
  if (!src) { mono(); return ph; }
  ph.dataset.cut = card.image?.cutout_url ? '1' : '0';
  const img = new Image();
  img.decoding = 'async';
  img.loading = 'lazy';
  img.alt = '';
  img.src = src;
  img.onerror = mono;
  ph.append(img);
  return ph;
}

function buildMT(face, card, ctx, layout) {
  const { profile, playerName } = ctx;
  const [first, last] = splitName(playerName);
  const ovr = h('div', 'mt-ovr');
  ovr.append(h('b', null, ctx.ovrText), h('span', 'mt-pos', [card.position, ...(card.alt_positions ?? [])].filter(Boolean).slice(0, 2).join(' / ')));
  const tier = h('i', 'mt-tier');
  tier.title = card.rarity?.name ?? '';
  ovr.append(tier);
  const team = h('div', 'mt-team');
  if (card.team?.abbr) { const t = h('b', null, card.team.abbr); t.title = card.team.name ?? ''; team.append(t); team.style.setProperty('--team-h', hueOf(card.team.id)); }
  if (card.nation?.iso3) { const n = h('span', null, card.nation.iso3); n.title = card.nation.name ?? ''; team.append(n); }

  const plate = h('div', 'mt-plate');
  const nm = h('div', 'mt-name');
  nm.append(h('span', 'mt-first', first), h('span', `mt-last${last.length > 10 ? ' long' : ''}${last.length > 13 ? ' xlong' : ''}`, last));
  const meta = h('div', 'mt-meta');
  meta.append(h('span', 'mt-series', profile.series?.label ?? card.rarity?.name ?? ''), h('span', 'mt-season', seasonLabel(card.season_id)), ctx.foot.querySelector('.k-origin') ?? h('span'));
  plate.append(nm, meta);

  const photo = mtPhoto(card, playerName);
  const parts = [];
  if (layout === 'spot') { const g = h('div', 'mt-ghost', last); g.setAttribute('aria-hidden', 'true'); parts.push(g); }
  if (layout === 'retro') parts.push(h('div', 'mt-window'));
  parts.push(photo, h('div', 'mt-shade'));
  if (layout === 'plate') parts.push(h('div', 'mt-rail'));
  if (layout === 'plate') { plate.removeChild(meta); parts.push(ovr, team, plate, meta); } else parts.push(ovr, team, plate);
  if (layout === 'moment') parts.push(h('div', 'mt-tag', `${profile.series?.label ?? 'Momento'} · ${seasonLabel(card.season_id)}`));
  face.append(...parts);
}

// Artes de carta importadas pelo usuário de uma pasta do próprio computador (uso local).
// Liga/desliga no topo da tela; a preferência fica neste navegador.
const ART_KEY = 'kjh.cardArt';
export function importedArtOn() { try { return localStorage.getItem(ART_KEY) !== 'off'; } catch { return true; } }
export function setImportedArt(on) { try { localStorage.setItem(ART_KEY, on ? 'on' : 'off'); } catch { /* sem armazenamento */ } }

function renderImportedArt(card, profile, size, still) {
  const a = card.art;
  const el = h('article', `kcard imported ${card.sport === 'football' ? 'fb' : 'bk'}`);
  el.style.setProperty('--w', `${size}px`);
  el.dataset.tpl = 'imported-art';
  el.dataset.rarity = card.rarity?.id ?? '';
  if (card.id) el.dataset.id = card.id;
  if (still) el.classList.add('still');
  const img = new Image();
  img.src = a.url;
  img.alt = `${card.player?.name ?? card.player_name ?? ''} — arte importada`;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  const tag = h('div', 'ia-tag', 'Arte importada · uso local');
  tag.title = [`Origem informada: ${a.source_label}`, a.edition && `Edição: ${a.edition}`, a.label && `Versão no arquivo: ${a.label}`, `Arquivo: ${a.original_name}`,
    'Imagem trazida pelo usuário; não é dado oficial deste app. O overall e os atributos são os da carta KJH'
    + (a.ovr_hint != null && card.overall != null && a.ovr_hint !== card.overall ? ` (${card.overall}; a imagem mostra ${a.ovr_hint}).` : '.')].filter(Boolean).join('\n');
  const face = h('div', 'k-face');
  face.append(img, tag, h('div', 'k-shine'));
  el.append(face);
  return el;
}

/**
 * Desenha uma carta.
 * @param {object} card  formato de server/cards/view.js (ou amostra com specimen=true)
 * @param {object} profile perfil resolvido (cores, fundo, template, deco, série, efeitos)
 * @param {{size?: number, enter?: boolean, template?: string, still?: boolean}} opts
 */
export function renderCard(card, profile, { size = 220, enter = false, template = null, still = false } = {}) {
  const sport = card.sport;
  // Arte importada só na carta de verdade: amostras de estilo e escolha explícita de template mostram o desenho gerado.
  if (card.art?.url && !template && !card.styleSample && !card.specimen && importedArtOn()) return renderImportedArt(card, profile, size, still);
  const tpl = templateFor(sport, profile, template);
  const el = h('article', `kcard ${sport === 'football' ? 'fb' : 'bk'}`);
  el.style.setProperty('--w', `${size}px`);
  el.dataset.tpl = tpl;
  el.dataset.rarity = card.rarity?.id ?? '';
  if (card.id) el.dataset.id = card.id;
  if (still) el.classList.add('still');
  applyProfile(el, profile);
  if (profile.deco) el.dataset.deco = profile.deco;
  if (profile.finish) el.dataset.finish = profile.finish;
  if (profile.series?.motif) { el.dataset.motif = profile.series.motif; el.style.setProperty('--sx', profile.series.accent ?? 'var(--c3)'); }
  if (profile.photoFilter && profile.photoFilter !== 'none') el.style.setProperty('--photo-filter', profile.photoFilter);
  if (enter && profile.enterAnimation) el.classList.add(`enter-${profile.enterAnimation}`);

  const edge = h('div', 'k-edge');
  const face = h('div', 'k-face');
  const mt = tpl.startsWith('myteam');
  if (mt) {
    // Família MyTEAM: arte própria do tier (SVG gerado em art.js) na face e na moldura.
    const art = (tpl === 'myteam-pro' ? proSpec(profile).art : null) ?? profile.art ?? { kind: 'facets', colors: [profile.secondaryColor ?? '#111', profile.primaryColor ?? '#444', profile.accentColor ?? '#aaa'] };
    el.classList.add('mt');
    if (tpl === 'myteam-pro') { const sp = proSpec(profile); el.classList.add('pro'); el.dataset.grade = sp.grade ?? 'custom'; el.dataset.outline = sp.frame ?? 'chamfer'; }
    el.dataset.art = art.kind;
    el.style.setProperty('--art', artUrl(art));
    art.colors.slice(0, 4).forEach((col, i) => el.style.setProperty(`--a${i}`, col));
    edge.append(h('div', 'mt-edge-art'));
    face.append(h('div', 'mt-art'), h('div', 'k-light'));
  } else {
    face.append(h('div', 'k-bg'), h('div', 'k-light'), h('div', 'k-deco'), photoLayer(card, sport), h('div', 'k-tint'), h('div', 'k-shade'));
  }
  el.append(edge, face);

  const playerName = card.specimen ? 'Amostra do visual' : card.player?.name ?? card.player_name ?? '';
  const foot = h('div', 'k-foot');
  foot.append(h('span', 'k-rarity', card.rarity?.name ?? ''));
  if (card.specimen) foot.append(h('span', 'k-origin', 'Amostra'));
  else if (card.styleSample) { const o = h('span', 'k-origin', 'Amostra de estilo'); o.dataset.o = 'sample'; o.title = 'Carta real com o visual deste estilo, só para mostrar o desenho.'; foot.append(o); }
  else if (card.origin) {
    const o = h('span', 'k-origin', ORIGIN_TAG[card.origin] ?? card.origin);
    o.dataset.o = card.origin;
    o.title = card.origin_info?.label ?? '';
    foot.append(o);
  }
  TEMPLATES[tpl].build(face, card, { playerName, ovrText: card.overall == null ? '—' : String(card.overall), foot, profile });
  // Crédito só da foto que aparece: a composição em camadas não mostra foto sem revisão.
  if (card.image?.url && !(tpl === 'myteam-pro' && card.image.reviewed !== 1)) {
    const cut = card.image.cutout_url ? ' · fundo removido' : '';
    face.append(h('div', 'k-credit', `Foto: ${card.image.author ?? 'autor desconhecido'} · ${card.image.license ?? ''} · Commons${cut}`));
  }
  face.append(h('div', 'k-shine'));
  return el;
}

/**
 * Inclinação e brilho que seguem o mouse. Um único ouvinte por contêiner;
 * só a carta sob o ponteiro é animada (custo constante com 200+ cartas).
 */
export function attachTilt(container, { live = true } = {}) {
  let current = null;
  let frame = 0;
  let last = null;
  const reset = (el) => {
    el.classList.remove('is-hover', 'live');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };
  const apply = () => {
    frame = 0;
    if (!current || !last) return;
    const r = current.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (last.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (last.clientY - r.top) / r.height));
    current.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    current.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    current.style.setProperty('--rx', `${((px - 0.5) * 16).toFixed(2)}deg`);
    current.style.setProperty('--ry', `${((0.5 - py) * 14).toFixed(2)}deg`);
  };
  const onMove = (e) => {
    const card = e.target.closest?.('.kcard');
    if (card !== current) {
      if (current) reset(current);
      current = card;
      if (current) { current.classList.add('is-hover'); if (live) current.classList.add('live'); }
    }
    last = e;
    if (current && !frame) frame = requestAnimationFrame(apply);
  };
  const onLeave = () => { if (current) reset(current); current = null; };
  container.addEventListener('pointermove', onMove, { passive: true });
  container.addEventListener('pointerleave', onLeave);
  return () => { container.removeEventListener('pointermove', onMove); container.removeEventListener('pointerleave', onLeave); };
}
