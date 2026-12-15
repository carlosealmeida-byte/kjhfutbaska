// Hub de WebSocket (Fase 9): avisos em tempo real das salas e das trocas.
//
// Protocolo (JSON), cliente → servidor:
//   {type:'watch', room_id, version}  acompanhar uma sala; se a versão do cliente for antiga
//                                     (ou ausente), o servidor manda o estado atual
//   {type:'unwatch', room_id}
//   {type:'ping'}
// servidor → cliente:
//   {type:'hello', user_id}           conexão aceita
//   {type:'room', room}               estado da sala (visão de quem recebe), com room.version
//   {type:'trades'}                   alguma troca sua mudou: recarregue a lista
//   {type:'error', message} | {type:'pong'}
//
// As ações (entrar, pronto, jogar...) vão pela API HTTP, que valida tudo; o hub só entrega o
// estado novo. Conexão: /ws?token=<sessão>. Quem cai e volta manda a última versão que viu.

import { WebSocketServer } from 'ws';

export function attachHub(server, { repos, rooms, trades, decorate = (x) => x }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const MAX_SOCKETS_PER_IP = 20;
  const sockets = new Set(); // ws com ws.userId e ws.rooms (Set de room ids)

  const send = (ws, msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
  const sendRoom = (ws, roomId) => {
    try { send(ws, { type: 'room', room: decorate(rooms.out(roomId, ws.userId)) }); } catch (e) { send(ws, { type: 'error', message: e.message }); }
  };
  const connectedIn = (roomId, userId) => [...sockets].some((s) => s.userId === userId && s.rooms.has(roomId));

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    // até 20 conexões ao vivo por aparelho da rede (o computador que hospeda não tem limite)
    const ip = req.socket.remoteAddress ?? '?';
    const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    if (!local && [...sockets].filter((s) => s.ip === ip).length >= MAX_SOCKETS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
    }
    const user = repos.users.userBySession(url.searchParams.get('token') ?? '');
    if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.userId = user.id;
      ws.ip = ip;
      ws.rooms = new Set();
      ws.alive = true;
      sockets.add(ws);
      send(ws, { type: 'hello', user_id: user.id });
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return send(ws, { type: 'error', message: 'Mensagem inválida' }); }
        if (msg?.type === 'ping') return send(ws, { type: 'pong' });
        if (msg?.type === 'watch' && typeof msg.room_id === 'string') {
          if (!rooms.isMember(msg.room_id, ws.userId)) return send(ws, { type: 'error', message: 'Sala não encontrada' });
          ws.rooms.add(msg.room_id);
          rooms.setConnected(msg.room_id, ws.userId, true); // muda a versão e avisa os outros
          if (msg.version == null || msg.version !== rooms.version(msg.room_id)) sendRoom(ws, msg.room_id);
          return;
        }
        if (msg?.type === 'unwatch' && typeof msg.room_id === 'string') {
          ws.rooms.delete(msg.room_id);
          if (!connectedIn(msg.room_id, ws.userId)) rooms.setConnected(msg.room_id, ws.userId, false);
          return;
        }
        send(ws, { type: 'error', message: 'Tipo de mensagem desconhecido' });
      });
      ws.on('close', () => {
        sockets.delete(ws);
        for (const roomId of ws.rooms) if (!connectedIn(roomId, ws.userId)) rooms.setConnected(roomId, ws.userId, false);
      });
    });
  });

  // Sala mudou: cada um recebe a SUA visão (no Fatal, a carta escondida muda conforme quem vê).
  const offRooms = rooms.onChange((roomId) => { for (const ws of sockets) if (ws.rooms.has(roomId)) sendRoom(ws, roomId); });
  const offInvites = rooms.onInvite((userIds) => { for (const ws of sockets) if (userIds.includes(ws.userId)) send(ws, { type: 'invites' }); });
  const offTrades = trades.onChange((userIds) => { for (const ws of sockets) if (userIds.includes(ws.userId)) send(ws, { type: 'trades' }); });

  // Conexões mortas (Wi-Fi caiu sem fechar): ping a cada 20 s, fecha quem não respondeu.
  const beat = setInterval(() => {
    for (const ws of sockets) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      try { ws.ping(); } catch { /* fechando */ }
    }
  }, 20000);
  beat.unref?.();
  server.on('close', () => { clearInterval(beat); offRooms(); offTrades(); offInvites(); for (const ws of sockets) ws.terminate(); wss.close(); });

  return { clients: () => sockets.size };
}
