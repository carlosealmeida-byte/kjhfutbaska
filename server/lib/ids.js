import crypto from 'node:crypto';

/** Identificador único com prefixo legível, ex.: usr_9f3k2a... */
export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

/** Data/hora atual em ISO-8601 UTC. */
export function nowIso() {
  return new Date().toISOString();
}

/** Código curto de sala, sem caracteres ambíguos (0/O, 1/I). */
export function roomCode(length = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** Faz parse de colunas *_json de uma linha do banco. */
export function parseJsonColumns(row) {
  if (!row) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.endsWith('_json')) out[k.slice(0, -5)] = v == null ? null : JSON.parse(v);
    else out[k] = v;
  }
  return out;
}
