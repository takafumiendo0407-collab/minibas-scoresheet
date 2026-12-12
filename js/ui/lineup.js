// クォーター開始時のメンバー選択
import { h, toast } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { addEvent, undo, onCourt, nextQuarter, quarterLabel, clockNow, byNumber } from '../model.js';
import { score } from '../stats.js';

export function renderLineup(root) {
  let game = state.game;
  if (!game) return showScreen('home');
  // 片方のチームだけ LINEUP が残っている場合（取り消しの途中など）は、その分を戻してから選び直す
  while (game.events.length && game.events.at(-1).type === 'LINEUP') game = undo(game);
  if (game !== state.game) setGame(game, { rerender: false });

  const q = nextQuarter(game);
  const teamName = state.store.getSettings().teamName || '自チーム';
  const sel = {
    own: new Set(onCourt(game, 'own')),
    opp: new Set(onCourt(game, 'opp')),
  };
  const need = team => Math.min(5, game.players[team].length);
  const startBtn = h('button', { class: 'btn big primary' }, `${quarterLabel(q)} 開始`);
  const counts = { own: h('span', { class: 'count' }), opp: h('span', { class: 'count' }) };

  const refresh = () => {
    for (const t of ['own', 'opp']) {
      counts[t].textContent = `${sel[t].size} / ${need(t)} 人`;
      counts[t].classList.toggle('ok', sel[t].size === need(t));
    }
    startBtn.disabled = !(sel.own.size === need('own') && sel.opp.size === need('opp'));
  };

  const buttons = { own: [], opp: [] };
  const clearAll = team => {
    sel[team].clear();
    buttons[team].forEach(b => b.classList.remove('on'));
    refresh();
  };
  const panel = (team, title) => h('section', { class: 'lineup-panel ' + team },
    h('h2', {}, title, ' ', counts[team], h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', onclick: () => clearAll(team) }, '全員外す')),
    h('div', { class: 'num-grid' }, [...game.players[team]].sort(byNumber).map(p => {
      const b = h('button', { class: 'pbtn' + (sel[team].has(p.id) ? ' on' : '') },
        h('span', { class: 'pnum' }, p.number), p.name ? h('span', { class: 'pname' }, p.name) : null);
      b.addEventListener('click', () => {
        if (sel[team].has(p.id)) sel[team].delete(p.id);
        else if (sel[team].size >= need(team)) return toast('5人まで選べます。先に誰かを外してください', 'error');
        else sel[team].add(p.id);
        b.classList.toggle('on', sel[team].has(p.id));
        refresh();
      });
      buttons[team].push(b);
      return b;
    })));

  startBtn.addEventListener('click', () => {
    let g = addEvent(game, { q, team: 'own', type: 'LINEUP', players: [...sel.own] });
    g = addEvent(g, { q, team: 'opp', type: 'LINEUP', players: [...sel.opp] });
    // スコアシートの開始時間は、第1Qのメンバーを確定した時刻
    if (q === 1) g = { ...g, info: { ...g.info, startTime: clockNow() } };
    setGame(g, { rerender: false });
    showScreen('game');
  });

  const s = score(game);
  const lastIsQend = game.events.at(-1)?.type === 'QEND';
  root.append(
    h('header', { class: 'topbar' },
      h('button', { class: 'btn', onclick: () => showScreen('home') }, 'ホーム'),
      // 第1Qの前（まだ記録が無い）は、1つ前の「試合の設定」に戻って直せる
      q === 1 && game.events.length === 0 ? h('button', { class: 'btn', onclick: () => showScreen('newGame', { edit: true }) }, '← 試合の設定に戻る') : null,
      h('h1', {}, `${quarterLabel(q)} のメンバー選択`),
      h('div', { class: 'spacer' }),
      h('span', { class: 'score-mini' }, `${teamName} ${s.own} - ${s.opp} ${game.opponent || '相手'}`),
      lastIsQend ? h('button', { class: 'btn', onclick: () => { setGame(undo(game), { rerender: false }); showScreen('game'); } }, 'Q終了を取り消す') : null),
    h('p', { class: 'muted' }, q === 1 ? 'コートに出る5人を両チームとも選んでください。' : '前のクォーター終了時の5人を選んであります。入れ替える選手を押してください。'),
    h('div', { class: 'lineup-wrap' }, panel('own', teamName), panel('opp', game.opponent || '相手')),
    h('div', { class: 'row-actions' }, startBtn));
  refresh();
}
