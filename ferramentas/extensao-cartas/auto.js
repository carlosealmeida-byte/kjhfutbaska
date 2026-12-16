// Modo automático: avisa a extensão quando uma lista de jogadores do 2kdb.net, futbin.com ou fut.gg é
// aberta. Quem decide se baixa (e quando) é o background.js; esta página não é alterada.
(() => {
  // 2kdb.net/players/27, futbin.com/27/players, fut.gg/pt-br/jogadores/ (não a página de uma carta)
  const isList = () => {
    const p = location.pathname;
    return (/\/players(\/|$)/.test(p) && !/\/players\/[^/]+\/\d{2}-\d+/.test(p)) || /\/jogadores\/?$/.test(p);
  };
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
