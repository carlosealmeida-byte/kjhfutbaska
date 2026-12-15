// Draft Rivals — Início e Perfil (Etapa 3, direção "Noite de jogo").
// Tudo o que aparece vem do servidor: melhor carta, últimas cartas, moedas e níveis reais.
// Sem perfil, o palco mostra a entrada; sem cartas, mostra o primeiro pacote (nada inventado).

import { renderCard, attachTilt, importedArtOn, setImportedArt } from './card.js';
import { loginPanel } from './packs.js';

const SPORTS = ['football', 'basketball'];
const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
// Linhas de campo e de quadra (desenho próprio) para as entradas dos esportes.
const PITCH = '<svg viewBox="0 0 200 170" aria-hidden="true" fill="none" stroke="#22c58b" stroke-width="2"><rect x="10" y="10" width="180" height="150"/><line x1="100" y1="10" x2="100" y2="160"/><circle cx="100" cy="85" r="26"/><rect x="10" y="50" width="30" height="70"/><rect x="160" y="50" width="30" height="70"/></svg>';
const COURT = '<svg viewBox="0 0 200 170" aria-hidden="true" fill="none" stroke="#ff7a2e" stroke-width="2"><rect x="10" y="10" width="180" height="150"/><line x1="100" y1="10" x2="100" y2="160"/><circle cx="100" cy="85" r="22"/><path d="M10 40h40a45 45 0 0 1 0 90H10"/><path d="M190 40h-40a45 45 0 0 0 0 90h40"/></svg>';

async function sportData(api, sport) {
  const [col, opens] = await Promise.all([
    api(`/api/${sport}/collection?limit=1`).catch(() => null),
    api(`/api/${sport}/openings?limit=4`).catch(() => []),
  ]);
  return { sport, best: col?.cards?.[0]?.card ?? null, total: col?.total ?? 0, completion: col?.completion ?? null, opens };
}

/** Início: palco com a melhor carta + coluna com perfil, esportes, últimas cartas e atalhos. */
export async function homeView({ el, api, profiles, frame, view, cleanup, session, toast, route, SLUG, SPORT_NAME }) {
  frame(null);
  const health = await api('/api/health').catch(() => null);
  const card = (c, size) => renderCard(c, profiles.for(c.rarity), { size });
  const logged = !!session.user;
  const data = logged ? await Promise.all(SPORTS.map((s) => sportData(api, s))) : [];
  const by = Object.fromEntries(data.map((d) => [d.sport, d]));
  const prog = session.progress ?? {};

  // ---- palco
  const stage = el('div', { class: 'hm-stage' });
  if (!logged) {
    stage.append(el('div', { class: 'hm-copy' }, el('span', { class: 'eyebrow' }, 'Pacotes, draft e duelos com amigos'),
      el('h1', { class: 'hm-title' }, 'Draft', el('br'), el('span', {}, 'Rivals'))),
    el('div', { class: 'hm-login' }, await loginPanel({ el, api, session, onDone: () => route() })));
  } else {
    const best = data.map((d) => d.best).filter(Boolean).sort((a, b) => b.overall - a.overall)[0];
    const bestSport = best?.sport ?? 'football';
    const daily = SPORTS.filter((s) => prog[s]?.daily_available);
    const dailyBtn = daily.length ? el('button', { class: 'btn-sec', onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        let got = 0;
        for (const s of daily) got += (await api(`/api/${s}/daily`, { method: 'POST', body: {} })).coins_earned ?? 0;
        toast(`Bônus diário: +${fmt(got)} moedas`);
        await session.refresh(); route();
      } catch (err) { toast(err.message); b.disabled = false; }
    } }, 'Pegar bônus diário') : null;
    if (best) {
      stage.append(
        el('div', { class: 'hm-copy' }, el('span', { class: 'eyebrow' }, 'Sua melhor carta'),
          el('h1', { class: `hm-title ${best.sport === 'basketball' ? 'bk' : ''}` }, best.player_name.split(' ').slice(-1)[0]),
          el('p', { class: 'muted' }, [best.rarity?.name, best.position, best.team?.name].filter(Boolean).join(' · '))),
        el('a', { class: 'hm-hero', href: `#/carta/${encodeURIComponent(best.id)}`, 'aria-label': `Ver ${best.player_name}` }, card(best, 330)),
        el('div', { class: 'hm-floor', 'aria-hidden': 'true' }));
    } else {
      stage.append(el('div', { class: 'hm-copy' }, el('span', { class: 'eyebrow' }, `Olá, ${session.user.display_name}`),
        el('h1', { class: 'hm-title' }, 'Seu primeiro', el('br'), 'pacote'),
        el('p', { class: 'muted' }, 'Você começa com moedas nos dois esportes. Abra um pacote para a sua melhor carta aparecer aqui.')));
    }
    stage.append(el('div', { class: 'hm-cta' },
      el('a', { class: `btn-main ${bestSport === 'basketball' ? 'bk' : ''}`, href: `#/${SLUG[bestSport]}/pacotes` }, 'Abrir pacote'), dailyBtn));
  }

  // ---- coluna
  const side = el('aside', { class: 'hm-side' });
  if (logged) {
    const lv = SPORTS.map((s) => `nível ${prog[s]?.level ?? 1} no ${SPORT_NAME[s].toLowerCase()}`).join(' · ');
    side.append(el('a', { class: 'hm-who', href: '#/perfil' }, el('span', { class: 'avatar', 'aria-hidden': 'true' }, session.user.display_name.slice(0, 1).toUpperCase()),
      el('span', {}, el('b', {}, session.user.display_name), el('small', {}, lv.charAt(0).toUpperCase() + lv.slice(1)))));
  }
  const portal = (sport) => {
    const p = el('a', { class: `hm-portal ${sport === 'basketball' ? 'bk' : 'fb'}`, href: `#/${SLUG[sport]}/pacotes` },
      el('span', { class: 'tag' }, sport === 'basketball' ? 'Arena' : 'Estádio'), el('b', {}, SPORT_NAME[sport]),
      el('span', { class: 'st' }, ...(logged
        ? [el('span', {}, el('b', {}, fmt(by[sport]?.total)), ' cartas suas'), el('span', {}, el('b', {}, fmt(prog[sport]?.coins)), ' moedas')]
        : [el('span', {}, el('b', {}, fmt(health?.sports?.[sport]?.cards)), ' cartas no jogo')])));
    p.insertAdjacentHTML('afterbegin', sport === 'basketball' ? COURT : PITCH);
    return p;
  };
  side.append(portal('football'), portal('basketball'));
  if (logged) {
    const recent = data.flatMap((d) => d.opens.flatMap((o) => o.items.filter((i) => i.card).map((i) => ({ ...i, at: o.opened_at }))))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.card.overall - a.card.overall)).slice(0, 5);
    if (recent.length) {
      side.append(el('section', { class: 'hm-sect' }, el('h4', {}, 'Últimas cartas', el('a', { href: `#/${SLUG[recent[0].card.sport]}/colecao` }, 'Coleção')),
        el('div', { class: 'hm-recent' }, recent.map((i) => el('a', { href: `#/carta/${encodeURIComponent(i.card.id)}`, title: `${i.card.player_name} · ${i.card.overall}` }, card(i.card, 62), el('span', {}, i.card.overall))))));
    }
    const sp = SLUG[recent[0]?.card.sport ?? 'football'];
    side.append(el('section', { class: 'hm-sect' }, el('h4', {}, 'Atalhos'), el('div', { class: 'hm-quick' },
      el('a', { href: `#/${sp}/draft` }, 'Draft', el('small', {}, 'monte um time')),
      el('a', { href: `#/${sp}/fatal` }, 'Fatal', el('small', {}, '1 contra 1')),
      el('a', { href: `#/${sp}/progresso` }, 'Missões', el('small', {}, 'do dia')),
      el('a', { href: `#/${sp}/amigos` }, 'Social', el('small', {}, 'salas e trocas')))));
  }
  view.replaceChildren(el('section', { class: 'hm' }, stage, side));
  cleanup.push(attachTilt(stage));
}

/** Perfil: quem está jogando, nível e moedas por esporte, ajustes e sair. */
export async function profileView({ el, api, frame, view, session, route, SLUG, SPORT_NAME }) {
  frame(null, 'perfil');
  if (!session.user) {
    view.replaceChildren(el('section', { class: 'pf-page' }, await loginPanel({ el, api, session, onDone: () => route() })));
    return;
  }
  const data = await Promise.all(SPORTS.map((s) => sportData(api, s)));
  const prog = session.progress ?? {};
  const arts = await api('/api/card-art').catch(() => null);
  const nArts = SPORTS.reduce((n, s) => n + (arts?.counts?.[s] ?? 0), 0);
  const block = (d) => {
    const p = prog[d.sport] ?? {};
    const c = d.completion;
    const pct = c?.percent ?? (c?.total ? Math.round(((c.owned ?? c.discovered ?? 0) / c.total) * 1000) / 10 : null);
    return el('section', { class: `pf-sport ${d.sport === 'basketball' ? 'bk' : 'fb'}` },
      el('h3', {}, SPORT_NAME[d.sport]),
      el('dl', {},
        el('div', {}, el('dt', {}, 'Nível'), el('dd', {}, fmt(p.level ?? 1))),
        el('div', {}, el('dt', {}, 'Moedas'), el('dd', {}, fmt(p.coins))),
        el('div', {}, el('dt', {}, 'Cartas'), el('dd', {}, fmt(d.total))),
        Number.isFinite(pct) ? el('div', {}, el('dt', {}, 'Coleção'), el('dd', {}, `${String(pct).replace('.', ',')}%`)) : null,
        (() => {
          // regra "só jogadores com a sua arte": liga sozinha com artes suficientes
          const a = arts?.art_only?.[d.sport];
          if (!a) return null;
          return el('div', { title: 'Com artes suficientes, pacotes, Draft, IA e Fatal usam só jogadores que têm a sua arte.' },
            el('dt', {}, 'Só com sua arte'),
            el('dd', {}, a.active ? `ligado (${fmt(a.players_with_art)} jogadores)` : `desligado (${fmt(a.players_with_art)} de ${a.min})`));
        })()),
      el('div', { class: 'pf-links' }, el('a', { href: `#/${SLUG[d.sport]}/progresso` }, 'Progresso e conquistas'), el('a', { href: `#/${SLUG[d.sport]}/colecao` }, 'Coleção')));
  };
  const artBox = nArts ? el('label', { class: 'pf-opt' }, el('input', { type: 'checkbox', checked: importedArtOn() ? true : null, onchange: (e) => { setImportedArt(e.target.checked); } }),
    el('span', {}, el('b', {}, `Usar minhas artes de carta (${fmt(nArts)})`), el('small', {}, 'Imagens baixadas pela extensão ou colocadas em minhas-cartas. Ficam só neste computador.'))) : null;
  view.replaceChildren(el('section', { class: 'pf-page' },
    el('header', { class: 'pf-head' }, el('span', { class: 'avatar big', 'aria-hidden': 'true' }, session.user.display_name.slice(0, 1).toUpperCase()),
      el('div', {}, el('h1', {}, session.user.display_name), el('p', { class: 'muted' }, `@${session.user.username}`))),
    el('div', { class: 'pf-sports' }, data.map(block)),
    el('section', { class: 'pf-settings' }, el('h3', {}, 'Ajustes'), artBox ?? el('p', { class: 'muted' }, 'Nenhuma arte de carta importada ainda. Use a extensão "Baixar Cartas" (veja Como adicionar cartas).'),
      el('button', { class: 'btn ghost', onclick: async () => { await session.logout(); route(); } }, 'Sair deste perfil'))));
}
