// Página escondida: transforma texto grande (cartas.csv / cartas.json) num endereço blob: que o
// Chrome consegue baixar. O service worker da extensão não tem como fazer isso sozinho.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'makeBlob') {
    reply(URL.createObjectURL(new Blob([msg.text], { type: msg.mime })));
  } else if (msg && msg.type === 'revokeBlob') {
    setTimeout(() => URL.revokeObjectURL(msg.url), 60000);
  }
});
