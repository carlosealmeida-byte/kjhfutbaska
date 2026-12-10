// Cliente HTTP dos importadores: User-Agent identificável (exigido pelo
// Wikidata/Wikimedia), intervalo mínimo entre requisições, timeout, retry
// com backoff (429/5xx, respeitando Retry-After) e cache opcional em disco.
//
// O User-Agent padrão é genérico. Para incluir um contato (recomendado pela
// Wikimedia), defina a variável KJH_USER_AGENT no seu computador.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_USER_AGENT =
  process.env.KJH_USER_AGENT || 'KJHFutBaska/0.2 (private non-commercial card game; Node.js)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
  /**
   * @param {object} [opts]
   * @param {number} [opts.minIntervalMs] intervalo mínimo entre requisições
   * @param {number} [opts.retries]
   * @param {number} [opts.timeoutMs]
   * @param {string|null} [opts.cacheDir] cache de respostas JSON (null = sem cache)
   * @param {number} [opts.cacheTtlMs]
   * @param {typeof fetch} [opts.fetchImpl] para testes
   */
  constructor({ minIntervalMs = 1000, retries = 4, timeoutMs = 90_000, cacheDir = null, cacheTtlMs = 6 * 3600e3, fetchImpl = globalThis.fetch, userAgent = DEFAULT_USER_AGENT, backoffMs = 1500 } = {}) {
    Object.assign(this, { minIntervalMs, retries, timeoutMs, cacheDir, cacheTtlMs, fetchImpl, userAgent, backoffMs });
    this._last = 0;
    this._queue = Promise.resolve();
    this.stats = { requests: 0, retries: 0, cacheHits: 0 };
  }

  async _throttle() {
    // Serializa as requisições para respeitar o intervalo mínimo.
    const turn = this._queue.then(async () => {
      const wait = this._last + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this._last = Date.now();
    });
    this._queue = turn.catch(() => {});
    return turn;
  }

  _cacheFile(key) {
    return path.join(this.cacheDir, `${crypto.createHash('sha1').update(key).digest('hex')}.json`);
  }

  async _request(url, init, kind) {
    let attempt = 0;
    for (;;) {
      await this._throttle();
      this.stats.requests++;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      let res;
      try {
        res = await this.fetchImpl(url, {
          ...init,
          signal: ctrl.signal,
          headers: { 'User-Agent': this.userAgent, 'Api-User-Agent': this.userAgent, ...(init?.headers ?? {}) },
        });
      } catch (err) {
        clearTimeout(timer);
        if (attempt++ < this.retries) {
          this.stats.retries++;
          await sleep(2 ** attempt * this.backoffMs);
          continue;
        }
        throw new Error(`Falha de rede em ${url}: ${err.message}`);
      }
      clearTimeout(timer);
      if ((res.status === 429 || res.status >= 500) && attempt < this.retries) {
        attempt++;
        this.stats.retries++;
        const retryAfter = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 120) * 1000 : 2 ** attempt * this.backoffMs);
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = new Error(`HTTP ${res.status} em ${url.slice(0, 120)}: ${text.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      return kind === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
    }
  }

  /** Requisição que devolve JSON, com cache opcional. */
  async json(url, init = {}) {
    if (!this.cacheDir) return this._request(url, init, 'json');
    const key = `${init.method ?? 'GET'} ${url} ${init.body ?? ''}`;
    const file = this._cacheFile(key);
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < this.cacheTtlMs) {
      this.stats.cacheHits++;
      return JSON.parse(fs.readFileSync(file, 'utf8')).body;
    }
    const body = await this._request(url, init, 'json');
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ url, fetched_at: new Date().toISOString(), body }));
    return body;
  }

  /** GET que devolve os bytes. Com cacheDir, guarda em disco (útil para páginas de texto). */
  async buffer(url) {
    if (!this.cacheDir) return this._request(url, {}, 'buffer');
    const file = this._cacheFile(`GET-BUFFER ${url}`).replace(/\.json$/, '.bin');
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < this.cacheTtlMs) {
      this.stats.cacheHits++;
      return fs.readFileSync(file);
    }
    const body = await this._request(url, {}, 'buffer');
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(file, body);
    return body;
  }
}
