// Leitor mínimo de arquivos .zip (sem dependências): lê o diretório central e descompacta
// entradas "stored" (0) e "deflate" (8) com o zlib do Node. Usado para importar as artes de
// carta direto do .zip que o usuário baixou, sem precisar descompactar à mão.
// Não suporta ZIP64 nem arquivos criptografados (dá erro claro nesses casos).

import fs from 'node:fs';
import zlib from 'node:zlib';

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;

/** Abre o .zip e retorna as entradas { name, size, read() }. Pastas ficam de fora. */
export function openZip(file) {
  const buf = fs.readFileSync(file);
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (buf.readUInt32LE(i) === EOCD) { e = i; break; }
  if (e < 0) throw new Error(`Arquivo .zip inválido: ${file}`);
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 não suportado: descompacte o arquivo e aponte a pasta');
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CEN) throw new Error('Diretório do .zip corrompido');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    entries.push({
      name, size,
      read() {
        if (flags & 1) throw new Error(`Arquivo criptografado no .zip: ${name}`);
        if (buf.readUInt32LE(local) !== LOC) throw new Error(`Entrada corrompida no .zip: ${name}`);
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const data = buf.subarray(start, start + csize);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return zlib.inflateRawSync(data);
        throw new Error(`Compressão não suportada (${method}) em ${name}`);
      },
    });
  }
  return entries;
}
