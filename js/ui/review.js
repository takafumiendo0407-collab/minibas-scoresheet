// 試合後の振り返り画面と記録の修正
import { h, toast, ask } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { PLAY_TYPES, PLAY_LABELS, SHOT_TYPES, SHOT_ZONES, ZONE_LABELS, spotFits, removeEvent, replaceEvent, undo, quarterLabel, ownShots, hasSpot, nextUnplacedShot, insertEventAfter, onCourt, playerById, byNumber } from '../model.js';
import { boxScore, quarterScores, score, pct, shotChart } from '../stats.js';
import { courtSvg } from './court.js';
import { sendGame } from '../sync.js';
import { describe, pickShotSpot } from './game.js';

// ファウルの種類（スコアシートに書く記号）
const FOUL_TYPES = [['P', 'P（パーソナル）'], ['T', 'T（テクニカル）'], ['U', 'U（アンスポーツマンライク）'], ['D', 'D（ディスクォリファイング）']];

export function statsTable(game, team) {
  const rows = boxScore(game, team).sort(byNumber);
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  const cols = [
    ['#', r => r.number], ['名前', r => r.name], ['出場Q', r => r.quarters.map(quarterLabelShort).join(' ')],
    ['得点', r => r.pts], ['2P', r => `${r.p2m}/${r.p2a}`], ['2P%', r => pct(r.p2m, r.p2a)],
    ['3P', r => `${r.p3m}/${r.p3a}`], ['3P%', r => pct(r.p3m, r.p3a)], ['FT', r => `${r.ftm}/${r.fta}`], ['FT%', r => pct(r.ftm, r.fta)],
    ['OR', r => r.orb], ['DR', r => r.drb], ['REB', r => r.reb], ['AST', r => r.ast], ['STL', r => r.stl], ['TO', r => r.tov], ['F', r => r.pf], ['+/-', r => (r.plusMinus > 0 ? '+' : '') + r.plusMinus],
  ];
  const total = {
    number: '', name: '合計', quarters: [], pts: sum('pts'), p2m: sum('p2m'), p2a: sum('p2a'), p3m: sum('p3m'), p3a: sum('p3a'), ftm: sum('ftm'), fta: sum('fta'),
    orb: sum('orb'), drb: sum('drb'), reb: sum('reb'), ast: sum('ast'), stl: sum('stl'), tov: sum('tov'), pf: sum('pf'), plusMinus: '',
  };
  return h('table', { class: 'stats' },
    h('thead', {}, h('tr', {}, cols.map(([c]) => h('th', {}, c)))),
    h('tbody', {}, rows.map(r => h('tr', { class: r.quarters.length ? '' : 'dnp' }, cols.map(([, f]) => h('td', {}, f(r)))))),
    h('tfoot', {}, h('tr', {}, cols.map(([c, f]) => h('td', {}, c === '+/-' ? '' : f(total))))));
}

function quarterLabelShort(q) {
  return q <= 4 ? String(q) : 'OT' + (q - 4);
}

export function quarterTable(game, teamName) {
  const qs = quarterScores(game);
  const s = score(game);
  const n = qs.own.length;
  return h('table', { class: 'qtable' },
    h('thead', {}, h('tr', {}, h('th', {}), Array.from({ length: n }, (_, i) => h('th', {}, quarterLabel(i + 1))), h('th', {}, '計'))),
    h('tbody', {},
      h('tr', {}, h('th', {}, teamName), qs.own.map(v => h('td', {}, v)), h('td', { class: 'total' }, s.own)),
      h('tr', {}, h('th', {}, game.opponent || '相手'), qs.opp.map(v => h('td', {}, v)), h('td', { class: 'total' }, s.opp))));
}

// 自チームのシュート図（●成功 ×失敗）とエリア別の 成功/試投
function shotSection(game, teamName, playerId) {
  const all = shotChart(game, 'own');
  const total = SHOT_ZONES.reduce((a, [k]) => a + all.zones[k].a, 0);
  if (!total) return null;
  const c = shotChart(game, 'own', playerId || null);
  const shooters = new Set(game.events.filter(e => e.team === 'own' && e.zone && SHOT_TYPES.includes(e.type)).map(e => e.playerId));
  const players = [...game.players.own].sort(byNumber).filter(p => shooters.has(p.id));
  const court = h('div', { class: 'shot-court-view' });
  court.innerHTML = courtSvg({ points: c.points });
  const row = (label, z) => h('tr', { class: z.a ? '' : 'dnp' }, h('th', {}, label), h('td', {}, `${z.m}/${z.a}`), h('td', {}, pct(z.m, z.a)));
  const sum = SHOT_ZONES.reduce((s, [k]) => ({ m: s.m + c.zones[k].m, a: s.a + c.zones[k].a }), { m: c.none.m, a: c.none.a });
  const table = h('table', { class: 'stats zone-table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'エリア'), h('th', {}, '成功/試投'), h('th', {}, '成功率'))),
    h('tbody', {}, SHOT_ZONES.map(([k, label]) => row(label, c.zones[k])), c.none.a ? row('場所なし', c.none) : null),
    h('tfoot', {}, row('合計', sum)));
  return h('section', { class: 'shot-section' },
    h('h2', {}, `シュートの場所（${teamName}）`),
    h('select', { onchange: ev => showScreen('review', { ...state.params, shotPlayer: ev.target.value }) },
      h('option', { value: '' }, '全員'),
      players.map(p => h('option', { value: p.id, selected: p.id === playerId }, `#${p.number} ${p.name || ''}`))),
    h('div', { class: 'shot-chart' }, court,
      h('div', {}, table, h('p', { class: 'muted' }, '● 成功　× 失敗（2P・3P）。点線はエリアの境目です。'))));
}

// 簡易版で記録したシュートに、あとから（動画を見ながら）位置を入れる画面へ
function shotFillButton(game) {
  const shots = ownShots(game);
  if (!shots.length) return null;
  const left = shots.filter(e => !hasSpot(e)).length;
  const start = Math.max(0, nextUnplacedShot(game));
  return h('div', { class: 'row-actions' },
    h('button', { class: 'btn' + (left ? ' primary' : ''), onclick: () => showScreen('shotfill', { i: start }) },
      left ? `シュート位置をあとで入れる（残り ${left}本／全${shots.length}本）` : 'シュート位置を見直す'));
}

// 記録の一覧の「＋」：その行のすぐ後ろに記録を足す画面。選んだ内容 { team, playerId, type } を返す（やめたら null）
function chooseNewEvent(game, index) {
  const anchor = game.events[index];
  return new Promise(resolve => {
    let team = 'own', playerId = null, type = null;
    const box = h('div', { class: 'modal add-modal', role: 'dialog', 'aria-modal': 'true' });
    const overlay = h('div', { class: 'modal-overlay' }, box);
    const close = v => { overlay.remove(); resolve(v); };
    const draw = () => {
      // その時点でコートにいた選手を先に、ほかの選手は後ろに薄く並べる
      const court = onCourt(game, team, index + 1);
      const players = [...game.players[team]].sort(byNumber);
      const ordered = [...players.filter(p => court.includes(p.id)), ...players.filter(p => !court.includes(p.id))];
      if (playerId && !players.some(p => p.id === playerId)) playerId = null;
      box.replaceChildren(
        h('p', {}, h('b', {}, `${index + 1}番目「${describe(game, anchor)}」の後ろに足す`), `（${quarterLabel(anchor.q)}）`),
        h('div', { class: 'add-row' },
          h('button', { class: 'chip' + (team === 'own' ? ' on' : ''), onclick: () => { team = 'own'; draw(); } }, '自チーム'),
          h('button', { class: 'chip' + (team === 'opp' ? ' on' : ''), onclick: () => { team = 'opp'; draw(); } }, game.opponent || '相手')),
        h('div', { class: 'muted' }, '選手（その時コートにいた選手が先頭）'),
        h('div', { class: 'add-players' }, ordered.map(p => h('button', {
          class: 'pick' + (p.id === playerId ? ' on' : '') + (court.includes(p.id) ? '' : ' bench'),
          onclick: () => { playerId = p.id; draw(); } }, `#${p.number}`))),
        h('div', { class: 'muted' }, '種類'),
        h('div', { class: 'add-types' }, PLAY_TYPES.map(t => h('button', {
          class: 'pick' + (t === type ? ' on' : ''), onclick: () => { type = t; draw(); } }, PLAY_LABELS[t]))),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn big', onclick: () => close(null) }, 'やめる'),
          h('button', { class: 'btn big primary', onclick: () => {
            if (!playerId || !type) return toast('選手と種類を選んでください', 'error');
            close({ team, playerId, type });
          } }, '追加する')));
    };
    draw();
    document.body.append(overlay);
  });
}

async function addEventAfter(index) {
  const game = state.game;
  const anchor = game.events[index];
  const pick = await chooseNewEvent(game, index);
  if (!pick) return;
  let ev = { ...pick, q: anchor.q };
  if (pick.type === 'PF') ev.foulType = 'P';
  // 自チームの 2P・3P は、続けて位置も入れられる（「場所なしで記録」も可）
  if (pick.team === 'own' && SHOT_TYPES.includes(pick.type)) {
    const p = playerById(game, pick.playerId);
    const spot = await pickShotSpot(`#${p?.number} ${PLAY_LABELS[pick.type]}`, pick.type);
    if (!spot) return;
    ev = { ...ev, ...spot };
  }
  setGame(insertEventAfter(state.game, anchor.id, ev));
  toast('記録を追加しました。スプレッドシートへもう一度送ってください');
}

function eventEditor(game) {
  const editable = e => PLAY_TYPES.includes(e.type);
  // 自チームのシュートは、位置をコート図で直せる
  const editSpot = async e => {
    const p = playerById(state.game, e.playerId);
    const spot = await pickShotSpot(`#${p?.number} ${PLAY_LABELS[e.type]}`, e.type, { current: e, noneLabel: '位置を消す' });
    if (spot == null) return;
    setGame(replaceEvent(state.game, e.id, { zone: spot.zone || null, x: spot.x ?? null, y: spot.y ?? null }));
  };
  // 種類を2P⇔3Pに変えて、いまの位置が合わなくなったら、位置を消して知らせる
  const changeType = (e, type) => {
    const patch = { type };
    if (SHOT_TYPES.includes(type) && e.x != null && !spotFits(type, e.x, e.y)) {
      Object.assign(patch, { zone: null, x: null, y: null });
      toast('種類に合わない位置だったので、位置を消しました。「位置」から入れ直してください');
    }
    setGame(replaceEvent(state.game, e.id, patch));
  };
  const addBtn = i => h('button', { class: 'btn small add-after', title: 'この後ろに記録を足す', onclick: () => addEventAfter(i) }, '＋ この後に追加');
  return h('table', { class: 'events' },
    h('thead', {}, h('tr', {}, h('th', {}, '順'), h('th', {}, 'Q'), h('th', {}, '内容'), h('th', {}, '選手'), h('th', {}, '種類'), h('th', {}), h('th', {}))),
    h('tbody', {}, game.events.map((e, i) => {
      if (!editable(e)) {
        return h('tr', { class: 'sys' }, h('td', {}, i + 1), h('td', {}, quarterLabel(e.q)), h('td', { colspan: 3 }, describe(game, e)),
          h('td', {}, e.type === 'SUB' || e.type === 'TIMEOUT'
            ? h('button', { class: 'btn small danger', onclick: async () => { if (await ask('この記録を削除しますか？', { ok: '削除', danger: true })) setGame(removeEvent(state.game, e.id)); } }, '削除')
            : null),
          h('td', {}, addBtn(i)));
      }
      const players = [...game.players[e.team]].sort(byNumber);
      return h('tr', {},
        h('td', {}, i + 1), h('td', {}, quarterLabel(e.q)), h('td', {}, describe(game, e)),
        h('td', {}, h('select', { onchange: ev => setGame(replaceEvent(state.game, e.id, { playerId: ev.target.value })) },
          players.map(p => h('option', { value: p.id, selected: p.id === e.playerId }, `${e.team === 'own' ? '自' : '相'} #${p.number}`)))),
        h('td', {}, h('select', { onchange: ev => changeType(e, ev.target.value) },
          PLAY_TYPES.map(t => h('option', { value: t, selected: t === e.type }, PLAY_LABELS[t]))),
          e.team === 'own' && SHOT_TYPES.includes(e.type)
            ? h('button', { class: 'btn small spot-btn' + (e.zone ? '' : ' empty'), title: 'コート図で位置を選ぶ', onclick: () => editSpot(e) },
              '位置：' + (e.zone ? ZONE_LABELS[e.zone] : 'なし'))
            : null,
          e.type === 'PF' ? h('select', { class: 'foul-type', onchange: ev => setGame(replaceEvent(state.game, e.id, { foulType: ev.target.value })) },
            FOUL_TYPES.map(([v, label]) => h('option', { value: v, selected: v === (e.foulType || 'P') }, label))) : null),
        h('td', {}, h('button', { class: 'btn small danger', onclick: async () => { if (await ask('この記録を削除しますか？', { ok: '削除', danger: true })) setGame(removeEvent(state.game, e.id)); } }, '削除')),
        h('td', {}, addBtn(i)));
    })));
}

export function renderReview(root) {
  const game = state.game;
  if (!game) return showScreen('home');
  const settings = state.store.getSettings();
  const teamName = settings.teamName || '自チーム';
  const s = score(game);
  let showEvents = !!state.params.showEvents;

  const sendBtn = h('button', { class: 'btn primary' }, game.sent ? '送信済み（もう一度送る）' : 'スプレッドシートへ送信');
  sendBtn.addEventListener('click', async () => {
    sendBtn.disabled = true;
    sendBtn.textContent = '送信中…';
    const r = await sendGame(state.game, settings, state.store);
    state.game = state.store.getGame(game.id);
    toast(r.ok ? r.message : '送れませんでした：' + r.message, r.ok ? 'info' : 'error');
    showScreen('review', { showEvents });
  });

  root.append(
    h('header', { class: 'topbar' },
      h('button', { class: 'btn', onclick: () => showScreen('home') }, 'ホーム'),
      h('h1', {}, `${game.date}　${teamName} ${s.own} - ${s.opp} ${game.opponent || '相手'}`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => showScreen('help', { from: 'review', topic: 'review' }) }, '使い方'),
      h('button', { class: 'btn', onclick: () => showScreen('scoresheet') }, 'スコアシート'),
      sendBtn),
    !game.sent && game.status === 'final' ? h('div', { class: 'notice warn' }, 'まだスプレッドシートに送っていません。') : null,
    h('p', { class: 'muted' }, [game.tournament, game.venue].filter(Boolean).join('　')),
    quarterTable(game, teamName),
    h('h2', {}, teamName), statsTable(game, 'own'),
    shotSection(game, teamName, state.params.shotPlayer || ''),
    h('h2', {}, game.opponent || '相手'), statsTable(game, 'opp'),
    shotFillButton(game),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn primary', onclick: () => showScreen('analysis') }, 'この試合の分析')),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', onclick: () => showScreen('review', { showEvents: !showEvents }) }, showEvents ? '記録の一覧を閉じる' : '記録の一覧（修正・削除）'),
      game.status === 'final' ? h('button', { class: 'btn', onclick: async () => {
        if (!(await ask('試合終了を取り消して、入力画面に戻りますか？', { ok: '入力画面に戻る' }))) return;
        let g = { ...game, status: 'live' };
        if (g.events.at(-1)?.type === 'QEND') g = undo(g);
        setGame(g, { rerender: false });
        state.store.setCurrentGameId(g.id);
        showScreen('game');
      } }, '試合終了を取り消す') : null),
    showEvents ? eventEditor(game) : null);
}
