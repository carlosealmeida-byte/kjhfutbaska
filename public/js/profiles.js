// Perfis visuais por raridade/tier (public/config/reveal-profiles.json).
// Herança por "extends"; raridade sem perfil (ex.: criada pelo usuário) usa o
// padrão do seu material e as cores do perfil base.

export const MATERIAL_BG = {
  metal: 'brushed', holographic: 'holographic', prism: 'prism', comic: 'halftone', marble: 'marble', carbon: 'carbon',
  foil: 'foil', split: 'split', sepia: 'sepia', circuit: 'circuit', fabric: 'fabric', night: 'stars', neon: 'neon',
  electric: 'lightning', ice: 'ice', cosmic: 'galaxy', aurora: 'aurora', confetti: 'confetti', tropical: 'tropical',
  gem: 'facets', diamond: 'diamond', void: 'void', pixel: 'pixel', lava: 'lava', pearl: 'pearl', energy: 'energy',
  gold_crack: 'cracks', royal: 'royal',
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? merge(a[k], v) : v;
  return out;
}

/** Resolve a cadeia de "extends" (com proteção contra ciclos). */
export function resolveProfile(profiles, id, seen = new Set()) {
  const p = profiles[id];
  if (!p || seen.has(id)) return null;
  seen.add(id);
  const parent = p.extends ? resolveProfile(profiles, p.extends, seen) : null;
  const { extends: _ignored, ...own } = p;
  return parent ? merge(parent, own) : own;
}

export class ProfileBook {
  constructor(data) {
    this.profiles = data.profiles ?? {};
    this.cache = new Map();
  }

  static async load(url = '/config/reveal-profiles.json') {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Perfis visuais indisponíveis (${res.status})`);
    return new ProfileBook(await res.json());
  }

  /** Perfil de uma raridade ({id, visual:{material}}). */
  for(rarity) {
    const key = rarity?.id ?? '_base';
    if (this.cache.has(key)) return this.cache.get(key);
    let prof = this.profiles[key] ? resolveProfile(this.profiles, key) : null;
    let own = !!prof;
    if (!prof) {
      // raridade sem perfil próprio (criada pelo usuário ou para uma categoria importada):
      // base do perfil indicado, fundo pelo material e, se houver, as cores guardadas na raridade
      const v = rarity?.visual ?? {};
      prof = resolveProfile(this.profiles, this.profiles[v.extends] ? v.extends : '_base');
      const bg = MATERIAL_BG[v.material];
      if (bg) prof = { ...prof, background: bg };
      if (v.colors) {
        prof = merge(prof, { primaryColor: v.colors.primary, secondaryColor: v.colors.secondary, accentColor: v.colors.accent,
          textColor: v.colors.text, particles: { color: v.colors.accent }, ...(v.template ? { template: v.template } : {}) });
      }
      own = false;
    }
    const out = { ...prof, id: key, own };
    this.cache.set(key, out);
    return out;
  }
}

/** Aplica cores e padrão do perfil a um elemento .kcard. */
export function applyProfile(el, p) {
  el.style.setProperty('--c1', p.primaryColor);
  el.style.setProperty('--c2', p.secondaryColor);
  el.style.setProperty('--c3', p.accentColor);
  el.style.setProperty('--ink', p.textColor);
  el.dataset.bg = p.background || 'plain';
  if (p.glow?.radius) { el.dataset.glow = '1'; el.style.setProperty('--glow', `${Math.round(p.glow.radius / 3)}px`); }
  if (p.duotone) { el.dataset.duotone = '1'; el.style.setProperty('--duo', p.duotone); }
  el.dataset.intensity = String(p.intensity ?? 1);
}
