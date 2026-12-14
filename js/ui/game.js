// 試合中の入力画面
import { h, toast, ask } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { addEvent, undo, onCourt, currentQuarter, quarterLabel, playerById, PLAY_LABELS, SHOT_TYPES, ZONE_LABELS, replaceEvent, zoneOf, spotFits, spotHint, clockNow, byNumber } from '../model.js';
import { score, teamFouls, timeouts, boxScore, shotChart } from '../stats.js';
import { courtSvg, spotFromClick, zonePanel, heatPanel } from './court.js';
import { openHandoffMenu } from './handoff.js';

// 記録の版：detail（詳細版：シュートの場所をコート図で入れる。相手も入れるかは「位置：」で選ぶ）、simple（簡易版：場所は入れない）
// mini（ミニコート）：記録はすぐ確定し、余裕があれば記録画面のミニコートを押して直前のシュートに位置を付ける
const SHOT_MODES = [['simple', '簡易版'], ['mini', 'ミニコート（あとで押せる）'], ['detail', '詳細版（毎回コート図）']];
// 位置を入れるチーム
export const SHOT_TEAMS = [['own', '位置：自チームだけ'], ['both', '位置：両チーム']];
export const spotTeamOK = (team, shotTeams) => team === 'own' || shotTeams === 'both';
const teamMark = team => (team === 'own' ? '自' : '相');

// シュートの場所を聞く。{zone, x, y}、場所なしは {}、キャンセルは null
// current：いまの位置（{x, y}。輪で囲んで見せる）、noneLabel：「場所なし」ボタンの文字
export function pickShotSpot(title, type, { current = null, noneLabel = '場所なしで記録' } = {}) {
  return new Promise(resolve => {
    const close = v => { overlay.remove(); resolve(v); };
    const body = h('div', { class: 'shot-court' });
    const points = current && current.x != null ? [{ x: current.x, y: current.y, made: type === 'P2M' || type === 'P3M', current: true }] : [];
    body.innerHTML = courtSvg({ type, points });
    body.firstChild.addEventListener('click', ev => {
      const spot = spotFromClick(ev);
      if (!spotFits(type, spot.x, spot.y)) return toast(spotHint(type), 'error');
      close(spot);
    });
    const overlay = h('div', { class: 'modal-overlay' },
      h('div', { class: 'modal shot-modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, title + '：打った場所を押してください（灰色の所は押せません）'),
        body,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn big', onclick: () => close(null) }, 'キャンセル'),
          h('button', { class: 'btn big', onclick: () => close({}) }, noneLabel))));
    document.body.append(overlay);
  });
}

// 選択中の選手（画面上だけの状態。保存はしない）
let selected = null; // { team, id, where: 'court' | 'bench' }
// ミニコートで位置を付けられるシュート（直前に記録した自チームのシュートの id。次の記録をしたら消える）
let pendingShot = null;

// 試合中に開くシュート図。「エリア別の成功率」と「打った場所のヒートマップ」を横に並べる
let heatTeam = 'own';
function openHeatmap(game, q) {
  let playerId = '', onlyQ = false;
  const placedTeams = ['own', 'opp'].filter(t => game.events.some(e => e.team === t && SHOT_TYPES.includes(e.type) && (e.x != null || e.zone)));
  if (!placedTeams.includes(heatTeam)) heatTeam = placedTeams[0] || 'own';
  const box = h('div', { class: 'modal heat-modal', role: 'dialog', 'aria-modal': 'true' });
  const overlay = h('div', { class: 'modal-overlay', onclick: ev => { if (ev.target === overlay) overlay.remove(); } }, box);
  const teamName = state.store.getSettings().teamName || '自チーム';
  const pctText = (m, a) => (a ? (Math.round((m / a) * 1000) / 10).toFixed(1) + '%' : '-') + `（${m}/${a}）`;
  const draw = () => {
    const team = heatTeam;
    const shooters = new Set(game.events.filter(e => e.team === team && SHOT_TYPES.includes(e.type)).map(e => e.playerId));
    const players = [...game.players[team]].sort(byNumber).filter(p => shooters.has(p.id));
    if (playerId && !players.some(p => p.id === playerId)) playerId = '';
    const evs = game.events.filter(e => e.team === team && (!onlyQ || e.q === q) && (!playerId || e.playerId === playerId));
    const g = { ...game, events: evs };
    const c = shotChart(g, team);
    const all = Object.values(c.zones).reduce((s, z) => s + z.a, 0) + c.none.a;
    const n = t => evs.filter(e => e.type === t).length;
    const p2 = [n('P2M'), n('P2M') + n('P2X')], p3 = [n('P3M'), n('P3M') + n('P3X')], ft = [n('FTM'), n('FTM') + n('FTX')];

    box.replaceChildren(
      h('div', { class: 'heat-head' },
        h('b', {}, 'シュート図'),
        // どちらのチームの図かがわかるように、切り替えはいつも出す（位置の入っていないチームは押せない）
        h('span', { class: 'seg heat-team' }, ['own', 'opp'].map(t => h('button', {
          class: 'chip' + (t === team ? ' on' : ''), disabled: !placedTeams.includes(t), onclick: () => { heatTeam = t; draw(); } }, t === 'own' ? teamName : (game.opponent || '相手')))),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: () => overlay.remove() }, '閉じる')),
      h('div', { class: 'heat-filters' },
        h('select', { onchange: ev => { playerId = ev.target.value; draw(); } },
          h('option', { value: '' }, '全員'),
          players.map(p => h('option', { value: p.id, selected: p.id === playerId }, `#${p.number} ${p.name || ''}`))),
        h('button', { class: 'chip' + (onlyQ ? '' : ' on'), onclick: () => { onlyQ = false; draw(); } }, '全Q'),
        h('button', { class: 'chip' + (onlyQ ? ' on' : ''), onclick: () => { onlyQ = true; draw(); } }, quarterLabel(q) + 'だけ')),
      h('div', { class: 'shot-pair' }, zonePanel(c), heatPanel(c.points)),
      h('table', { class: 'stats heat-stats' }, h('tbody', {},
        h('tr', {}, h('th', {}, 'FG（2P＋3P）'), h('td', {}, pctText(p2[0] + p3[0], p2[1] + p3[1]))),
        h('tr', {}, h('th', {}, '2P'), h('td', {}, pctText(...p2))),
        p3[1] ? h('tr', {}, h('th', {}, '3P'), h('td', {}, pctText(...p3))) : null,
        h('tr', {}, h('th', {}, 'フリースロー'), h('td', {}, pctText(...ft))))),
      h('p', { class: 'muted' }, `図に出ているのは、位置ありのシュート ${c.points.length}本（全${all}本）`));
  };
  draw();
  document.body.append(overlay);
}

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
  if (e.type === 'PT') return `${side} ペイントタッチ${p ? ' #' + p.number : ''}`;
  const where = SHOT_TYPES.includes(e.type) && ZONE_LABELS[e.zone] ? `（${ZONE_LABELS[e.zone]}）` : '';
  const foul = e.type === 'PF' && e.foulType && e.foulType !== 'P' ? `（${e.foulType === 'O' ? 'オフェンス' : e.foulType}）` : '';
  return `${side} #${p?.number ?? '?'} ${PLAY_LABELS[e.type]}${where}${foul}`;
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

  const commit = (g, pending = null) => { selected = null; pendingShot = pending; setGame(g); };
  if (pendingShot && game.events.at(-1)?.id !== pendingShot) pendingShot = null;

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

  // シュートの場所を聞く（相手チームは「位置：両チーム」のときだけ）
  const shotMode = state.store.getSettings().shotInput || 'simple';
  const shotTeams = state.store.getSettings().shotTeams || 'own';
  const tapPlay = async type => {
    if (!selected) return toast('先に選手を押してください', 'error');
    const base = { q, team: selected.team, type, playerId: selected.id };
    if (spotTeamOK(selected.team, shotTeams) && SHOT_TYPES.includes(type) && shotMode === 'detail') {
      const p = playerById(game, selected.id);
      const spot = await pickShotSpot(`${teamMark(selected.team)} #${p?.number} ${PLAY_LABELS[type]}`, type);
      if (!spot) return;
      return commit(addEvent(game, { ...base, ...spot }));
    }
    const g = addEvent(game, base);
    const canPlace = spotTeamOK(selected.team, shotTeams) && SHOT_TYPES.includes(type) && shotMode === 'mini';
    commit(g, canPlace ? g.events.at(-1).id : null);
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
    const players = [...game.players[team]].sort(byNumber);
    const onCourtPlayers = court.map(id => players.find(p => p.id === id)).filter(Boolean).sort(byNumber);
    const bench = players.filter(p => !court.includes(p.id));
    return h('section', { class: 'team-panel ' + team },
      h('div', { class: 'team-head' }, h('strong', {}, title),
        h('span', { class: 'tf' + (tf[team] >= 5 ? ' over' : '') }, `チームF ${tf[team]}`),
        h('span', {}, `TO ${toCount(team)}`),
        h('span', { class: 'pt-count' }, `PT ${game.events.filter(e => e.type === 'PT' && e.team === team).length}`)),
      h('div', { class: 'court' }, onCourtPlayers.map(p => playerBtn(team, p, 'court'))),
      h('div', { class: 'bench-label' }, 'ベンチ（押してからコート上の選手を押すと交代）'),
      h('div', { class: 'bench' }, bench.map(p => playerBtn(team, p, 'bench'))),
      // ペイントタッチ：1回押すと1つ数える。この チームの選手を選んでいれば、その選手にも付ける
      h('button', { class: 'btn paint-touch', onclick: () => {
        const pid = selected && selected.team === team && selected.where === 'court' ? selected.id : null;
        commit(addEvent(game, { q, team, type: 'PT', ...(pid ? { playerId: pid } : {}) }));
        toast(`${title} ペイントタッチ ${game.events.filter(e => e.type === 'PT' && e.team === team).length + 1}`);
      } }, 'ペイントタッチ'),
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
    pendingShot = null;
    const g = addEvent(game, { q, team: 'own', type: 'QEND' });
    if (finish) {
      if (s.own === s.opp && !(await ask('同点です。延長に入らずに試合終了にしますか？', { ok: '試合終了' }))) return;
      // スコアシートの終了時間は、試合終了（第4Q、延長があれば最後のQ）を押した時刻
      setGame({ ...g, status: 'final', info: { ...g.info, endTime: clockNow() } }, { rerender: false });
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

  // ミニコート：直前のシュートに位置を付ける（図には、そのチームの入れ済みのシュートを出す）
  const miniCourt = () => {
    const pend = pendingShot ? game.events.at(-1) : null;
    const showTeam = pend?.team || 'own';
    const pts = game.events.filter(e => e.team === showTeam && SHOT_TYPES.includes(e.type) && e.x != null)
      .map(e => ({ x: e.x, y: e.y, made: e.type === 'P2M' || e.type === 'P3M' }));
    const court = h('div', { class: 'mini-court' + (pend ? ' waiting' : '') });
    court.innerHTML = courtSvg({ points: pts, type: pend?.type });
    court.firstChild.addEventListener('click', ev => {
      if (!pend) return toast(shotTeams === 'both' ? '2P・3P を記録してから押してください' : '自チームの 2P・3P を記録してから押してください', 'error');
      const spot = spotFromClick(ev);
      if (!spotFits(pend.type, spot.x, spot.y)) return toast(spotHint(pend.type), 'error');
      pendingShot = null;
      setGame(replaceEvent(game, pend.id, spot));
      toast(`位置を付けました：${ZONE_LABELS[spot.zone] || ''}`);
    });
    const p = pend ? playerById(game, pend.playerId) : null;
    return h('div', { class: 'mini-wrap' }, court,
      h('div', { class: 'mini-note' + (pend ? ' waiting' : '') }, pend
        ? [h('b', {}, `${teamMark(pend.team)} #${p?.number} ${PLAY_LABELS[pend.type]}`), h('br'), '位置を付けるなら、コートを押す', h('br'), h('span', { class: 'muted' }, '押さずに次の記録へ進んでもOK')]
        : h('span', { class: 'muted' }, (shotTeams === 'both' ? '' : '自チームの ') + '2P・3P を記録すると、ここで位置を付けられます')));
  };
  const hasPlaced = game.events.some(e => SHOT_TYPES.includes(e.type) && (e.x != null || e.zone));
  root.append(
    h('header', { class: 'scorebar' },
      h('button', { class: 'btn small', onclick: () => { selected = null; showScreen('home'); } }, 'ホーム'),
      h('div', { class: 'score' }, h('span', { class: 'tname' }, teamName), h('b', {}, s.own), ' - ', h('b', {}, s.opp), h('span', { class: 'tname' }, game.opponent || '相手')),
      h('div', { class: 'quarter' }, quarterLabel(q)),
      h('div', { class: 'spacer' }),
      h('select', { class: 'shot-mode', title: '詳細版は、シュートの場所も入れます', onchange: ev => {
        state.store.saveSettings({ shotInput: ev.target.value });
        root.replaceChildren();
        renderGame(root);
      } }, SHOT_MODES.map(([v, label]) => h('option', { value: v, selected: v === shotMode }, label))),
      shotMode !== 'simple' ? h('select', { class: 'shot-mode', title: '相手チームのシュートも位置を入れるか', onchange: ev => {
        state.store.saveSettings({ shotTeams: ev.target.value });
        pendingShot = null;
        root.replaceChildren();
        renderGame(root);
      } }, SHOT_TEAMS.map(([v, label]) => h('option', { value: v, selected: v === shotTeams }, label))) : null,
      hasPlaced ? h('button', { class: 'btn', onclick: () => openHeatmap(game, q) }, 'シュート図') : null,
      h('button', { class: 'btn', onclick: () => { selected = null; showScreen('scoresheet', { from: 'game' }); } }, 'スコアシート'),
      h('button', { class: 'btn', title: '別の端末に引き継ぐ（充電切れ・持ち主が帰るとき）', onclick: () => openHandoffMenu(game) }, '引き継ぎ'),
      h('button', { class: 'btn', title: '使い方', onclick: () => { selected = null; showScreen('help', { from: 'game', topic: 'plays' }); } }, '？'),
      h('button', { class: 'btn undo', onclick: doUndo, disabled: !game.events.length }, '↶ 取り消し')),
    h('div', { class: 'game-grid' },
      teamPanel('own', teamName),
      h('section', { class: 'plays' + (shotMode === 'mini' ? ' with-mini' : '') },
        h('div', { class: 'sel-info' + (selected ? ' active' : '') }, selInfo),
        h('div', { class: 'play-grid' }, PLAY_BUTTONS.map(([type, label, kind]) =>
          h('button', { class: 'play ' + kind, disabled: !selected, onclick: () => tapPlay(type) }, label))),
        shotMode === 'mini' ? miniCourt() : null),
      teamPanel('opp', game.opponent || '相手')),
    h('footer', { class: 'recent' },
      h('div', { class: 'recent-list' }, recent.length ? recent.map(e => h('span', {}, `${quarterLabel(e.q)} ${describe(game, e)}`)) : h('span', { class: 'muted' }, 'まだ記録がありません')),
      q >= 4
        ? [h('button', { class: 'btn', onclick: async () => { if (await ask(`${quarterLabel(q)} を終了して延長に入りますか？`, { ok: '延長へ' })) endQuarter(false); } }, '延長へ'),
           h('button', { class: 'btn primary', onclick: async () => { if (await ask('試合を終了しますか？', { ok: '試合終了' })) endQuarter(true); } }, '試合終了')]
        : h('button', { class: 'btn primary', onclick: async () => { if (await ask(`${quarterLabel(q)} を終了しますか？`, { ok: `${quarterLabel(q)} 終了` })) endQuarter(false); } }, `${quarterLabel(q)} 終了`)));
}
