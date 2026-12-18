// Momentum e acontecimentos especiais (Prompt Master, seção 23). Módulo puro: recebe as etapas da
// quadra/campo na ordem em que acontecem e devolve os avisos curtos daquele momento. Só olha o que já
// aconteceu até ali (nunca o futuro), então não entrega o resultado. Cada etapa conta uma vez só,
// mesmo se a linha do tempo for refeita (o botão "só destaques").
import { clockAt } from './arena-timeline.js';

const keyBk = (st) => `${st.kind}:${st.t}:${st.id ?? ''}:${st.shot?.loc?.join?.(',') ?? ''}:${st.n ?? ''}`;

/**
 * Basquete: double-double e triple-double ao vivo, maior vantagem (a partir de 10, de 5 em 5),
 * recuperação de desvantagem (time que esteve 10+ atrás empata ou passa) e cesta no estouro do relógio.
 * Devolve { step(st) → [{ tag, line?, strip? }] }.
 */
export function bkMomentum(teamName = (s) => (s === 'h' ? 'Casa' : 'Fora'), playerName = (id) => id) {
  const seen = new Set();
  const box = {};
  const tens = {};
  const maxLead = [0, 0], worst = [0, 0], recovered = [false, false];
  const B = (id) => (box[id] ??= { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 });
  const doubles = (b) => ['pts', 'reb', 'ast', 'stl', 'blk'].filter((k) => b[k] >= 10).length;
  return {
    step(st) {
      if (!st || seen.has(keyBk(st))) return [];
      seen.add(keyBk(st));
      const out = [];
      const touched = [];
      if (st.kind === 'shot') {
        const x = st.shot;
        if (x.res === 'made') { B(x.id).pts += x.pts + (x.and1 ? 1 : 0); touched.push(x.id); if (x.ast) { B(x.ast).ast++; touched.push(x.ast); } }
        if (x.res === 'blk' && x.by) { B(x.by).blk++; touched.push(x.by); }
      } else if (st.kind === 'ft' && st.got) { B(st.id).pts += st.got; touched.push(st.id); }
      else if (st.kind === 'reb') { B(st.id).reb++; touched.push(st.id); }
      else if (st.kind === 'to' && st.by) { B(st.by).stl++; touched.push(st.by); }
      for (const id of touched) {
        const n = doubles(box[id]);
        if (n >= 2 && n > (tens[id] ?? 1)) {
          tens[id] = n;
          const what = n >= 3 ? 'triple-double' : 'double-double';
          const b = box[id];
          out.push({ tag: `${playerName(id)}: ${what}`, line: `${playerName(id)} chega ao ${what} (${b.pts} PTS · ${b.reb} REB · ${b.ast} AST)` });
        }
      }
      const scored = (st.kind === 'shot' && st.shot.res === 'made') || (st.kind === 'ft' && st.got);
      if (scored && st.sc) {
        const d = st.sc[0] - st.sc[1];
        for (const k of [0, 1]) {
          const lead = k === 0 ? d : -d;
          worst[k] = Math.max(worst[k], -lead);
          if (lead >= 10 && Math.floor(lead / 5) > Math.floor(maxLead[k] / 5)) out.push({ tag: `Maior vantagem: ${teamName(k ? 'a' : 'h')} +${lead}` });
          maxLead[k] = Math.max(maxLead[k], lead);
          if (!recovered[k] && worst[k] >= 10 && lead >= 0) {
            recovered[k] = true;
            out.push({ tag: lead > 0 ? `Virada: ${teamName(k ? 'a' : 'h')}` : `${teamName(k ? 'a' : 'h')} empata`,
              line: `${teamName(k ? 'a' : 'h')} esteve ${worst[k]} pontos atrás e ${lead > 0 ? 'virou' : 'empatou'}` });
          }
        }
        // cesta no estouro: a bola cai com 1 segundo ou menos no relógio do período
        if (st.kind === 'shot' && clockAt(Math.max(0, st.t - 1e-3)).left <= 1) {
          out.push({ tag: 'Cesta no estouro do relógio', line: `${playerName(st.shot.id)} acerta no estouro do relógio`, strip: { id: st.shot.id, big: 'BUZZER', what: 'Cesta no estouro do relógio' } });
        }
      }
      return out;
    },
  };
}

/**
 * Futebol: pressão ofensiva (3 finalizações do mesmo time em até 8 minutos, sem resposta), grande
 * chance (finalização de dentro da área, a até 11 m, que não entrou), virada, hat-trick e defesa
 * decisiva (de 75' em diante, com o jogo empatado ou por um gol).
 */
export function fbMomentum(teamName = (s) => (s === 'h' ? 'Casa' : 'Fora'), playerName = (id) => id) {
  const seen = new WeakSet();
  const goals = {};
  const recent = [];
  const lastPressure = { h: -99, a: -99 };
  const trailed = { h: false, a: false };
  let sc = [0, 0];
  return {
    step(st) {
      const p = st?.play;
      if (!p || seen.has(p) || p.k === 'pen') return [];
      seen.add(p);
      const out = [];
      if (p.k === 'goal' || p.k === 'chance') {
        recent.push({ m: p.m, s: p.s });
        while (recent.length && recent[0].m < p.m - 8) recent.shift();
        let run = 0;
        for (let k = recent.length - 1; k >= 0 && recent[k].s === p.s; k--) run++;
        if (run >= 3 && p.m - lastPressure[p.s] >= 15) {
          lastPressure[p.s] = p.m;
          out.push({ tag: `Pressão: ${teamName(p.s)}`, line: `${teamName(p.s)} finalizou ${run} vezes seguidas` });
        }
      }
      if (p.k === 'chance' && p.loc?.[0] <= 11) out.push({ line: `Grande chance de ${playerName(p.id)} (${p.res === 'defesa' ? 'o goleiro defende' : p.res === 'fora' ? 'para fora' : 'bloqueado'})` });
      if (p.k === 'chance' && p.res === 'defesa' && p.m >= 75 && Math.abs(sc[0] - sc[1]) <= 1) {
        out.push({ tag: 'Defesa decisiva', line: `Defesa decisiva${p.gk ? ` de ${playerName(p.gk)}` : ''} aos ${p.m}'` });
      }
      if (p.k === 'goal') {
        const before = sc;
        sc = p.sc;
        const k = p.s === 'h' ? 0 : 1;
        for (const s of ['h', 'a']) { const i = s === 'h' ? 0 : 1; if (sc[i] < sc[1 - i]) trailed[s] = true; }
        if (trailed[p.s] && sc[k] > sc[1 - k] && before[k] <= before[1 - k]) out.push({ tag: `Virada: ${teamName(p.s)}`, line: `${teamName(p.s)} vira o jogo` });
        goals[p.id] = (goals[p.id] ?? 0) + 1;
        if (goals[p.id] === 3) out.push({ tag: `Hat-trick de ${playerName(p.id)}`, strip: { id: p.id, big: 'HAT-TRICK', what: `${playerName(p.id)} faz o terceiro` } });
      }
      return out;
    },
  };
}
