// 試合中の入力画面
import { h, toast, ask } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { addEvent, undo, onCourt, currentQuarter, quarterLabel, playerById, PLAY_LABELS } from '../model.js';
import { score, teamFouls, timeouts, boxScore } from '../stats.js';

// 選択中の選手（画面上だけの状態。保存はしない）
let selected = null; // { team, id, where: 'court' | 'bench' }

const PLAY_BUTTONS = [
  ['P2M', '2P ○', 'make'], ['P2X', '2P ×', 'miss'], ['P3M', '3P ○', 'make'], ['P3X', '3P ×', 'miss'],
  ['FTM', 'FT ○', 'make'], ['FTX', 'FT ×', 'miss'], ['ORB', 'Oリバン', 'reb'], ['DRB', 'Dリバン', 'reb'],
  ['AST', 'アシスト', 'other'], ['STL', 'スティール', 'other'], ['TOV', 'ターンオーバー', 'other'], ['PF', 'ファウル', 'foul'],
];

export function describe(game, e) {
  const p = e.playerId ? playerById(game, e.playerId) : null;
  const side = e.team === 'own' ? '自' : '相';
  if (e.type === 'SUB') {
    const pin = playerById(game, e.inId), pout = playerById(game, e.outId);
    return `${side} 交代 #${pin?.number} IN / #${pout?.number} OUT`;
  }
  if (e.type === 'TIMEOUT') return `${side} タイムアウト`;
  if (e.type === 'LINEUP') return `${side} メンバー決定`;
  if (e.type === 'QEND') return 'クォーター終了';
  return `${side} #${p?.number ?? '?'} ${PLAY_LABELS[e.type]}`;
}

export function renderGame(root) {
  const game = state.game;
  if (!game) return showScreen('home');
  const q = currentQuarter(game);
  const teamName = state.store.getSettings().teamName || '自チーム';
  const s = score(game);
  const tf = teamFouls(game, q);
  const to = timeouts(game);
  const toCount = team => to[team].reduce((a, b) => a + b, 0);
  const fouls = {};
  for (const t of ['own', 'opp']) for (const r of boxScore(game, t)) fouls[r.playerId] = r.pf;

  const commit = g => { selected = null; setGame(g); };

  const tapPlayer = (team, id, where) => {
    if (selected && selected.team === team && selected.where !== where) {
      const inId = where === 'court' ? selected.id : id;
      const outId = where === 'court' ? id : selected.id;
      commit(addEvent(game, { q, team, type: 'SUB', inId, outId }));
      return;
    }
    selected = selected && selected.id === id ? null : { team, id, where };
    root.replaceChildren();
    renderGame(root);
  };

  const tapPlay = type => {
    if (!selected) return toast('先に選手を押してください', 'error');
    commit(addEvent(game, { q, team: selected.team, type, playerId: selected.id }));
  };

  const playerBtn = (team, p, where) => {
    const f = fouls[p.id] || 0;
    const cls = ['pbtn', 'at-' + where, selected?.id === p.id ? 'sel' : '', f >= 5 ? 'foul-out' : f === 4 ? 'foul-warn' : ''].join(' ');
    return h('button', { class: cls, onclick: () => tapPlayer(team, p.id, where) },
      h('span', { class: 'pnum' }, p.number),
      p.name ? h('span', { class: 'pname' }, p.name) : null,
      f ? h('span', { class: 'pfoul' }, 'F' + f) : null);
  };

  const teamPanel = (team, title) => {
    const court = onCourt(game, team);
    const players = [...game.players[team]].sort((a, b) => a.number - b.number);
    const onCourtPlayers = court.map(id => players.find(p => p.id === id)).filter(Boolean).sort((a, b) => a.number - b.number);
    const bench = players.filter(p => !court.includes(p.id));
    return h('section', { class: 'team-panel ' + team },
      h('div', { class: 'team-head' }, h('strong', {}, title),
        h('span', { class: 'tf' + (tf[team] >= 5 ? ' over' : '') }, `チームF ${tf[team]}`),
        h('span', {}, `TO ${toCount(team)}`)),
      h('div', { class: 'court' }, onCourtPlayers.map(p => playerBtn(team, p, 'court'))),
      h('div', { class: 'bench-label' }, 'ベンチ（押してからコート上の選手を押すと交代）'),
      h('div', { class: 'bench' }, bench.map(p => playerBtn(team, p, 'bench'))),
      h('button', { class: 'btn timeout', onclick: async () => {
        if (await ask(`${title} のタイムアウトを記録しますか？`, { ok: '記録する' })) commit(addEvent(game, { q, team, type: 'TIMEOUT' }));
      } }, 'タイムアウト'));
  };

  const doUndo = () => {
    if (!game.events.length) return;
    const last = game.events.at(-1);
    let g = undo(game);
    // Q開始のメンバーまで戻したら、メンバー選択に戻る
    if (last.type === 'LINEUP') {
      while (g.events.length && g.events.at(-1).type === 'LINEUP') g = undo(g);
      selected = null;
      setGame(g, { rerender: false });
      return showScreen('lineup');
    }
    toast('取り消しました：' + describe(game, last));
    commit(g);
  };

  const endQuarter = async (finish) => {
    selected = null;
    const g = addEvent(game, { q, team: 'own', type: 'QEND' });
    if (finish) {
      if (s.own === s.opp && !(await ask('同点です。延長に入らずに試合終了にしますか？', { ok: '試合終了' }))) return;
      setGame({ ...g, status: 'final' }, { rerender: false });
      state.store.setCurrentGameId(null);
      return showScreen('review');
    }
    setGame(g, { rerender: false });
    showScreen('lineup');
  };

  const selInfo = selected ? (() => {
    const p = playerById(game, selected.id);
    return `${selected.team === 'own' ? teamName : (game.opponent || '相手')} #${p?.number} を選択中` + (selected.where === 'bench' ? '（コート上の選手を押すと交代）' : '');
  })() : '選手を押してから、プレーを押してください';

  const recent = game.events.slice(-3).reverse();
  root.append(
    h('header', { class: 'scorebar' },
      h('button', { class: 'btn small', onclick: () => { selected = null; showScreen('home'); } }, 'ホーム'),
      h('div', { class: 'score' }, h('span', { class: 'tname' }, teamName), h('b', {}, s.own), ' - ', h('b', {}, s.opp), h('span', { class: 'tname' }, game.opponent || '相手')),
      h('div', { class: 'quarter' }, quarterLabel(q)),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => { selected = null; showScreen('scoresheet', { from: 'game' }); } }, 'スコアシート'),
      h('button', { class: 'btn undo', onclick: doUndo, disabled: !game.events.length }, '↶ 取り消し')),
    h('div', { class: 'game-grid' },
      teamPanel('own', teamName),
      h('section', { class: 'plays' },
        h('div', { class: 'sel-info' + (selected ? ' active' : '') }, selInfo),
        h('div', { class: 'play-grid' }, PLAY_BUTTONS.map(([type, label, kind]) =>
          h('button', { class: 'play ' + kind, disabled: !selected, onclick: () => tapPlay(type) }, label)))),
      teamPanel('opp', game.opponent || '相手')),
    h('footer', { class: 'recent' },
      h('div', { class: 'recent-list' }, recent.length ? recent.map(e => h('span', {}, `${quarterLabel(e.q)} ${describe(game, e)}`)) : h('span', { class: 'muted' }, 'まだ記録がありません')),
      q >= 4
        ? [h('button', { class: 'btn', onclick: async () => { if (await ask(`${quarterLabel(q)} を終了して延長に入りますか？`, { ok: '延長へ' })) endQuarter(false); } }, '延長へ'),
           h('button', { class: 'btn primary', onclick: async () => { if (await ask('試合を終了しますか？', { ok: '試合終了' })) endQuarter(true); } }, '試合終了')]
        : h('button', { class: 'btn primary', onclick: async () => { if (await ask(`${quarterLabel(q)} を終了しますか？`, { ok: `${quarterLabel(q)} 終了` })) endQuarter(false); } }, `${quarterLabel(q)} 終了`)));
}
