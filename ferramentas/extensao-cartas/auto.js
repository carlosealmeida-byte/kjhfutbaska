// Modo automático: avisa a extensão quando uma lista de jogadores do 2kdb.net ou do futbin.com é
// aberta. Quem decide se baixa (e quando) é o background.js; esta página não é alterada.
(() => {
  const isList = () => /\/players(\/|$)/.test(location.pathname);
  let last = '';
  const tell = () => {
    if (!isList() || location.href === last) return;
    last = location.href;
    chrome.runtime.sendMessage({ type: 'listOpen', url: location.href }).catch(() => {});
  };
  tell();
  // o 2kdb troca de lista sem recarregar a página (ex.: NBA 2K27 → NBA 2K26)
  setInterval(tell, 3000);
})();
