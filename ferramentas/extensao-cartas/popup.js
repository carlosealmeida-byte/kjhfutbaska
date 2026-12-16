const $ = (id) => document.getElementById(id);
const YEARS = {
  '2kdb': { prefix: '2K', list: [27, 26, 25, 24, 23, 22, 21, 20] },
  futbin: { prefix: 'FC ', list: [27, 26, 25, 24, 23, 22] },
  futgg: { prefix: 'FC ', list: [27, 26, 25, 24, 23] },
};

function buildYears() {
  const site = YEARS[$('site').value];
  $('years').innerHTML = '';
  for (const y of site.list) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox" value="${y}" ${y === 27 ? 'checked' : ''}> ${site.prefix}${y}`;
    $('years').appendChild(label);
  }
}
$('site').addEventListener('change', () => { buildYears(); chrome.storage.local.set({ site: $('site').value }); });

async function saveSettings() {
  await chrome.storage.local.set({
    folder: $('folder').value, startPage: $('startPage').value, maxPages: $('maxPages').value,
  });
}
for (const id of ['folder', 'startPage', 'maxPages']) $(id).addEventListener('change', saveSettings);

$('autoMode').addEventListener('change', async () => {
  const on = $('autoMode').checked;
  await chrome.storage.local.set({ autoMode: on });
  // o futbin precisa da permissão de print; pedir agora, enquanto há um clique do usuário
  if (on) await chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false);
  chrome.runtime.sendMessage({ type: 'autoChanged' });
  render();
});

for (const id of ['wantImages', 'wantStats']) {
  $(id).addEventListener('change', () => {
    if (!$('wantImages').checked && !$('wantStats').checked) $(id === 'wantImages' ? 'wantStats' : 'wantImages').checked = true;
    chrome.storage.local.set({ wantImages: $('wantImages').checked, wantStats: $('wantStats').checked });
  });
}
chrome.storage.local.get(['wantImages', 'wantStats']).then((s) => {
  $('wantImages').checked = s.wantImages !== false;
  $('wantStats').checked = s.wantStats !== false;
});

chrome.storage.local.get(['site', 'startPage', 'maxPages']).then((s) => {
  if (s.site) $('site').value = s.site;
  if (s.startPage) $('startPage').value = s.startPage;
  if (s.maxPages) $('maxPages').value = s.maxPages;
  buildYears();
});

// The futbin cards are saved as screenshots, and Chrome only lets an extension take
// screenshots with the "all sites" permission. Ask for it only when futbin is used.
async function allowScreenshots() {
  const all = { origins: ['<all_urls>'] };
  if (await chrome.permissions.contains(all)) return true;
  const ok = await chrome.permissions.request(all).catch(() => false);
  if (!ok) $('status').textContent = 'Sem essa permissão a extensão não consegue tirar o print das cartas do futbin.';
  return ok;
}

async function render() {
  const { status = null, errors = [], downloaded = {}, folder, autoMode = true, lastRun = {}, counts = null } =
    await chrome.storage.local.get(['status', 'errors', 'downloaded', 'folder', 'autoMode', 'lastRun', 'counts']);
  $('autoMode').checked = autoMode;
  const runs = Object.entries(lastRun).sort((a, b) => b[1] - a[1]);
  $('autoInfo').textContent = autoMode && runs.length
    ? `Última lista completa: ${runs[0][0].replace(/^https?:\/\/(www\.)?/, '')} às ${new Date(runs[0][1]).toLocaleString('pt-BR')}`
    : '';
  if (folder && document.activeElement !== $('folder')) $('folder').value = folder;
  const busy = !!(status && status.running);
  $('status').textContent = status ? status.text : '';
  $('thisList').disabled = busy;
  $('allYears').disabled = busy;
  const img = Object.keys(downloaded).length;
  $('count').textContent = `Imagens baixadas: ${img}` +
    (counts && counts.cartas ? ` · Cartas na lista (cartas.csv): ${counts.cartas} · com stats: ${counts.stats}` : '');
  $('errors').hidden = errors.length === 0;
  if (errors.length && !busy) $('errors').open = true;
  $('errlist').textContent = errors.slice(-6).map((e) => `${e.name || e.id}: ${e.reason}\n${e.url}`).join('\n\n');
}


$('thisList').addEventListener('click', async () => {
  await saveSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const path = (() => { try { return new URL(tab.url).pathname; } catch (e) { return ''; } })();
  if (!tab || !(/\/players(\/|$)/.test(path) || /\/jogadores\/?$/.test(path))) {
    $('status').textContent = 'Abra primeiro a lista de jogadores (ex.: 2kdb.net/players/27, futbin.com/27/players ou fut.gg/pt-br/jogadores).';
    return;
  }
  if (/futbin\./i.test(tab.url) && !(await allowScreenshots())) return;
  chrome.runtime.sendMessage({ type: 'list', tabId: tab.id, windowId: tab.windowId });
});

$('allYears').addEventListener('click', async () => {
  await saveSettings();
  const years = [...document.querySelectorAll('#years input:checked')].map((i) => i.value);
  if (!years.length) { $('status').textContent = 'Marque pelo menos um jogo.'; return; }
  if ($('site').value === 'futbin' && !(await allowScreenshots())) return;
  chrome.runtime.sendMessage({ type: 'years', site: $('site').value, years });
});

$('stop').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'stop' }));
$('reset').addEventListener('click', async () => {
  await chrome.storage.local.remove(['downloaded', 'errors', 'catalog', 'hashes', 'counts', 'resume']);
  $('status').textContent = 'Pronto: na próxima vez ele baixa tudo de novo.';
});

// acorda a extensão: se uma busca foi interrompida pelo Chrome, ela continua
chrome.runtime.sendMessage({ type: 'ping' }).catch(() => {});
chrome.storage.onChanged.addListener(render);
render();
