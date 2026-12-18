// Controle (Fase 8): leitura dos botões e ações por quadro, sem navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { padState, padActions } from '../public/js/gamepad.js';

const pad = (pressed = [], axes = [0, 0]) => ({ buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })), axes });

test('controle: direcional e analógico viram direções; zona morta ignora o analógico solto', () => {
  assert.deepEqual(padState(pad([12])), { up: true, down: false, left: false, right: false, a: false, b: false, lb: false, rb: false });
  assert.equal(padState(pad([], [0.9, 0])).right, true);
  assert.equal(padState(pad([], [0, -0.8])).up, true);
  assert.equal(padState(pad([], [0.3, 0.3])).right, false, 'analógico quase parado não move');
  assert.deepEqual(padState(pad([0, 1, 4, 5])), { up: false, down: false, left: false, right: false, a: true, b: true, lb: true, rb: true });
  assert.equal(padState(undefined).a, false);
});

test('controle: só o que acabou de ser apertado conta; direção segurada repete a cada 220 ms', () => {
  const held = {};
  const s0 = padState(pad()), down = padState(pad([13])), a = padState(pad([0]));
  assert.deepEqual(padActions(s0, down, held, 0), ['down']);
  assert.deepEqual(padActions(down, down, held, 100), [], 'segurando há pouco tempo: nada');
  assert.deepEqual(padActions(down, down, held, 230), ['down'], 'segurando: repete');
  assert.deepEqual(padActions(down, s0, held, 300), []);
  assert.deepEqual(padActions(s0, a, {}, 0), ['a']);
  assert.deepEqual(padActions(a, a, {}, 500), [], 'botão A segurado não repete');
});
