// あとからシュート位置を入れる画面
// 試合中は簡易版（位置なし）で記録し、試合後に動画を見ながら、シュートを1本ずつコート図で押していく（相手は「位置：両チーム」のとき）
import { h, toast } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { PLAY_LABELS, ZONE_LABELS, replaceEvent, quarterLabel, playerById, placeShots, hasSpot, nextUnplacedShot, spotFits, spotHint } from '../model.js';
import { courtSvg, spotFromClick } from './court.js';
import { describe } from './game.js';

const MADE = { P2M: true, P3M: true };

export function renderShotFill(root) {
  const game = state.game;
  if (!game) return showScreen('home');
  const teams = state.store.getSettings().shotTeams || 'own';
  const shots = placeShots(game, teams);
  const teamName = state.store.getSettings().teamName || '自チーム';
  const placed = shots.filter(hasSpot).length;
  const i = Math.min(Math.max(0, Number(state.params.i) || 0), shots.length);
  const shot = shots[i];
  const go = n => showScreen('shotfill', { i: n });

  const header = h('header', { class: 'topbar' },
    h('button', { class: 'btn', onclick: () => showScreen('review') }, '振り返りに戻る'),
    h('h1', {}, 'シュート位置をあとで入れる'),
    h('div', { class: 'spacer' }),
    h('select', { class: 'shot-mode', onchange: ev => {
      state.store.saveSettings({ shotTeams: ev.target.value });
      showScreen('shotfill', { i: 0 });
    } }, [['own', '自チームのシュートだけ'], ['both', '両チームのシュート']].map(([v, label]) => h('option', { value: v, selected: v === teams }, label))),
    h('span', { class: 'fill-progress' }, `位置あり ${placed}／${shots.length}本`));

  // 最後まで進んだとき
  if (!shot) {
    const left = shots.length - placed;
    root.append(header, h('section', { class: 'fill-done' },
      h('p', { class: 'fill-big' }, left ? `最後のシュートまで進みました（位置なし ${left}本）` : 'すべてのシュートに位置が入りました'),
      h('div', { class: 'row-actions' },
        left ? h('button', { class: 'btn', onclick: () => go(Math.max(0, nextUnplacedShot(game, 0, teams))) }, '位置なしのシュートに戻る') : null,
        shots.length ? h('button', { class: 'btn', onclick: () => go(shots.length - 1) }, '1本前に戻る') : null,
        h('button', { class: 'btn primary', onclick: () => showScreen('review') }, '振り返りでシュート図を見る'))));
    return;
  }

  // コート図：入れ済みのシュートを表示し、今のシュートは輪で囲む
  const points = shots.filter(e => e.x != null && e.team === shot.team).map(e => ({ x: e.x, y: e.y, made: !!MADE[e.type], current: e.id === shot.id }));
  const court = h('div', { class: 'shot-court fill-court' });
  court.innerHTML = courtSvg({ points, type: shot.type });
  court.firstChild.addEventListener('click', ev => {
    const spot = spotFromClick(ev);
    if (!spotFits(shot.type, spot.x, spot.y)) return toast(spotHint(shot.type), 'error');
    setGame(replaceEvent(state.game, shot.id, spot), { rerender: false });
    go(i + 1);
  });

  // 動画で場面を探す手がかりに、前後の記録も出す
  const idx = game.events.findIndex(e => e.id === shot.id);
  const near = (from, step) => {
    for (let k = from + step; k >= 0 && k < game.events.length; k += step) {
      if (game.events[k].type !== 'LINEUP') return game.events[k];
    }
    return null;
  };
  const before = near(idx, -1), after = near(idx, 1);
  const p = playerById(game, shot.playerId);
  const where = shot.zone ? (ZONE_LABELS[shot.zone] || '') : '';

  root.append(header,
    h('div', { class: 'fill-layout' },
      court,
      h('section', { class: 'fill-panel' },
        h('p', { class: 'muted' }, `${i + 1}本目／全${shots.length}本`),
        h('p', { class: 'fill-big ' + (MADE[shot.type] ? 'make' : 'miss') },
          `${quarterLabel(shot.q)}　${shot.team === 'own' ? teamName : (game.opponent || '相手')} #${p?.number ?? '?'} ${p?.name || ''}　${PLAY_LABELS[shot.type]}`),
        h('p', {}, hasSpot(shot) ? `今の位置：${where || '入力済み'}（押し直すと上書き）` : 'コート図の、打った場所を押してください（灰色の所は押せません）'),
        h('div', { class: 'fill-near' },
          h('div', {}, '直前：' + (before ? describe(game, before) : '（試合の最初）')),
          h('div', {}, '直後：' + (after ? describe(game, after) : '（試合の最後）'))),
        h('div', { class: 'row-actions' },
          h('button', { class: 'btn big', disabled: i === 0, onclick: () => go(i - 1) }, '◀ 1本前'),
          h('button', { class: 'btn big', onclick: () => go(i + 1) }, '飛ばす ▶')),
        hasSpot(shot) ? h('button', { class: 'btn small', onclick: () => {
          setGame(replaceEvent(state.game, shot.id, { zone: null, x: null, y: null }), { rerender: false });
          toast('位置を消しました');
          go(i);
        } }, 'この位置を消す') : null)));
}
