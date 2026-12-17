// Walks 2kdb.net / futbin.com / fut.gg player lists page by page and downloads each player's card,
// one at a time, into <Downloads>/<folder>/<NBA 2Kxx>/<Name> - <id>.<ext>.
const DEFAULT_ORIGIN = 'https://2kdb.net';
importScripts('pairs.js');

// O Chrome recusa mexer em abas enquanto o usuário arrasta/segura uma aba
// ("Tabs cannot be edited right now"). Espera e tenta de novo em vez de parar.
async function tabRetry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 120 || !/cannot be edited right now|dragging a tab/i.test(String(e?.message || e))) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}
const tabsApi = {
  create: (o) => tabRetry(() => chrome.tabs.create(o)),
  update: (id, o) => tabRetry(() => chrome.tabs.update(id, o)),
  remove: (id) => tabRetry(() => chrome.tabs.remove(id)),
};
const winApi = {
  create: (o) => tabRetry(() => chrome.windows.create(o)),
  remove: (id) => tabRetry(() => chrome.windows.remove(id)),
};
 // statPairsFrom(): pares atributo → número pela estrutura da página
let running = false;
let stopRequested = false;
let template = null;        // learned card URL pattern: pre + playerId + post
let workWindowId = null;    // window where helper tabs are opened
let workTabId = null;       // the list tab, brought back to front after each screenshot
let stats = { ok: 0, failed: 0, dup: 0, withStats: 0, noStats: 0 };
let reloads = 0;
let quietEmpty = false;
let endNote = '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setStatus(text) {
  await chrome.storage.local.set({ status: { running, text } });
  try {
    const n = Math.max(stats.ok + stats.dup, stats.withStats);
    await chrome.action.setBadgeBackgroundColor({ color: endNote ? '#d1242f' : '#1f6feb' });
    await chrome.action.setBadgeText({ text: running ? (n > 999 ? `${Math.floor(n / 1000)}k` : String(n || '…')) : '' });
  } catch (e) {}
}

function safeName(s) {
  return (s || '').replace(/[\\/:*?"<>|~]+/g, '').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 60);
}

function safeFolder(f) {
  const parts = (f || '').split(/[\\/]+/).map(safeName).filter((p) => p && p !== '..');
  return parts.length ? parts.join('/') : '2kdb-cartas';
}

function extOf(url) {
  try {
    const m = new URL(url).pathname.match(/\.(png|jpe?g|webp|gif|avif)$/i);
    return m ? m[1].toLowerCase() : 'webp';
  } catch (e) { return 'webp'; }
}

// ---------- functions injected into pages ----------

// List page: waits for the list to load (and to differ from the previous page),
// scrolls through it, and returns {id: {name, ovr, sub}} for every player row.
async function collectPage(prevKey, firstPage) {
  const FUTGG_PAGE_SIZE = 30;
  const deadline = Date.now() + 90000; // nunca mais de 90 s lendo uma página
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const players = {};
  // fut.gg: cada carta da lista é um link /jogadores/<jogador>/27-<id>/ com a imagem pronta e
  // o texto "Nome - 89 - Tipo" (alt da imagem), então nada precisa ser aberto
  const futgg = /(^|\.)fut\.gg$/i.test(location.hostname);
  const FUTGG_LINK = /\/(?:jogadores|players)\/[^/]+\/(\d{2})-(\d+)\/?$/;
  const links = () => {
    const out = [];
    if (futgg) {
      for (const a of document.querySelectorAll('a[href*="/jogadores/"], a[href*="/players/"]')) {
        const m = (a.getAttribute('href') || '').match(FUTGG_LINK);
        if (m && a.querySelector('img[alt]')) out.push([`futgg:${m[2]}`, a]);
      }
      return out;
    }
    for (const a of document.querySelectorAll('a[href*="/player/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/player\/(\d+)/);
      if (m) out.push([m[1], a]);
    }
    return out;
  };
  const lines = (el) => (el && el.innerText ? el.innerText : '').split('\n').map((s) => s.trim()).filter(Boolean);
  const ovrOf = (a) => {
    const row = a.closest('tr, [role="row"]');
    if (!row) return '';
    const cells = [...row.children];
    const table = row.closest('table, [role="table"], [role="grid"], [role="treegrid"]');
    let cell = null;
    if (table) {
      const heads = [...table.querySelectorAll('th, [role="columnheader"]')];
      const idx = heads.findIndex((h) => /\b(OVR|RAT|RATING)\b/i.test(h.innerText || h.textContent || ''));
      if (idx >= 0 && heads.length === cells.length) cell = cells[idx];
    }
    const num = (c) => { const m = (c && c.innerText || '').match(/\b(\d{2,3})\b/); return m ? m[1] : ''; };
    if (num(cell)) return num(cell);
    if (!cell) {
      // No OVR column found: use the first cell after the name whose text is just a number.
      const c2 = cells.find((c) => !c.contains(a) && /^\s*\d{2,3}\s*$/.test(c.innerText || ''));
      return c2 ? num(c2) : '';
    }
    {
      const tagged = cell.querySelector('[title], [alt], [aria-label]');
      const t = tagged && (tagged.getAttribute('title') || tagged.getAttribute('alt') || tagged.getAttribute('aria-label') || '');
      const m = t.match(/\b(\d{2,3})\b/);
      if (m) return m[1];
    }
    return '';
  };
  // "Jonquel Jones 93 OVR Galaxy Opal" (texto/dica da carta): overall e tipo da carta
  const cardText = (root) => {
    if (!root) return null;
    const els = [root, ...root.querySelectorAll('*')];
    for (const el of els) {
      for (const attr of ['alt', 'title', 'aria-label', 'data-tip', 'data-tooltip', 'data-title', 'data-original-title']) {
        const v = el.getAttribute && el.getAttribute(attr);
        const m = v && v.match(/\b(\d{2,3})\s*OVR\b\s*(.*)$/i);
        if (m) return { ovr: m[1], tier: m[2].trim() };
      }
    }
    const m = (root.innerText || '').match(/\b(\d{2,3})\s*OVR\b[ \t]*([^\n]*)/i);
    return m ? { ovr: m[1], tier: m[2].trim() } : null;
  };
  // linha da tabela, mesmo quando o site não usa <tr>: o ancestral largo e baixo
  const rowOf = (a) => {
    const r = a.closest('tr, [role="row"]');
    if (r) return r;
    let el = a;
    for (let i = 0; i < 8 && el.parentElement; i++) {
      el = el.parentElement;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 500 && rect.height > 0 && rect.height < 160) return el;
    }
    return null;
  };
  // primeiro número sozinho depois do nome, na linha (a coluna OVR vem logo depois de NAME)
  const firstNumberAfter = (row, a) => {
    if (!row) return '';
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let after = false;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!after) { if (a.contains(n) || (a.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) after = !a.contains(n); continue; }
      const t = n.textContent.trim();
      if (/^\d{2,3}$/.test(t) && +t >= 40 && +t <= 150) return t;
    }
    return '';
  };
  const readFutgg = () => {
    for (const [id, a] of links()) {
      if (players[id] && players[id].img) continue;
      const img = a.querySelector('img[alt]');
      const alt = (img.getAttribute('alt') || '').trim();
      const m = alt.match(/^(.*?)\s+-\s+(\d{2,3})(?:\s+-\s+(.*))?$/);
      const src = img.currentSrc || img.src || '';
      players[id] = {
        name: m ? m[1].trim() : alt, ovr: m ? m[2] : '', tier: m && m[3] ? m[3].trim() : '', sub: '',
        href: a.href,
        // sem o "/cdn-cgi/image/width=300/" o site entrega a imagem no tamanho original
        img: src.replace(/\/cdn-cgi\/image\/[^/]+\//, '/'),
        imgSmall: src,
      };
    }
  };
  const read = () => {
    if (futgg) return readFutgg();
    for (const [id, a] of links()) {
      const p = players[id] || (players[id] = { name: '', ovr: '', sub: '', tier: '', href: a.href });
      if (!p.ovr) {
        const ct = cardText(a) || cardText(rowOf(a));
        if (ct && !p.ovr) p.ovr = ct.ovr;
      }
      const l = lines(a);
      if (!p.name && l[0]) { p.name = l[0]; p.sub = l[1] || ''; }
      if (!p.name) {
        const row = a.closest('tr, [role="row"], li');
        const rl = lines(row).filter((x) => /[a-z]/i.test(x) && !/^\d/.test(x));
        if (rl[0]) { p.name = rl[0]; p.sub = rl[1] || ''; }
      }
      if (p.name && !p.sub) {
        const cl = lines(a.closest('td, [role="cell"], [role="gridcell"]'));
        if (cl[0] === p.name && cl[1]) p.sub = cl[1];
      }
      if (!p.ovr) p.ovr = ovrOf(a);
      if (!p.ovr) p.ovr = firstNumberAfter(rowOf(a), a);
    }
  };
  const tries = firstPage ? 80 : 60; // até 30 s para a lista aparecer
  for (let t = 0; t < tries; t++) {
    const k = links().map((x) => x[0]).sort().join(',');
    if (k && k !== prevKey) break;
    await wait(500);
  }
  window.scrollTo(0, 0);
  await wait(300);
  read();
  let stable = futgg ? 3 : 0, lastH = -1; // fut.gg: as 30 cartas já vêm na página, não precisa rolar
  if (futgg) { await wait(700); read(); }
  let bottoms = 0;
  for (let step = 0; step < 300 && stable < 3 && bottoms < 8 && Date.now() < deadline; step++) {
    window.scrollBy(0, Math.max(300, window.innerHeight * 0.8));
    await wait(600);
    read();
    const h = document.documentElement.scrollHeight;
    const atBottom = window.innerHeight + window.scrollY >= h - 5;
    stable = atBottom && h === lastH ? stable + 1 : 0;
    if (atBottom) bottoms++; // algo na página (anúncio, imagem) muda de tamanho sem parar: chega
    lastH = h;
  }
  read();
  let game = '';
  if (futgg) {
    // /pt-br/26/jogadores/ = FC 26; a lista do jogo atual (/pt-br/jogadores/) não tem o ano no
    // endereço, mas o link de cada carta tem (27-84154969)
    const y = location.pathname.match(/\/(\d{2})\/(?:jogadores|players)\//);
    const fromLink = Object.values(players).map((p) => (p.href.match(FUTGG_LINK) || [])[1]).find(Boolean);
    const year = y ? y[1] : fromLink;
    game = year ? `FC ${year}` : 'FC';
  } else if (/futbin\./i.test(location.hostname)) {
    const y = location.pathname.match(/^\/(\d{2})\//);
    game = y ? `FC ${y[1]}` : 'FC';
  } else {
    const fromUrl = location.pathname.match(/\/players\/(\d{2})(?:\/|$)/);
    const fromText = (document.body.innerText.match(/NBA 2K\s?(\d{2})/i) || [])[1];
    const year = fromUrl ? fromUrl[1] : fromText;
    game = year ? `NBA 2K${year}` : '';
  }
  const foundTxt = (document.body.innerText.match(/Found:?\s*([\d.,]+)\s*players/i) || [])[1];
  return {
    players,
    total: foundTxt ? parseInt(foundTxt.replace(/[.,]/g, ''), 10) : 0,
    // fut.gg mostra 30 cartas por página: uma página com menos é a última
    lastPage: futgg && Object.keys(players).length > 0 && Object.keys(players).length < FUTGG_PAGE_SIZE,
    key: Object.keys(players).sort().join(','),
    game,
    origin: location.origin,
  };
}

// List page: clicks the "next page" control. Returns false when there is none.
function clickNext() {
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cls = (el) => (typeof el.className === 'string' ? el.className : '');
  const isDisabled = (el) => el.disabled || el.getAttribute('aria-disabled') === 'true' ||
    /\bdisabled\b/i.test(cls(el)) || !!el.closest('[aria-disabled="true"], .disabled');
  const label = (el) => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`.toLowerCase();
  const els = [...document.querySelectorAll('a, button, [role="button"]')].filter(visible);
  const lowest = (list) => list.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];

  let next = lowest(els.filter((el) => {
    const t = (el.innerText || '').trim().toLowerCase();
    return /^(next|next page|próxima|próximo|proxima|proximo|›|»|>|→|>>)$/.test(t) ||
      /\bnext\b|próxim|proxim/.test(label(el)) || /(^|[\s_-])next([\s_-]|$)/i.test(cls(el));
  }));
  if (!next) {
    const current = els.find((el) => /^\d+$/.test((el.innerText || '').trim()) &&
      (el.getAttribute('aria-current') === 'page' || /\b(active|selected|current)\b/i.test(cls(el)) ||
       /\b(active|selected|current)\b/i.test(cls(el.parentElement || el))));
    if (current) {
      const n = String(parseInt(current.innerText.trim(), 10) + 1);
      next = els.find((el) => (el.innerText || '').trim() === n);
    }
  }
  if (!next || isDisabled(next)) return false;
  next.scrollIntoView({ block: 'center' });
  next.click();
  return true;
}

// Player page: waits for the card image and returns {src, data}; data is a data: URL when readable.
async function findCardInPage(id, wantImage = true) {
  const ratioOk = (i) => i.naturalHeight / i.naturalWidth >= 1.15 && i.naturalHeight / i.naturalWidth <= 1.8;
  const asData = async (img) => {
    const src = img.currentSrc || img.src;
    try {
      const r = await fetch(src, { credentials: 'include', signal: AbortSignal.timeout(20000) });
      const blob = await r.blob();
      if (r.ok && blob.type.startsWith('image/')) {
        return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
      }
    } catch (e) {}
    try {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png');
    } catch (e) {}
    return null;
  };
  for (let t = 0; t < 40; t++) {
    const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth >= 150);
    let card = imgs.find((i) => (i.currentSrc || i.src).includes(id) && ratioOk(i));
    if (!card && t >= 12) {
      card = imgs.filter(ratioOk).sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0];
    }
    if (card) {
      // o site troca o título da aba depois de carregar ("Nome 99 OVR Tipo (Coleção)")
      for (let w = 0; w < 16 && !/OVR/i.test(document.title); w++) await new Promise((r) => setTimeout(r, 500));
      const label = [document.title, ...['alt', 'title', 'aria-label'].map((k) => card.getAttribute(k) || '')].find((v) => /OVR/i.test(v || '')) || '';
      return {
        src: card.currentSrc || card.src, data: wantImage ? await asData(card) : null, label, title: document.title,
        text: (document.body.innerText || '').slice(0, 300000),
      };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  // sem a imagem da carta, o texto da página ainda serve para os stats
  return wantImage ? null : { src: '', data: null, label: /OVR/i.test(document.title) ? document.title : '', title: document.title, text: (document.body.innerText || '').slice(0, 300000) };
}

// Player page (screenshot mode): finds the card on screen, scrolls it into view and
// returns its position. The card is the biggest upright box near the top that holds an image.
async function cardRectInPage() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const upright = (r) => r.width >= 120 && r.width <= 700 && r.height / r.width >= 1.15 && r.height / r.width <= 1.8;
  let card = null;
  for (let t = 0; t < 30 && !card; t++) {
    const boxes = [...document.querySelectorAll('[class*="card" i]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return upright(r) && r.top + window.scrollY < 1600 && el.querySelector('img');
    });
    card = boxes.sort((a, b) => {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    })[0] || null;
    if (!card && t >= 10) {
      card = [...document.images].filter((i) => i.complete && upright(i.getBoundingClientRect()))
        .sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0] || null;
    }
    if (!card) await wait(500);
  }
  if (!card) return null;
  card.scrollIntoView({ block: 'center', inline: 'center' });
  for (let t = 0; t < 20; t++) {
    if ([...card.querySelectorAll('img')].every((i) => i.complete)) break;
    await wait(250);
  }
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  await wait(600);
  const r = card.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight };
}

// Opens the player page as the visible tab, zooms so the card is big, and saves a cropped screenshot.
async function captureCard(href, fileBase) {
  const tab = await tabsApi.create({ url: href, active: true, windowId: workWindowId ?? undefined });
  try {
    await waitTabComplete(tab.id);
    try { await chrome.tabs.setZoomSettings(tab.id, { mode: 'automatic', scope: 'per-tab' }); } catch (e) {}
    let rect = await inTab(tab.id, cardRectInPage);
    if (!rect) return { error: 'carta não encontrada na página do jogador' };
    const zoom = Math.max(1, Math.min(2.5, Math.floor(Math.min((rect.vh - 40) / rect.h, (rect.vw - 40) / rect.w) * 4) / 4));
    if (zoom > 1) {
      try { await chrome.tabs.setZoom(tab.id, zoom); await sleep(800); rect = (await inTab(tab.id, cardRectInPage)) || rect; } catch (e) {}
    }
    const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const bmp = await createImageBitmap(await (await fetch(shot)).blob());
    const s = bmp.width / rect.vw;
    const sx = Math.max(0, Math.round(rect.x * s)), sy = Math.max(0, Math.round(rect.y * s));
    const w = Math.min(bmp.width - sx, Math.round(rect.w * s)), h = Math.min(bmp.height - sy, Math.round(rect.h * s));
    if (w < 50 || h < 50) return { error: 'a carta ficou fora da tela' };
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bmp, sx, sy, w, h, 0, 0, w, h);
    return await saveImageBlob(await canvas.convertToBlob({ type: 'image/png' }), fileBase);
  } catch (e) {
    return { error: 'erro ao tirar o print: ' + e.message };
  } finally {
    await tabsApi.remove(tab.id).catch(() => {});
    if (workTabId != null) await tabsApi.update(workTabId, { active: true }).catch(() => {});
  }
}

const isScreenshotSite = (origin) => /futbin\./i.test(origin || '');

// ---------- helpers ----------

async function inTab(tabId, func, args = [], timeoutMs = 150000) {
  for (let i = 0; ; i++) {
    try {
      let timer;
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('a página não respondeu a tempo')), timeoutMs); });
      const [{ result }] = await Promise.race([chrome.scripting.executeScript({ target: { tabId }, func, args }), timeout])
        .finally(() => clearTimeout(timer));
      return result;
    } catch (e) {
      if (i >= 4 || /a tempo/.test(e.message)) throw e;
      await sleep(1500);
    }
  }
}

async function waitTabComplete(tabId, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete') return;
    await sleep(500);
  }
}

async function findCardViaTab(origin, id, href, wantImage = true) {
  const opts = { url: href || `${origin}/player/${id}`, active: false };
  if (workWindowId != null) opts.windowId = workWindowId;
  const tab = await tabsApi.create(opts);
  try {
    await waitTabComplete(tab.id);
    const found = await inTab(tab.id, findCardInPage, [id, wantImage]);
    if (found) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['pairs.js'] });
        found.pairs = await inTab(tab.id, () => statPairsFrom(document.body), [], 30000);
      } catch (e) { found.pairs = []; }
      if (found.text) pageTextCache.set(id, { text: found.text, pairs: found.pairs, title: found.title });
    }
    return found;
  } catch (e) {
    return null;
  } finally {
    tabsApi.remove(tab.id).catch(() => {});
  }
}

function waitDownload(downloadId) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = async () => {
      if (finished) return;
      finished = true;
      chrome.downloads.onChanged.removeListener(onChg);
      const [d] = await chrome.downloads.search({ id: downloadId });
      resolve(d || null);
    };
    const onChg = (d) => { if (d.id === downloadId && d.state && d.state.current !== 'in_progress') finish(); };
    chrome.downloads.onChanged.addListener(onChg);
    chrome.downloads.search({ id: downloadId }).then(([d]) => { if (d && d.state !== 'in_progress') finish(); });
  });
}

// Returns null on success, or a short reason. Anything that is not an image is deleted.
async function tryDownload(url, filename) {
  let downloadId;
  try {
    downloadId = await chrome.downloads.download({ url, filename, conflictAction: 'overwrite', saveAs: false });
  } catch (e) {
    return 'erro: ' + e.message;
  }
  const d = await waitDownload(downloadId);
  if (!d) return 'download sumiu';
  if (d.state !== 'complete') return 'falhou (' + (d.error || d.state) + ')';
  if (!(d.mime || '').startsWith('image/')) {
    try { await chrome.downloads.removeFile(downloadId); } catch (e) {}
    try { await chrome.downloads.erase({ id: downloadId }); } catch (e) {}
    return 'não é imagem (' + (d.mime || 'tipo desconhecido') + ')';
  }
  return null;
}

async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function blobToDataUrl(blob) {
  return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
}

const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

// Saves an image unless an identical one was saved before. Returns {file} | {dup: file} | {error}.
async function saveImageBlob(blob, fileBase) {
  const hash = await sha256(await blob.arrayBuffer());
  const { hashes = {} } = await chrome.storage.local.get('hashes');
  if (hashes[hash]) return { dup: hashes[hash] };
  const file = `${fileBase}.${MIME_EXT[blob.type] || 'png'}`;
  const reason = await tryDownload(await blobToDataUrl(blob), file);
  if (reason) return { error: reason };
  hashes[hash] = file;
  await chrome.storage.local.set({ hashes });
  return { file };
}

// Gets the image itself so it can be compared before saving. If the site does not let the
// extension read it, falls back to a plain download (then duplicates can't be detected).
async function saveFromUrl(url, fileBase) {
  let r;
  try {
    r = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(45000) });
  } catch (e) {
    const file = `${fileBase}.${extOf(url)}`;
    const reason = await tryDownload(url, file);
    return reason ? { error: reason } : { file };
  }
  if (!r.ok) return { error: `o site respondeu ${r.status}` };
  const blob = await r.blob();
  if (!blob.type.startsWith('image/')) return { error: `não é imagem (${blob.type || 'tipo desconhecido'})` };
  return saveImageBlob(blob, fileBase);
}

async function saveFromDataUrl(dataUrl, fileBase) {
  return saveImageBlob(await (await fetch(dataUrl)).blob(), fileBase);
}

async function logError(id, name, url, reason) {
  const { errors = [] } = await chrome.storage.local.get('errors');
  errors.push({ id, name, url: (url || '').slice(0, 300), reason });
  await chrome.storage.local.set({ errors: errors.slice(-20) });
}

function cardBase(id, p, game, folder) {
  const parts = [safeName(p.name), p.ovr, safeName(p.tier), String(id).replace(/^[a-z]+:/, '')].filter(Boolean);
  return `${folder}/${safeName(game) || 'Outros'}/${parts.join(' - ')}`;
}

// "Kelsey Plum 99 OVR Invincible (MyTEAM Premium Pack Drop 7) - 2KDB": overall, tipo e coleção
function parseCardTitle(text) {
  const m = (text || '').match(/\b(\d{2,3})\s*OVR\b\s*([^()|]*?)\s*(?:\(([^)]*)\))?\s*(?:[-|–].*)?$/i);
  if (!m) return null;
  const tier = (m[2] || '').replace(/^[\s()\[\]\-–|:,.]+|[\s()\[\]\-–|:,.]+$/g, '');
  return { ovr: m[1], tier: /[a-z]/i.test(tier) ? tier : '', set: (m[3] || '').trim() };
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

// Lê só o título da página do jogador (sem abrir aba) para saber o tipo da carta.
async function cardInfoFromTitle(href) {
  try {
    const r = await fetch(href, { credentials: 'include', signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const html = await r.text();
    pageHtmlCache.set(href, html);
    const t = html.match(/<title[^>]*>([^<]*)<\/title>/i) || html.match(/property=["']og:title["'][^>]*content=["']([^"']*)/i);
    if (!t) return { raw: '(página sem título)' };
    const raw = decodeEntities(t[1]).trim();
    return { raw, ...(parseCardTitle(raw) || {}) };
  } catch (e) {
    return null;
  }
}

function fillFromTitle(p, info) {
  if (!info) return false;
  if (info.tier && !/[a-z]/i.test(info.tier)) info.tier = '';
  let changed = false;
  if (!p.ovr && info.ovr) { p.ovr = info.ovr; changed = true; }
  if (!p.tier && info.tier) { p.tier = info.tier; changed = true; }
  if (info.set && (!p.sub || /^season \d+$/i.test(p.sub))) { p.sub = info.set; changed = true; }
  return changed;
}

// Versão do leitor de stats. Os stats do NBA lidos antes da versão 2 vinham com os números trocados
// entre atributos; essas cartas são lidas de novo sozinhas.
const STATS_VERSION = 3; // 3: Shot Close/Mid/3pt do 2kdb e sem o "Durability" errado
function needStats(c) {
  if (!c || !c.stats) return true;
  return /^NBA/i.test(c.game || '') && c.statsV !== STATS_VERSION;
}

function progressText() {
  const parts = [];
  if (stats.ok || !stats.withStats) parts.push(`${stats.ok} cartas baixadas`);
  if (stats.withStats) parts.push(`${stats.withStats} com stats`);
  if (stats.dup) parts.push(`${stats.dup} repetidas puladas`);
  if (stats.failed) parts.push(`${stats.failed} imagens falharam`);
  if (stats.noStats) parts.push(`${stats.noStats} sem stats`);
  return parts.join(', ');
}

let missingStatsNotes = 0;
async function noteMissingStats(id, name, origin) {
  if (missingStatsNotes >= 3) return;
  missingStatsNotes++;
  await logError(id, name, '', isScreenshotSite(origin) ? 'stats do futbin ainda não são lidos (use o 2kdb ou o fut.gg)' : 'stats não encontrados na página do jogador');
}

// Avisa (até 3 vezes por rodada) quando o tipo da carta não foi achado, com o título lido.
let missingTierNotes = 0;
async function noteMissingTier(id, name, title) {
  if (missingTierNotes >= 3) return;
  missingTierNotes++;
  await logError(id, name, '', `tipo da carta não encontrado. Título da página: "${(title || 'vazio').slice(0, 160)}"`);
}

// ---------- stats dos jogadores ----------
// Texto da página do jogador guardado ao abrir/baixar a página (para não abrir duas vezes)
const pageTextCache = new Map();
const pageHtmlCache = new Map();
function clearPageCaches() { pageTextCache.clear(); pageHtmlCache.clear(); }

async function fetchHtml(href) {
  if (pageHtmlCache.has(href)) return pageHtmlCache.get(href);
  try {
    const r = await fetch(href, { credentials: 'include', signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const html = await r.text();
    pageHtmlCache.set(href, html);
    return html;
  } catch (e) { return null; }
}

function htmlToText(html) {
  return decodeEntities(html
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    // tags de texto corrido (negrito, link...) somem; qualquer outra tag vira quebra de linha
    .replace(/<\/?(a|b|i|em|strong|small|sup|sub|abbr|u|font)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '\n')).replace(/[ \t]+/g, ' ');
}

// Atributos do NBA 2K (MyTEAM), na ordem em que o jogo mostra
const NBA_ATTRS = [
  'Close Shot', 'Mid-Range Shot', 'Three-Point Shot', 'Free Throw', 'Shot IQ', 'Offensive Consistency',
  'Speed', 'Agility', 'Strength', 'Vertical', 'Stamina', 'Hustle', 'Overall Durability',
  'Layup', 'Standing Dunk', 'Driving Dunk', 'Post Hook', 'Post Fade', 'Post Control', 'Draw Foul', 'Hands',
  'Pass Accuracy', 'Ball Handle', 'Speed with Ball', 'Pass IQ', 'Pass Vision',
  'Interior Defense', 'Perimeter Defense', 'Steal', 'Block', 'Lateral Quickness', 'Help Defense IQ',
  'Pass Perception', 'Defensive Consistency', 'Offensive Rebound', 'Defensive Rebound', 'Intangibles', 'Potential',
];
const NBA_ALIASES = { 'mid range shot': 'Mid-Range Shot', 'midrange shot': 'Mid-Range Shot', '3pt shot': 'Three-Point Shot',
  'three point shot': 'Three-Point Shot', '3-point shot': 'Three-Point Shot',
  'speed w/ ball': 'Speed with Ball', 'speed with the ball': 'Speed with Ball', 'help defensive iq': 'Help Defense IQ',
  'offensive rebounding': 'Offensive Rebound', 'defensive rebounding': 'Defensive Rebound', 'post moves': 'Post Control' };
const NBA_INFO = { position: 'posição', positions: 'posição', height: 'altura', weight: 'peso', wingspan: 'envergadura',
  team: 'time', archetype: 'arquétipo', build: 'arquétipo', jersey: 'camisa', college: 'universidade' };

// Nome de atributo → nome padrão, aceitando outras escritas ("3PT Shot", "Mid Range", "Lateral Quick."...)
const NBA_KEY = (() => {
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const m = new Map(NBA_ATTRS.map((a) => [norm(a), a]));
  for (const [k, v] of Object.entries(NBA_ALIASES)) m.set(norm(k), v);
  const extra = {
    // no 2kdb: "Shot Close", "Shot Mid", "Shot 3pt"
    'Close Shot': ['close', 'closeshooting', 'closerange', 'closerangeshot', 'shotclose'],
    'Mid-Range Shot': ['midrange', 'midrangeshot', 'midrangeshooting', 'mid', 'midshot', 'shotmid', 'shotmidrange'],
    'Three-Point Shot': ['3pt', '3ptshot', '3pointshot', '3point', 'threepoint', 'threept', 'threepointshot', '3pointer', 'threepointer', '3ptshooting', 'shot3pt', 'shotthree', 'shot3', 'shot3point'],
    'Free Throw': ['ft', 'freethrows'],
    'Layup': ['layups', 'driving layup', 'drivinglayup'],
    'Pass Accuracy': ['passacc', 'passingaccuracy', 'passaccuracy'],
    'Pass IQ': ['passingiq'],
    'Pass Vision': ['passingvision', 'vision'],
    'Ball Handle': ['ballhandling', 'handle', 'balhandle'],
    'Lateral Quickness': ['lateralquick', 'lateral', 'lateralquickness'],
    'Overall Durability': ['overalldurability'],
    'Speed with Ball': ['speedwball', 'speedwithball', 'speedwiththeball'],
    'Help Defense IQ': ['helpdefiq', 'helpdefenseiq', 'helpdefensiveiq', 'helpd'],
    'Interior Defense': ['interiordef', 'interiord'],
    'Perimeter Defense': ['perimeterdef', 'perimeterd'],
    'Defensive Consistency': ['defconsistency', 'defensiveconsist'],
    'Offensive Consistency': ['offconsistency', 'offensiveconsist'],
    'Offensive Rebound': ['offrebound', 'offensivereb', 'oreb'],
    'Defensive Rebound': ['defrebound', 'defensivereb', 'dreb'],
  };
  for (const [v, ks] of Object.entries(extra)) for (const k of ks) m.set(norm(k), v);
  return (label) => m.get(norm(label || ''));
})();

// Atributos a partir dos pares achados pela estrutura da página (pairs.js)
function statsFromPairs(pairs) {
  const out = {};
  for (const [label, val] of pairs || []) {
    // "True OVR" do 2kdb (nota real da carta, calculada pelo site)
    if (/^true\s*ovr$/i.test(label.trim())) { if (out['True OVR'] == null) out['True OVR'] = val; continue; }
    const key = NBA_KEY(label);
    if (key && out[key] == null && val >= 0 && val <= 120) out[key] = val;
  }
  return NBA_ATTRS.filter((a) => out[a] != null).length >= 5 ? out : null;
}

// Posição, altura, peso... do texto (isso o leitor por texto acerta); atributos pela estrutura
function stats2kFrom(text, pairs) {
  const byText = statsFrom2k(text) || {};
  const info = {};
  for (const k of Object.values(NBA_INFO)) if (byText[k] != null) info[k] = byText[k];
  const attrs = statsFromPairs(pairs);
  if (attrs) return { ...info, ...attrs };
  // sem pares (página montada de outro jeito): fica com o texto, que pode errar a ordem
  return Object.keys(byText).length ? byText : null;
}

// Na primeira carta de cada busca, salva o que a página mostrou (stats-exemplo.txt), para conferir.
let statsSampleSaved = false;
async function saveStatsSample(id, p, folder, game, title, pairs, text, st) {
  if (statsSampleSaved || !folder) return;
  statsSampleSaved = true;
  const body = [
    `Carta: ${p.name} (${id}) ${p.href || ''}`, `Título: ${title || ''}`, '',
    '== Stats salvos ==', JSON.stringify(st, null, 1), '',
    '== Pares achados na página (nome → número) ==', ...(pairs || []).map(([l, v]) => `${l} → ${v}`), '',
    '== Texto da página ==', (text || '').slice(0, 15000),
  ].join('\n');
  await saveTextFile(`${folder}/${safeName(game) || 'Outros'}/stats-exemplo.txt`, body, 'text/plain');
}

// Lê "Close Shot 99" / "Close Shot\n99" / "99\nClose Shot" do texto da página do jogador do 2kdb
function statsFrom2k(text) {
  const lines = (text || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const byName = new Map(NBA_ATTRS.map((a) => [a.toLowerCase(), a]));
  for (const [k, v] of Object.entries(NBA_ALIASES)) byName.set(k, v);
  const out = {};
  const num = (x) => (/^\d{2,3}$/.test(x || '') && +x <= 120 ? +x : null);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = l.match(/^([A-Za-z][A-Za-z0-9 .'\/-]{1,30}?)\s*[:\-]?\s+(\d{2,3})$/) || l.match(/^(\d{2,3})\s+([A-Za-z][A-Za-z0-9 .'\/-]{1,30})$/);
    let name, val;
    if (m) { if (/^\d/.test(m[1])) { name = m[2]; val = +m[1]; } else { name = m[1]; val = +m[2]; } }
    else { name = l; val = num(lines[i + 1]) ?? num(lines[i - 1]); }
    const key = byName.get((name || '').toLowerCase().replace(/\s+/g, ' ').trim());
    if (key && val != null && val <= 120 && out[key] == null) out[key] = val;
    const info = NBA_INFO[(l.replace(/:$/, '')).toLowerCase()];
    if (info && out[info] == null && lines[i + 1] && lines[i + 1].length <= 40) out[info] = lines[i + 1];
    const im = l.match(/^(Position|Height|Weight|Wingspan|Team|Archetype)\s*:\s*(.{1,40})$/i);
    if (im && out[NBA_INFO[im[1].toLowerCase()]] == null) out[NBA_INFO[im[1].toLowerCase()]] = im[2].trim();
  }
  const n = NBA_ATTRS.filter((a) => out[a] != null).length;
  return n >= 5 ? out : null;
}

// Posições do FC pelo número que o fut.gg guarda (EA)
const FC_POS = ['GOL', 'LIB', 'ADD', 'LD', 'ZAD', 'ZAG', 'ZAE', 'LE', 'ADE', 'VOD', 'VOL', 'VOE', 'MD', 'MCD', 'MC', 'MCE', 'ME',
  'MAD', 'MEI', 'MAE', 'SAD', 'SA', 'SAE', 'PD', 'ATD', 'ATA', 'ATE', 'PE'];
const FC_POS_EN = { GK: 'GOL', RWB: 'ADD', RB: 'LD', CB: 'ZAG', LB: 'LE', LWB: 'ADE', CDM: 'VOL', RM: 'MD', CM: 'MC', LM: 'ME',
  CAM: 'MEI', RF: 'SAD', CF: 'SA', LF: 'SAE', RW: 'PD', ST: 'ATA', LW: 'PE' };
const FC_ATTRS = [
  ['Acceleration', 'Aceleração'], ['SprintSpeed', 'Pique'], ['Positioning', 'Posicionamento'], ['Finishing', 'Finalização'],
  ['ShotPower', 'Força do chute'], ['LongShots', 'Chute de longe'], ['Volleys', 'Voleio'], ['Penalties', 'Pênaltis'],
  ['Vision', 'Visão'], ['Crossing', 'Cruzamento'], ['FkAccuracy', 'Falta'], ['ShortPassing', 'Passe curto'],
  ['LongPassing', 'Passe longo'], ['Curve', 'Curva'], ['Agility', 'Agilidade'], ['Balance', 'Equilíbrio'],
  ['Reactions', 'Reação'], ['BallControl', 'Controle de bola'], ['Dribbling', 'Drible'], ['Composure', 'Compostura'],
  ['Interceptions', 'Interceptação'], ['HeadingAccuracy', 'Cabeceio'], ['DefensiveAwareness', 'Noção defensiva'],
  ['StandingTackle', 'Dividida em pé'], ['SlidingTackle', 'Carrinho'], ['Jumping', 'Impulsão'], ['Stamina', 'Fôlego'],
  ['Strength', 'Força'], ['Aggression', 'Agressividade'], ['GkDiving', 'GOL Elasticidade'], ['GkHandling', 'GOL Manejo'],
  ['GkKicking', 'GOL Chute'], ['GkReflexes', 'GOL Reflexos'], ['GkPositioning', 'GOL Posicionamento'],
];

const STAT_ORDER = [
  'nome completo', 'apelido', 'posição', 'outras posições', 'pé', 'dribles', 'perna ruim', 'altura', 'peso', 'envergadura', 'nascimento',
  'clube', 'time', 'liga', 'nação', 'raridade', 'arquétipo', 'camisa', 'universidade', 'estilo de corrida', 'True OVR',
  'RIT', 'FIN', 'PAS', 'DRI', 'DEF', 'FIS', 'ELA', 'MAN', 'CHU', 'REF', 'VEL', 'POS',
  ...FC_ATTRS.map((a) => a[1]), ...NBA_ATTRS,
];

// fut.gg: a página da carta traz os dados dela num objeto "eaId:<id>,evolutionId:..." dentro do HTML
function statsFromFutgg(html, eaId) {
  if (!html) return null;
  let i = html.indexOf(`eaId:${eaId},evolutionId`);
  if (i < 0) i = html.indexOf(`"eaId":${eaId},"evolutionId"`);
  if (i < 0) return null;
  const seg = html.slice(i, i + 20000).replace(/"(\w+)":/g, '$1:');
  const val = (k) => {
    const m = seg.match(new RegExp(`[,{]${k}:(-?\\d+(?:\\.\\d+)?|"[^"]*"|null|!0|!1|true|false)`));
    if (!m || m[1] === 'null') return null;
    if (m[1][0] === '"') return m[1].slice(1, -1);
    if (m[1] === '!0' || m[1] === 'true') return true;
    if (m[1] === '!1' || m[1] === 'false') return false;
    return +m[1];
  };
  const named = (k) => { const m = seg.match(new RegExp(`[,{]${k}:(?:\\$R\\[\\d+\\]=)?\\{[^{}]*?name:"([^"]*)"`)); return m ? m[1] : null; };
  const out = {};
  const full = [val('firstName'), val('lastName')].filter((x) => typeof x === 'string' && x.trim()).join(' ');
  if (full) out['nome completo'] = full;
  const nick = val('nickname') ?? val('commonName');
  if (typeof nick === 'string' && nick.trim() && nick !== full) out.apelido = nick;
  const pos = val('position');
  if (pos != null) out['posição'] = FC_POS[pos] || String(pos);
  // (o primeiro valor de cada campo é o desta carta; os da mesma página para outras cartas vêm depois)
  const alt = seg.match(/alternativePositions:(?:\$R\[\d+\]=)?\[([^\]]*)\]/);
  if (alt) out['outras posições'] = alt[1].replace(/"/g, '').split(',').filter(Boolean).map((x) => FC_POS_EN[x] || x).join(' ');
  const foot = val('foot');
  if (foot != null) out['pé'] = foot === 1 ? 'direito' : foot === 2 ? 'esquerdo' : String(foot);
  const put = (label, k) => { const v = val(k); if (v != null && v !== '') out[label] = v; };
  put('dribles', 'skillMoves'); put('perna ruim', 'weakFoot'); put('altura', 'height'); put('peso', 'weight');
  put('nascimento', 'dateOfBirth'); put('estilo de corrida', 'accelerateType');
  const club = named('club'), league = named('league'), nation = named('nation'), rarity = named('rarity');
  if (club) out.clube = club; else put('clube', 'uniqueClubSlug');
  if (league) out.liga = league;
  if (nation) out['nação'] = nation;
  if (rarity) out.raridade = rarity;
  const gk = (out['posição'] === 'GOL');
  const face = gk
    ? [['ELA', 'gkFaceDiving'], ['MAN', 'gkFaceHandling'], ['CHU', 'gkFaceKicking'], ['REF', 'gkFaceReflexes'], ['VEL', 'gkFaceSpeed'], ['POS', 'gkFacePositioning']]
    : [['RIT', 'facePace'], ['FIN', 'faceShooting'], ['PAS', 'facePassing'], ['DRI', 'faceDribbling'], ['DEF', 'faceDefending'], ['FIS', 'facePhysicality']];
  for (const [label, k] of face) put(label, k);
  let n = 0;
  for (const [k, label] of FC_ATTRS) { const v = val(`attribute${k}`); if (v != null) { out[label] = v; n++; } }
  return n >= 5 || out.RIT != null || out.ELA != null ? out : null;
}

// Stats de uma carta. 2kdb: página do jogador (baixada; se vier sem os números, aberta numa aba).
// fut.gg: página da carta. futbin: ainda não.
async function getStats(id, p, origin, folder, game) {
  if (/fut\.gg/i.test(origin || '') || p.img) {
    const html = p.href ? await fetchHtml(p.href) : null;
    return statsFromFutgg(html, String(id).replace(/^[a-z]+:/, ''));
  }
  if (isScreenshotSite(origin)) return null;
  let st = null, src = null;
  const cached = pageTextCache.get(id);
  if (cached) { src = cached; st = stats2kFrom(cached.text, cached.pairs); }
  if ((!st || !statsFromPairs(src && src.pairs)) && p.href) {
    const html = await fetchHtml(p.href);
    if (html) {
      let pairs = [];
      try {
        await ensureOffscreen();
        const r = await chrome.runtime.sendMessage({ type: 'statPairs', html });
        pairs = (r && r.pairs) || [];
      } catch (e) {}
      const t = html.match(/<title[^>]*>([^<]*)<\/title>/i);
      const title = t ? decodeEntities(t[1]) : '';
      const st2 = stats2kFrom(htmlToText(html), pairs);
      if (st2 && (!st || statsFromPairs(pairs))) { st = st2; src = { text: htmlToText(html), pairs, title }; }
      if (!p.tier && title) fillFromTitle(p, parseCardTitle(title));
    }
  }
  if (!st || !statsFromPairs(src && src.pairs) || !p.tier) {
    const found = await findCardViaTab(origin, id, p.href, false);
    if (found) {
      fillFromTitle(p, parseCardTitle(found.label || found.title));
      const st3 = stats2kFrom(found.text, found.pairs);
      if (st3 && (!st || statsFromPairs(found.pairs))) { st = st3; src = { text: found.text, pairs: found.pairs, title: found.title }; }
    }
  }
  if (st) await saveStatsSample(id, p, folder, game, src && src.title, src && src.pairs, src && src.text, st);
  return st;
}

// Downloads one card. Returns {file} when saved, {dup: file} when an identical image
// already exists, or {error}.
async function downloadCard(id, p, game, origin, folder) {
  let fileBase = cardBase(id, p, game, folder);
  if (p.img) {
    // fut.gg: a lista já traz a imagem da carta pronta (tamanho original; se falhar, a menor)
    let res = await saveFromUrl(p.img, fileBase);
    if (res.error && p.imgSmall && p.imgSmall !== p.img) res = await saveFromUrl(p.imgSmall, fileBase);
    if (res.error) await logError(id, p.name, p.img, res.error);
    return res;
  }
  if (isScreenshotSite(origin)) {
    const res = await captureCard(p.href || `${origin}/player/${id}`, fileBase);
    if (res.error) await logError(id, p.name, p.href, res.error);
    return res;
  }
  let res = { error: 'sem imagem' }, lastUrl = '';
  // o tipo da carta (Galaxy Opal, Invincible…) só aparece na página do jogador: primeiro pelo
  // título da página baixada; se não vier, abrindo a página (o título final é montado no navegador)
  let titleSeen = '';
  if (!p.tier && p.href) {
    const info = await cardInfoFromTitle(p.href);
    titleSeen = info?.raw || '';
    if (fillFromTitle(p, info)) fileBase = cardBase(id, p, game, folder);
  }
  const needPage = !p.tier;
  if (template && !needPage) {
    lastUrl = template.pre + id + template.post;
    res = await saveFromUrl(lastUrl, fileBase);
    if (!res.error) return res;
  }
  const found = await findCardViaTab(origin, id, p.href);
  if (!found) {
    res = { error: 'carta não encontrada na página do jogador' };
  } else {
    lastUrl = found.src;
    if (fillFromTitle(p, parseCardTitle(found.label))) fileBase = cardBase(id, p, game, folder);
    if (!p.tier) await noteMissingTier(id, p.name, found.title || titleSeen);
    res = found.data ? await saveFromDataUrl(found.data, fileBase) : { error: 'sem imagem' };
    if (res.error) res = await saveFromUrl(found.src, fileBase);
    const i = found.src.indexOf(id);
    if (!res.error && i >= 0) template = { pre: found.src.slice(0, i), post: found.src.slice(i + id.length) };
    if (!res.error) return res;
  }
  await logError(id, p.name, lastUrl, res.error);
  return res;
}

// Saves <folder>/<game>/cartas.csv listing every card of that game (opens in Excel).
async function saveCatalog(game, folder) {
  const { catalog = {} } = await chrome.storage.local.get('catalog');
  const rows = Object.entries(catalog).filter(([, c]) => c.game === game)
    .sort((a, b) => (parseInt(b[1].ovr, 10) || 0) - (parseInt(a[1].ovr, 10) || 0));
  if (!rows.length) return;
  // colunas de stats: todas as que apareceram nas cartas deste jogo, na ordem em que vieram
  // (na ordem do jogo: dados do jogador, os 6 principais e depois os atributos; o resto no fim)
  const seenCols = new Set();
  for (const [, c] of rows) for (const k of Object.keys(c.stats || {})) seenCols.add(k);
  const statCols = STAT_ORDER.filter((k) => seenCols.has(k)).concat([...seenCols].filter((k) => !STAT_ORDER.includes(k)));
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const head = ['id', 'nome', 'overall', 'tipo', 'carta', 'arquivo', 'repetida', ...statCols].map((h) => (/[;"]/.test(h) ? esc(h) : h));
  const csv = '﻿' + [head.join(';')]
    .concat(rows.map(([id, c]) => [String(id).replace(/^[a-z]+:/, ''), c.name, c.ovr, c.tier, c.sub, (c.file || '').split('/').pop(), c.dup ? 'sim' : '',
      ...statCols.map((k) => (c.stats || {})[k])].map(esc).join(';')))
    .join('\r\n');
  const dir = `${folder}/${safeName(game) || 'Outros'}`;
  await saveTextFile(`${dir}/cartas.csv`, csv, 'text/csv');
  // a mesma lista em JSON (mais fácil para o jogo ler os stats)
  const json = JSON.stringify({
    jogo: game, atualizado: new Date().toISOString(),
    cartas: rows.map(([id, c]) => ({
      id: String(id).replace(/^[a-z]+:/, ''), nome: c.name, overall: parseInt(c.ovr, 10) || null, tipo: c.tier || null,
      carta: c.sub || null, arquivo: (c.file || '').split('/').pop() || null, repetida: !!c.dup, stats: c.stats ? Object.fromEntries(statCols.filter((k) => c.stats[k] != null).map((k) => [k, c.stats[k]])) : null,
    })),
  }, null, 1);
  await saveTextFile(`${dir}/cartas.json`, json, 'application/json');
}

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  try {
    await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS', 'DOM_PARSER'],
      justification: 'montar a lista de cartas para salvar e ler os stats da página do jogador' });
  } catch (e) {
    if (!/single offscreen|already/i.test(e.message)) throw e;
  }
}

// Salva um arquivo de texto em Downloads. Pequeno: direto (data:). Grande (milhares de cartas com
// stats): o Chrome não aceita endereços data: tão longos, então uma página escondida da extensão
// monta o arquivo (blob:) e ele é baixado de lá.
async function saveTextFile(filename, text, mime) {
  const opts = { filename, conflictAction: 'overwrite', saveAs: false };
  if (text.length < 300000) {
    try { await chrome.downloads.download({ ...opts, url: `data:${mime};charset=utf-8,` + encodeURIComponent(text) }); } catch (e) {}
    return;
  }
  try {
    await ensureOffscreen();
    const url = await chrome.runtime.sendMessage({ type: 'makeBlob', text, mime: `${mime};charset=utf-8` });
    const id = await chrome.downloads.download({ ...opts, url });
    await waitDownload(id);
    chrome.runtime.sendMessage({ type: 'revokeBlob', url }).catch(() => {});
  } catch (e) {
    await logError('lista', filename.split('/').pop(), '', 'não consegui salvar: ' + e.message);
  }
}

// Records what the list tab is showing, so the user can send a screenshot of the error list.
async function logPageProblem(tabId, pageNo, reason) {
  let url = '', text = '';
  try {
    const info = await inTab(tabId, () => ({
      url: location.href,
      text: (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 250),
    }));
    url = info.url; text = info.text;
  } catch (e) {
    try { url = (await chrome.tabs.get(tabId)).url; } catch (e2) {}
    text = 'a aba travou (' + e.message + ')';
  }
  await logError('lista', `Página ${pageNo} da lista`, url, `${reason}. A página mostrava: "${text || 'nada'}"`);
}

// Reads the list page; if it is broken or empty, reloads the tab and tries again.
async function collectWithRecovery(tabId, prevKey, firstPage, pageNo, attempts = 3) {
  for (let attempt = 0; attempt < attempts && !stopRequested; attempt++) {
    if (attempt > 0) {
      await logPageProblem(tabId, pageNo, 'sem jogadores na página');
      reloads++;
      slowDown();
      await waitWithCountdown(Math.round(pageDelayMs / 1000), (s) =>
        `A página ${pageNo} veio vazia (o site pode estar segurando pedidos rápidos). Recarregando em ${s}s (tentativa ${attempt})...`);
      lastPageLoad = Date.now();
      try { await chrome.tabs.reload(tabId); } catch (e) {}
      await sleep(3000);
    }
    try {
      await waitTabComplete(tabId);
      const res = await inTab(tabId, collectPage, [attempt > 0 ? '' : prevKey, firstPage || attempt > 0]);
      if (Object.keys(res.players).length) {
        if (attempt === 0) speedUp();
        return { res, reloaded: attempt > 0 };
      }
    } catch (e) {}
  }
  return null;
}

// Ritmo entre páginas da lista: mínimo de 4 s; dobra (até 60 s) quando uma página vem vazia e
// volta aos poucos quando as páginas carregam de novo.
const MIN_PAGE_DELAY_MS = 4000;
const MAX_PAGE_DELAY_MS = 60000;
let pageDelayMs = MIN_PAGE_DELAY_MS;
let lastPageLoad = 0;
function slowDown() { pageDelayMs = Math.min(MAX_PAGE_DELAY_MS, pageDelayMs * 2); }
function speedUp() { pageDelayMs = Math.max(MIN_PAGE_DELAY_MS, Math.round(pageDelayMs * 0.85)); }

// Lista de jogadores: 2kdb.net/players/27, futbin.com/27/players, fut.gg/pt-br/jogadores/
// (no fut.gg, /jogadores/<nome>/27-123/ é a página de uma carta, não a lista)
function isListPath(path) {
  return /\/players(\/|$)/.test(path) && !/\/players\/[^/]+\/\d{2}-\d+/.test(path) || /\/jogadores\/?$/.test(path);
}

// ---------- continuar sozinho ----------
// Se o Chrome desligar a extensão no meio (acontece quando um passo demora demais), ela volta
// sozinha e continua da página onde estava. A memória das cartas já lidas fica guardada, então nada
// é baixado ou lido de novo.
async function saveResume(patch) {
  const { resume } = await chrome.storage.local.get('resume');
  if (!resume && !patch.kind) return;
  await chrome.storage.local.set({ resume: Object.assign(resume || {}, patch) });
}

function workWindowOptions(url) {
  return isScreenshotSite(url)
    ? { url, focused: false, state: 'normal', width: 1100, height: 950 }
    : { url, focused: false, state: 'minimized' };
}

async function runResume(r, folder, limits) {
  // a janela que a extensão tinha aberto para a busca interrompida (nunca a do usuário)
  if (r.windowId) await winApi.remove(r.windowId).catch(() => {});
  const win = await winApi.create(workWindowOptions(r.url));
  workWindowId = win.id;
  await saveResume({ windowId: win.id });
  const tabId = win.tabs[0].id;
  try {
    await sleep(1500);
    reloads = 0;
    await processList(tabId, folder, { maxPages: limits.maxPages });
    if (r.kind === 'years') {
      const urlFor = SITE_LIST_URL[r.site] || SITE_LIST_URL['2kdb'];
      const rest = (r.years || []).slice(1);
      for (let i = 0; i < rest.length && !stopRequested; i++) {
        await saveResume({ years: rest.slice(i), url: urlFor(rest[i]) });
        await tabsApi.update(tabId, { url: urlFor(rest[i]) });
        await sleep(1500);
        reloads = 0;
        await processList(tabId, folder, limits);
      }
    }
  } finally {
    if (!endNote) winApi.remove(win.id).catch(() => {});
  }
}

let resumeChecked = false; // uma vez por vida do service worker (o alarme e o início chamam)
async function resumeIfInterrupted() {
  if (resumeChecked || running) return;
  resumeChecked = true;
  const { status, resume } = await chrome.storage.local.get(['status', 'resume']);
  if (running || !status || !status.running) return;
  if (!resume || !resume.url || (resume.tries || 0) >= 5) {
    await chrome.storage.local.remove('resume');
    await chrome.storage.local.set({ status: { running: false, text: 'A busca foi interrompida. Clique de novo para continuar: ela pula o que já tem.' } });
    return;
  }
  resume.tries = (resume.tries || 0) + 1;
  await chrome.storage.local.set({ resume });
  await chrome.storage.local.set({ status: { running: false, text: `A busca foi interrompida; continuando de onde parou (${resume.url.replace(/^https?:\/\/(www\.)?/, '')})...` } });
  startJob((folder, limits) => runResume(resume, folder, limits), { keepResume: true });
}

// Goes to ?page=N+1 on list pages that keep the page number in the address.
async function gotoNextPage(tabId) {
  try {
    const u = new URL((await chrome.tabs.get(tabId)).url);
    if (!isListPath(u.pathname)) return false;
    const cur = parseInt(u.searchParams.get('page') || '1', 10) || 1;
    u.searchParams.set('page', String(cur + 1));
    // não pedir páginas em sequência rápida: o site (e o Cloudflare) devolve página vazia
    const wait = lastPageLoad + pageDelayMs + Math.random() * 2000 - Date.now();
    if (wait > 1000) await waitWithCountdown(Math.ceil(wait / 1000), (s) => `Esperando ${s}s antes da próxima página, para não sobrecarregar o site...`);
    else if (wait > 0) await sleep(wait);
    lastPageLoad = Date.now();
    await saveResume({ url: u.toString() });
    await tabsApi.update(tabId, { url: u.toString() });
    await sleep(2000);
    return true;
  } catch (e) {
    return false;
  }
}

// Waits while showing a countdown; the status updates also keep the extension awake.
async function waitWithCountdown(seconds, textFor) {
  for (let s = seconds; s > 0 && !stopRequested; s -= 5) {
    await setStatus(textFor(s));
    await sleep(Math.min(5, s) * 1000);
  }
}

// Reads the list in tabId page by page, downloading each page's cards before moving on.
// If a page breaks, it reloads; when that sends it back to page 1, it clicks forward again,
// skipping pages already handled.
async function processList(tabId, folder, limits = {}) {
  workTabId = tabId;
  try { await saveResume({ url: (await chrome.tabs.get(tabId)).url }); } catch (e) {}
  const maxPages = parseInt(limits.maxPages, 10) || 0;
  // lidas a cada carta: mudar a opção no popup vale na hora, mesmo com a busca já rodando
  const wantImages = () => liveWant.images;
  const wantStats = () => liveWant.stats;
  const startPage = parseInt(limits.startPage, 10) || 0;
  if (startPage > 1) {
    try {
      const u = new URL((await chrome.tabs.get(tabId)).url);
      u.searchParams.set('page', String(startPage));
      await tabsApi.update(tabId, { url: u.toString() });
      await sleep(1500);
    } catch (e) {}
  }
  let prevKey = '';
  let pagesDone = 0;
  let skips = 0;
  let clickedNext = false;
  let usingUrl = false;
  let listTotal = 0;
  let peeked = false;
  let waitRounds = 0;
  const seen = new Set();
  const games = new Set();
  try {
    for (let iter = 0; iter < 5000 && !stopRequested; iter++) {
      const pageNo = pagesDone + 1;
      if (reloads > 15) { endNote = `Parou na página ${pageNo}: o site travou muitas vezes. Rode de novo para continuar.`; break; }
      await setStatus(`Lendo a página ${pageNo} da lista...`);
      quietEmpty = usingUrl;
      const got = await collectWithRecovery(tabId, prevKey, iter === 0, pageNo, usingUrl ? 2 : 3);
      if (!got) {
        if (stopRequested) break;
        if (usingUrl && pagesDone > 0) {
          if (listTotal && seen.size >= Math.max(listTotal - 5, listTotal * 0.99)) break; // got everybody: the list is over
          if (!listTotal) {
            // Size unknown: peek at the next page. Empty too means the list is over.
            if (peeked) break;
            peeked = true;
            await logPageProblem(tabId, pageNo, 'página vazia; pulando para a próxima para ver se a lista acabou');
            await gotoNextPage(tabId);
            continue;
          }
          if (waitRounds < 3) {
            waitRounds++;
            await logPageProblem(tabId, pageNo, `sem jogadores (${seen.size} de ${listTotal} pegos até aqui)`);
            await waitWithCountdown(60, (s) => `O site parou de responder na página ${pageNo}. Tentando de novo em ${s}s (${waitRounds}/3)...`);
            try { await chrome.tabs.reload(tabId); } catch (e) {}
            await sleep(3000);
            reloads = 0;
            continue;
          }
        }
        if (!stopRequested) {
          await logPageProblem(tabId, pageNo, 'a página não carregou nem recarregando');
          endNote = `Parou na página ${pageNo}: a página não carregou. Veja "Ver erros" e me manda um print.`;
        }
        break;
      }
      const res = got.res;
      peeked = false;
      waitRounds = 0;
      if (res.total) listTotal = res.total;
      if (got.reloaded) skips = pagesDone + 2;
      prevKey = res.key;
      const game = res.game || 'Outros';
      games.add(game);
      await chrome.storage.local.set({ origin: res.origin });
      const fresh = Object.keys(res.players).filter((id) => !seen.has(id));
      if (fresh.length) {
        pagesDone++;
        fresh.forEach((id) => seen.add(id));
        const { downloaded = {}, catalog = {} } = await chrome.storage.local.get(['downloaded', 'catalog']);
        for (const id of fresh) {
          const p = res.players[id];
          catalog[id] = Object.assign(catalog[id] || {}, { game, name: p.name, ovr: p.ovr, tier: p.tier, sub: p.sub });
        }
        await chrome.storage.local.set({ catalog });
        const todo = fresh.filter((id) => (wantImages() && !downloaded[id]) || (wantStats() && needStats(catalog[id])));
        for (let i = 0; i < todo.length && !stopRequested; i++) {
          const id = todo[i];
          const pl = res.players[id];
          await setStatus(`${game} · página ${pageNo} · carta ${i + 1} de ${todo.length} · total: ` + progressText());
          clearPageCaches();
          if (wantImages() && !downloaded[id]) {
            const r = await downloadCard(id, pl, game, res.origin, folder);
            if (r.file || r.dup) {
              if (r.file) stats.ok++; else stats.dup++;
              downloaded[id] = true;
              catalog[id].file = r.file || r.dup;
              catalog[id].dup = !!r.dup;
            } else {
              stats.failed++;
            }
          }
          if (wantStats() && needStats(catalog[id])) {
            const st = await getStats(id, pl, res.origin, folder, game);
            if (st) { catalog[id].stats = st; catalog[id].statsV = STATS_VERSION; stats.withStats++; }
            else { stats.noStats++; await noteMissingStats(id, pl.name, res.origin); }
          }
          Object.assign(catalog[id], { name: pl.name, ovr: pl.ovr, tier: pl.tier, sub: pl.sub });
          // grava de 10 em 10 (gravar a lista inteira a cada carta fica lento com milhares de cartas)
          if (i % 10 === 9 || i === todo.length - 1) await chrome.storage.local.set({ downloaded, catalog });
          // uma carta por vez, com folga para o site (no fut.gg a imagem vem do servidor de imagens: pausa menor)
          await sleep(res.players[id].img ? 150 : 500);
        }
        await saveResume({ tries: 0 });
        const all = Object.values(catalog);
        await chrome.storage.local.set({ downloaded, catalog, counts: { cartas: all.length, stats: all.filter((c) => !needStats(c)).length } });
        // a cada 5 páginas, atualiza cartas.csv / cartas.json (dá para conferir sem esperar acabar)
        if (pagesDone % 5 === 0) await saveCatalog(game, folder);
      } else {
        // Same players as before: either the list ended, or we are catching up after a reload.
        if (skips <= 0) {
          if (pagesDone > 0 && clickedNext) {
            await logPageProblem(tabId, pageNo, 'depois de clicar em "próxima", a página mostrou os mesmos jogadores');
            endNote = `Parou na página ${pageNo}: depois de clicar em "próxima", a lista não mudou. Veja "Ver erros" e me manda um print.`;
          }
          break;
        }
        skips--;
        await setStatus(`Voltando para a página ${pageNo} depois de recarregar...`);
      }
      if (stopRequested) break;
      if (maxPages && pagesDone >= maxPages) { endNote = ''; break; }
      // já pegou todos os jogadores que o site diz ter: não abre uma página a mais
      if (listTotal && seen.size >= listTotal) break;
      if (res.lastPage) break;
      // The site keeps the page number in the address (?page=N): go straight to the next one.
      if (await gotoNextPage(tabId)) {
        usingUrl = true;
        clickedNext = false;
        continue;
      }
      let clicked = false;
      clickedNext = false;
      try { clicked = await inTab(tabId, clickNext); clickedNext = clicked; } catch (e) { clicked = true; /* page broke: recover next round */ }
      if (!clicked) break;
      await sleep(1500);
    }
  } finally {
    for (const g of games) await saveCatalog(g, folder);
  }
}

const SITE_LIST_URL = {
  '2kdb': (y) => `https://2kdb.net/players/${y}`,
  futbin: (y) => `https://www.futbin.com/${y}/players`,
  // o jogo atual fica em /pt-br/jogadores/ (com /27/ o site dá erro); os anteriores têm o ano
  futgg: (y) => (String(y) === FUTGG_CURRENT ? 'https://www.fut.gg/pt-br/jogadores/' : `https://www.fut.gg/pt-br/${y}/jogadores/`),
};
const FUTGG_CURRENT = '27';

async function runYears(site, years, folder, limits) {
  const urlFor = SITE_LIST_URL[site] || SITE_LIST_URL['2kdb'];
  const win = await winApi.create({ url: urlFor(years[0]), focused: true });
  workWindowId = win.id;
  await chrome.storage.local.set({ resume: { kind: 'years', windowId: win.id } });
  const tabId = win.tabs[0].id;
  try {
    for (let i = 0; i < years.length && !stopRequested; i++) {
      await saveResume({ kind: 'years', site, years: years.slice(i), url: urlFor(years[i]) });
      if (i > 0) {
        await tabsApi.update(tabId, { url: urlFor(years[i]) });
        await sleep(1500);
      }
      reloads = 0;
      await processList(tabId, folder, limits);
    }
  } finally {
    if (!endNote) winApi.remove(win.id).catch(() => {});
  }
}

// O que baixar (popup: "Imagens das cartas" / "Stats de cada jogador"), sempre o valor atual
let liveWant = { images: true, stats: true };
chrome.storage.onChanged.addListener((ch) => {
  if (ch.wantImages) liveWant.images = ch.wantImages.newValue !== false;
  if (ch.wantStats) liveWant.stats = ch.wantStats.newValue !== false;
});

async function startJob(job, opts = {}) {
  if (running) return false;
  if (!opts.keepResume) await chrome.storage.local.remove('resume');
  // vigia: se o Chrome desligar a extensão no meio da busca, este alarme a acorda e ela continua
  chrome.alarms.create('job-watch', { periodInMinutes: 0.5 });
  running = true;
  stopRequested = false;
  template = null;
  stats = { ok: 0, failed: 0, dup: 0, withStats: 0, noStats: 0 };
  missingTierNotes = 0;
  missingStatsNotes = 0;
  statsSampleSaved = false;
  reloads = 0;
  endNote = '';
  await chrome.storage.local.set({ errors: [] });
  let final = '';
  let clean = false;
  try {
    const { folder, startPage, maxPages, wantImages = true, wantStats = true } =
      await chrome.storage.local.get(['folder', 'startPage', 'maxPages', 'wantImages', 'wantStats']);
    liveWant = { images: wantImages !== false, stats: wantStats !== false };
    await job(safeFolder(folder), { startPage, maxPages });
    clean = !endNote && !stopRequested;
    final = `${stopRequested ? 'Parado.' : endNote ? '' : 'Pronto!'} ${progressText()}` +
      (stats.failed || stats.noStats ? ' (rode de novo para tentar só essas).' : '.') +
      (endNote && !stopRequested ? ' ' + endNote : '');
  } catch (e) {
    final = `Erro: ${e.message}. ${stats.ok} cartas baixadas até aqui; rode de novo para continuar.`;
  } finally {
    running = false;
    await chrome.storage.local.remove('resume');
    chrome.alarms.clear('job-watch');
    workWindowId = null;
    workTabId = null;
    await setStatus(final);
  }
  return clean;
}

// ---------- modo automático ----------
// Com o modo ligado, toda lista de jogadores aberta (2kdb.net/players/27, futbin.com/27/players…)
// é baixada sozinha, numa janela à parte, sem mexer na aba do usuário. Cada lista é verificada de
// novo a cada RECHECK_HOURS; só o que é novo é baixado (número do jogador + conteúdo da imagem).
const RECHECK_HOURS = 12;
const autoQueue = [];

/** Endereço da lista sem o número da página (os filtros do futbin continuam). */
function listBase(url) {
  try {
    const u = new URL(url);
    u.searchParams.delete('page');
    u.hash = '';
    return u.toString();
  } catch (e) { return null; }
}

async function autoEnabled() {
  const { autoMode = true } = await chrome.storage.local.get('autoMode');
  return autoMode;
}

async function enqueueAuto(url) {
  const base = listBase(url);
  if (!base || !isListPath(new URL(base).pathname) || !(await autoEnabled())) return;
  const { lastRun = {} } = await chrome.storage.local.get('lastRun');
  if (lastRun[base] && Date.now() - lastRun[base] < RECHECK_HOURS * 3600e3) return;
  if (autoQueue.includes(base)) return;
  autoQueue.push(base);
  runAutoQueue();
}

async function runAutoQueue() {
  while (!running && autoQueue.length) {
    const base = autoQueue[0];
    const futbin = isScreenshotSite(base);
    if (futbin && !(await chrome.permissions.contains({ origins: ['<all_urls>'] }))) {
      autoQueue.shift();
      await setStatus('Modo automático: para o futbin, clique uma vez no ícone da extensão e permita os prints das cartas.');
      continue;
    }
    // 2kdb e fut.gg: janela minimizada (não aparece). futbin: janela comum sem foco, porque o print da carta
    // só sai de uma janela visível.
    const win = await winApi.create(futbin
      ? { url: base, focused: false, state: 'normal', width: 1100, height: 950 }
      : { url: base, focused: false, state: 'minimized' });
    let clean = false;
    try {
      clean = await startJob(async (folder, limits) => {
        workWindowId = win.id;
        await chrome.storage.local.set({ resume: { kind: 'list', windowId: win.id } });
        return processList(win.tabs[0].id, folder, { maxPages: limits.maxPages });
      });
    } finally {
      winApi.remove(win.id).catch(() => {});
      autoQueue.shift();
    }
    if (clean) {
      const { lastRun = {} } = await chrome.storage.local.get('lastRun');
      lastRun[base] = Date.now();
      await chrome.storage.local.set({ lastRun });
    }
  }
}

/** Procura listas abertas em qualquer janela e coloca na fila (ao iniciar e de hora em hora). */
async function scanOpenLists() {
  if (!(await autoEnabled())) return;
  const tabs = await chrome.tabs.query({ url: ['https://2kdb.net/players/*', 'https://www.futbin.com/*/players*', 'https://www.fut.gg/*'] });
  for (const t of tabs) if (t.url && t.windowId !== workWindowId) await enqueueAuto(t.url);
}

chrome.alarms.create('auto-recheck', { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'auto-recheck') scanOpenLists();
  else if (a.name === 'job-watch') { if (running) return; resumeIfInterrupted().then(async () => { if (!running) chrome.alarms.clear('job-watch'); }); }
});
chrome.runtime.onStartup.addListener(scanOpenLists);
// o service worker acabou de (re)começar: se havia uma busca rodando, ela foi interrompida
setTimeout(() => resumeIfInterrupted().catch(() => {}), 2000);
chrome.runtime.onInstalled.addListener(scanOpenLists);

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'listOpen') {
    // a lista aberta pela própria extensão (janela de trabalho) não conta
    if (sender.tab && sender.tab.windowId !== workWindowId) enqueueAuto(msg.url);
  } else if (msg.type === 'autoChanged') {
    scanOpenLists();
  } else if (msg.type === 'list') {
    startJob(async (folder, limits) => {
      workWindowId = msg.windowId;
      await chrome.storage.local.set({ resume: { kind: 'list' } });
      return processList(msg.tabId, folder, limits);
    });
  } else if (msg.type === 'years') {
    startJob((folder, limits) => runYears(msg.site, msg.years, folder, limits));
  } else if (msg.type === 'ping') {
    // o popup foi aberto (isso também acorda a extensão; ver resumeIfInterrupted)
  } else if (msg.type === 'stop') {
    stopRequested = true;
    autoQueue.length = 0;
  }
});
