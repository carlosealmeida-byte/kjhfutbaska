// Página escondida da extensão:
// - transforma texto grande (cartas.csv / cartas.json) num endereço blob: que o Chrome consegue baixar;
// - lê a página baixada de um jogador (HTML) e acha os pares atributo → número (pairs.js).
// O service worker da extensão não tem como fazer nenhuma das duas coisas sozinho.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'makeBlob') {
    reply(URL.createObjectURL(new Blob([msg.text], { type: msg.mime })));
  } else if (msg && msg.type === 'revokeBlob') {
    setTimeout(() => URL.revokeObjectURL(msg.url), 60000);
  } else if (msg && msg.type === 'statPairs') {
    try {
      const doc = new DOMParser().parseFromString(msg.html, 'text/html');
      reply({ pairs: statPairsFrom(doc.body), title: doc.title });
    } catch (e) {
      reply({ pairs: [], error: e.message });
    }
  }
});
