// Recorte do fundo das fotos dos jogadores, 100% offline depois de baixar o modelo.
//
// Modelo: U²-Net (Qin et al., 2020; licença Apache-2.0), versão "u2netp" (4,6 MB),
// distribuída em ONNX pelo projeto rembg (MIT). O arquivo é baixado uma vez para
// <dados>/models e conferido pelo SHA-256 abaixo. A inferência roda localmente.
//
// A foto original não é alterada. O recorte é gravado ao lado dela como
// "<arquivo>.cut.png" (PNG com transparência). As licenças CC BY-SA pedem que a
// alteração seja indicada: a interface mostra "fundo removido" no crédito.
//
// Dependências opcionais: onnxruntime-node e sharp. Sem elas, o jogo funciona
// normalmente e as cartas usam a foto original com máscara.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MODELS = {
  u2netp: {
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    size: 320,
  },
};

export const cutoutPath = (absImage) => `${absImage}.cut.png`;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function loadDeps() {
  try {
    const [ort, sharp] = await Promise.all([import('onnxruntime-node'), import('sharp')]);
    return { ort: ort.default ?? ort, sharp: sharp.default ?? sharp };
  } catch {
    throw new Error('Recorte indisponível: instale as dependências opcionais (npm install onnxruntime-node sharp).');
  }
}

/** Garante o modelo no disco, conferindo o SHA-256. */
export async function ensureModel(modelsDir, name = 'u2netp', { fetchImpl = fetch, log = () => {} } = {}) {
  const spec = MODELS[name];
  if (!spec) throw new Error(`Modelo desconhecido: ${name}`);
  fs.mkdirSync(modelsDir, { recursive: true });
  const file = path.join(modelsDir, `${name}.onnx`);
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === spec.sha256) return file;
  log(`[cutout] baixando modelo ${name}…`);
  const res = await fetchImpl(spec.url, { redirect: 'follow', headers: { 'User-Agent': 'kjh-card-game/1.0' } });
  if (!res.ok) throw new Error(`Falha ao baixar o modelo (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== spec.sha256) throw new Error('Modelo baixado com SHA-256 inesperado; recusado.');
  fs.writeFileSync(file, buf);
  return file;
}

/**
 * Cria um recortador. `cut(inputPath)` devolve um Buffer PNG com fundo transparente,
 * cortado ao redor do jogador (com margem), ou null se não achar uma pessoa.
 */
export async function createCutter(modelFile) {
  const { ort, sharp } = await loadDeps();
  const session = await ort.InferenceSession.create(modelFile);
  const S = MODELS.u2netp.size;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];

  async function cut(inputPath, { withMetrics = false } = {}) {
    const { data: rgb, info } = await sharp(inputPath).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3) throw new Error(`formato inesperado (${info.channels} canais)`);
    const W = info.width, H = info.height;
    const small = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(S, S, { fit: 'fill' }).raw().toBuffer();
    let max = 0;
    for (let i = 0; i < small.length; i++) if (small[i] > max) max = small[i];
    const tensor = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) {
      for (let c = 0; c < 3; c++) tensor[c * S * S + i] = (small[i * 3 + c] / (max || 1) - mean[c]) / std[c];
    }
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', tensor, [1, 3, S, S]) });
    const pred = out[session.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity;
    for (const v of pred) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const mask = Buffer.alloc(S * S);
    for (let i = 0; i < S * S; i++) {
      let v = (pred[i] - lo) / ((hi - lo) || 1);
      v = Math.min(1, Math.max(0, (v - 0.15) / 0.7)); // borda mais firme
      mask[i] = Math.round(v * 255);
    }
    const alpha = await sharp(mask, { raw: { width: S, height: S, channels: 1 } }).resize(W, H, { fit: 'fill', kernel: 'cubic' }).extractChannel(0).raw().toBuffer();
    if (alpha.length !== W * H) throw new Error('máscara com tamanho inesperado');

    let x0 = W, y0 = H, x1 = -1, y1 = -1, count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (alpha[y * W + x] > 100) { count++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (count < W * H * 0.02) return null;

    const rgba = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = alpha[i];
    }
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
    const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
    const width = Math.min(W, x1 + pad + 1) - left, height = Math.min(H, y1 + pad + 1) - top;
    const png = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
      .extract({ left, top, width, height })
      .resize({ height: Math.min(height, 1100), withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer();
    if (!withMetrics) return png;
    return { png, metrics: framingMetrics({ W, H, x0, y0, x1, y1, count }) };
  }
  return { cut };
}

/**
 * Enquadramento ESTIMADO a partir da caixa do jogador na foto original:
 * - corpo_inteiro: os pés não encostam na borda de baixo e a pessoa é alta (altura/largura ≥ 1,5);
 * - retrato: encosta embaixo e é larga (cabeça e ombros);
 * - meio_corpo: o resto.
 */
export function framingMetrics({ W, H, x0, y0, x1, y1, count }) {
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const aspect = bh / bw;
  const touches = { top: y0 <= 2, bottom: y1 >= H - 3, left: x0 <= 2, right: x1 >= W - 3 };
  const fill = count / (bw * bh);
  let framing = 'meio_corpo';
  if (!touches.bottom && aspect >= 1.5) framing = 'corpo_inteiro';
  else if (touches.bottom && aspect < 1.2 && bh / H > 0.6) framing = 'retrato';
  return { framing, aspect: +aspect.toFixed(2), fill: +fill.toFixed(2), box: [x0 / W, y0 / H, x1 / W, y1 / H].map((v) => +v.toFixed(3)), touches, source_size: [W, H] };
}

/** Recorta as fotos atuais de um esporte. Idempotente: pula as que já têm recorte. */
export async function cutoutPlayerImages(db, { sport, imagesDir, modelsDir, limit = Infinity, force = false, log = () => {} }) {
  const cutter = await createCutter(await ensureModel(modelsDir, 'u2netp', { log }));
  const rows = db.all(
    `SELECT i.id, i.local_path FROM player_images i JOIN players p ON p.id = i.player_id
      WHERE p.sport = ? AND i.is_current = 1 AND i.local_path IS NOT NULL ORDER BY i.id`, [sport],
  ).slice(0, limit);
  const stats = { candidates: rows.length, cut: 0, skipped: 0, no_person: 0, errors: 0 };
  for (const r of rows) {
    const abs = path.resolve(imagesDir, r.local_path);
    const out = cutoutPath(abs);
    if (!fs.existsSync(abs)) { stats.errors++; continue; }
    if (!force && fs.existsSync(out)) { stats.skipped++; continue; }
    try {
      const res = await cutter.cut(abs, { withMetrics: true });
      if (!res) { stats.no_person++; db.run("UPDATE player_images SET framing = 'sem_pessoa' WHERE id = ?", [r.id]); continue; }
      fs.writeFileSync(out, res.png);
      db.run('UPDATE player_images SET framing = ?, cut_metrics_json = ? WHERE id = ?', [res.metrics.framing, JSON.stringify(res.metrics), r.id]);
      stats[res.metrics.framing] = (stats[res.metrics.framing] ?? 0) + 1;
      stats.cut++;
    } catch (err) {
      stats.errors++;
      log(`[cutout] ${r.local_path}: ${err.message}`);
    }
  }
  return stats;
}
