// Preferências de som e movimento (Fase 3): valores limpos, migração do antigo "Som: desligado",
// gravação no localStorage e aviso ao mixer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, load, setPrefs, prefs, onPrefs, qualityFactor, DEFAULTS } from '../public/js/prefs.js';

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test('preferências: valores fora do lugar voltam ao padrão; volume fica entre 0 e 1', () => {
  assert.deepEqual(normalize({}), { ...DEFAULTS });
  const n = normalize({ master: 3, sfx: -1, ui: 'x', motion: 'girar', quality: 'ultra', decor: 0, muted: 'sim' });
  assert.equal(n.master, 1);
  assert.equal(n.sfx, 0);
  assert.equal(n.ui, DEFAULTS.ui);
  assert.equal(n.motion, 'sistema');
  assert.equal(n.quality, 'alta');
  assert.equal(normalize({ postgame: 'lento' }).postgame, 'normal');
  assert.equal(normalize({ postgame: 'direto' }).postgame, 'direto');
  assert.equal(normalize({}).pregame, true);
  assert.equal(normalize({ pregame: false }).pregame, false);
  assert.equal(n.decor, true, 'só false desliga as decorativas');
  assert.equal(n.muted, false, 'só true deixa mudo');
  assert.equal(normalize(null).master, DEFAULTS.master);
});

test('preferências: herda o antigo "Som: desligado" da abertura de pacotes; JSON quebrado não trava', () => {
  assert.equal(load(memStore({ 'kjh.packSound': 'off' })).muted, true);
  assert.equal(load(memStore({ 'kjh.packSound': 'on' })).muted, false);
  assert.equal(load(memStore({ 'kjh.prefs': '{quebrado' })).muted, false);
  // depois de salvas, as novas valem (a chave antiga não manda mais)
  assert.equal(load(memStore({ 'kjh.packSound': 'off', 'kjh.prefs': JSON.stringify({ muted: false }) })).muted, false);
});

test('preferências: setPrefs salva, avisa quem escuta e muda o fator de qualidade', () => {
  const store = memStore();
  const seen = [];
  const off = onPrefs((p) => seen.push(p.quality));
  setPrefs({ quality: 'baixa', sfx: 0.25 }, store);
  assert.equal(prefs().quality, 'baixa');
  assert.equal(qualityFactor(), 0.3);
  assert.equal(JSON.parse(store.getItem('kjh.prefs')).sfx, 0.25);
  setPrefs({ quality: 'media' }, store);
  assert.equal(qualityFactor(), 0.6);
  off();
  setPrefs({ quality: 'alta' }, store);
  assert.deepEqual(seen, ['baixa', 'media'], 'depois de sair, não avisa mais');
});
