// Hash de PIN/senha com scrypt (node:crypto), formato: scrypt$N$salt$hash
import crypto from 'node:crypto';

const N = 16384;
const KEYLEN = 32;

export function hashPin(pin) {
  if (typeof pin !== 'string' || pin.length < 4) throw new Error('PIN deve ter pelo menos 4 caracteres');
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pin, salt, KEYLEN, { N });
  return `scrypt$${N}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPin(pin, stored) {
  const [alg, n, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = crypto.scryptSync(String(pin), Buffer.from(saltB64, 'base64url'), expected.length, { N: Number(n) });
  return crypto.timingSafeEqual(expected, actual);
}

/** Token de sessão: o cliente guarda o token; o banco guarda só o hash. */
export function newSessionToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
