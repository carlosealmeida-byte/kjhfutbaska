// Fase 11: versão leve do teste de carga (a completa é `npm run test:load`).
// 8 salas de Fatal ao mesmo tempo, 16 jogadores de DEMONSTRAÇÃO com WebSocket.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRooms, loadDraftRooms } from '../scripts/load-rooms.mjs';

test('carga: 8 salas de Fatal ao mesmo tempo terminam certinho, sem erro e sem inconsistência', async () => {
  const r = await loadRooms({ rooms: 8, timeoutMs: 60000 });
  assert.equal(r.finished, 8);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.problems, []);
  assert.equal(r.plays, 8 * 14, 'cada sala: 7 rodadas × 2 jogadas');
  assert.ok(r.ws_push_ms.p95 < 2000, `atualização pelo WebSocket demorou demais: ${JSON.stringify(r.ws_push_ms)}`);
});

test('carga: 3 salas de Draft com 4 jogadores montando ao mesmo tempo, ranking e prêmios certos', async () => {
  const r = await loadDraftRooms({ rooms: 3, perRoom: 4, timeoutMs: 60000 });
  assert.equal(r.finished, 3);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.problems, []);
});
