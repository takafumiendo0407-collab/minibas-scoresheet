// 試合後の振り返り画面と記録の修正
import { h, toast, ask } from './dom.js';
import { state, showScreen, setGame } from './app.js';
import { openExportMenu, safeName } from './export.js';
import { PLAY_TYPES, PLAY_LABELS, SHOT_TYPES, SHOT_ZONES, ZONE_LABELS, spotFits, removeEvent, replaceEvent, undo, quarterLabel, placeShots, hasSpot, nextUnplacedShot, insertEventAfter, onCourt, playerById, byNumber } from '../model.js';
import { boxScore, quarterScores, score, pct, shotChart } from '../stats.js';
import { courtSvg, heatPanel } from './court.js';
import { sendGame } from '../sync.js';
import { exportGameFile } from './handoff.js';
import { describe, pickShotSpot } from './game.js';
import { FOUL_TYPES, addEventAfter, editSpot, changeType, setFoulType, removeUnusedOppButton , touched, markTouched, TOUCHED_LABEL, deleteEvent } from './eventedit.js';


export function statsTable(game, team) {
  const rows = boxScore(game, team).sort(byNumber);
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  const cols = [
    ['#', r => r.number], ['名前', r => r.name], ['出場Q', r => r.quarters.map(quarterLabelShort).join(' ')],
    ['得点', r => r.pts], ['2P', r => `${r.p2m}/${r.p2a}`], ['2P%', r => pct(r.p2m, r.p2a)],
    ['3P', r => `${r.p3m}/${r.p3a}`], ['3P%', r => pct(r.p3m, r.p3a)], ['FT', r => `${r.ftm}/${r.fta}`], ['FT%', r => pct(r.ftm, r.fta)],
    ['OR', r => r.orb], ['DR', r => r.drb], ['REB', r => r.reb], ['AST', r => r.ast], ['STL', r => r.stl], ['TO', r => r.tov], ['F', r => r.pf], ...(rows.some(r => r.pt) ? [['PT', r => r.pt]] : []), ['+/-', r => (r.plusMinus > 0 ? '+' : '') + r.plusMinus],
  ];
  const total = {
    number: '', name: '合計', quarters: [], pts: sum('pts'), p2m: sum('p2m'), p2a: sum('p2a'), p3m: sum('p3m'), p3a: sum('p3a'), ftm: sum('ftm'), fta: sum('fta'),
    orb: sum('orb'), drb: sum('drb'), reb: sum('reb'), ast: sum('ast'), stl: sum('stl'), tov: sum('tov'), pf: sum('pf'), pt: sum('pt'), plusMinus: '',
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

// シュート図（●成功 ×失敗）とエリア別の 成功/試投。位置が入っていれば相手チームも見られる
function shotSection(game, teamName, playerId, wantTeam) {
  const placed = t => SHOT_ZONES.reduce((a, [k]) => a + shotChart(game, t).zones[k].a, 0);
  const teams = ['own', 'opp'].filter(t => placed(t));
  if (!teams.length) return null;
  const team = teams.includes(wantTeam) ? wantTeam : teams[0];
  const names = { own: teamName, opp: game.opponent || '相手' };
  const shooters = new Set(game.events.filter(e => e.team === team && e.zone && SHOT_TYPES.includes(e.type)).map(e => e.playerId));
  const players = [...game.players[team]].sort(byNumber).filter(p => shooters.has(p.id));
  if (playerId && !players.some(p => p.id === playerId)) playerId = '';
  const c = shotChart(game, team, playerId || null);
  const court = h('div', { class: 'shot-court-view' });
  court.innerHTML = courtSvg({ points: c.points });
  const row = (label, z) => h('tr', { class: z.a ? '' : 'dnp' }, h('th', {}, label), h('td', {}, `${z.m}/${z.a}`), h('td', {}, pct(z.m, z.a)));
  const sum = SHOT_ZONES.reduce((s, [k]) => ({ m: s.m + c.zones[k].m, a: s.a + c.zones[k].a }), { m: c.none.m, a: c.none.a });
  const table = h('table', { class: 'stats zone-table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'エリア'), h('th', {}, '成功/試投'), h('th', {}, '成功率'))),
    h('tbody', {}, SHOT_ZONES.map(([k, label]) => row(label, c.zones[k])), c.none.a ? row('場所なし', c.none) : null),
    h('tfoot', {}, row('合計', sum)));
  return h('section', { class: 'shot-section' },
    h('h2', {}, `シュートの場所（${names[team]}）`),
    teams.length > 1 ? h('span', { class: 'seg shot-team' }, teams.map(t => h('button', {
      class: 'btn small' + (t === team ? ' primary' : ''), onclick: () => keepScroll(() => showScreen('review', { ...state.params, shotTeam: t, shotPlayer: '' })) }, names[t]))) : null,
    h('select', { onchange: ev => keepScroll(() => showScreen('review', { ...state.params, shotPlayer: ev.target.value })) },
      h('option', { value: '' }, '全員'),
      players.map(p => h('option', { value: p.id, selected: p.id === playerId }, `#${p.number} ${p.name || ''}`))),
    h('div', { class: 'shot-chart' },
      h('div', { class: 'shot-pane' }, h('h3', {}, 'シュート図'), court, h('p', { class: 'muted small' }, '● 成功　× 失敗（2P・3P）。点線はエリアの境目です。')),
      heatPanel(c.points),
      h('div', {}, table)));
}

// 簡易版で記録したシュートに、あとから（動画を見ながら）位置を入れる画面へ
function shotFillButton(game) {
  const teams = state.store.getSettings().shotTeams || 'own';
  const shots = placeShots(game, teams);
  if (!shots.length) return null;
  const left = shots.filter(e => !hasSpot(e)).length;
  const start = Math.max(0, nextUnplacedShot(game, 0, teams));
  return h('div', { class: 'row-actions' },
    h('button', { class: 'btn' + (left ? ' primary' : ''), onclick: () => showScreen('shotfill', { i: start }) },
      left ? `シュート位置をあとで入れる（残り ${left}本／全${shots.length}本）` : 'シュート位置を見直す'));
}

// 記録の一覧の「＋」：その行のすぐ後ろに記録を足す画面。選んだ内容 { team, playerId, type } を返す（やめたら null）
function eventEditor(game) {
  const editable = e => PLAY_TYPES.includes(e.type);
  const addBtn = i => h('button', { class: 'btn small add-after', title: 'この後ろに記録を足す', onclick: () => addEventAfter(i) }, '＋ この後に追加');
  return h('table', { class: 'events' },
    h('thead', {}, h('tr', {}, h('th', {}, '順'), h('th', {}, 'Q'), h('th', {}, '内容'), h('th', {}, '選手'), h('th', {}, '種類'), h('th', {}), h('th', {}))),
    h('tbody', {}, game.events.map((e, i) => {
      // 最後に直した行は色を付け、何をしたかを添える
      const mark = touched.id === e.id ? touched.kind : null;
      const tag = mark ? h('span', { class: 'touched-tag ' + mark }, TOUCHED_LABEL[mark]) : null;
      const cls = cl => [cl, mark ? 'touched ' + mark : ''].filter(Boolean).join(' ') || null;
      if (!editable(e)) {
        return h('tr', { class: cls('sys') }, h('td', {}, i + 1), h('td', {}, quarterLabel(e.q)), h('td', { colspan: 3 }, describe(game, e), tag),
          h('td', {}, e.type === 'SUB' || e.type === 'TIMEOUT' || e.type === 'PT'
            ? h('button', { class: 'btn small danger', onclick: () => deleteEvent(e) }, '削除')
            : null),
          h('td', {}, addBtn(i)));
      }
      const players = [...game.players[e.team]].sort(byNumber);
      return h('tr', { class: cls('') },
        h('td', {}, i + 1), h('td', {}, quarterLabel(e.q)), h('td', {}, describe(game, e), tag),
        h('td', {}, h('select', { onchange: ev => { markTouched(e.id); setGame(replaceEvent(state.game, e.id, { playerId: ev.target.value })); } },
          players.map(p => h('option', { value: p.id, selected: p.id === e.playerId }, `${e.team === 'own' ? '自' : '相'} #${p.number}`)))),
        h('td', {}, h('select', { onchange: ev => changeType(e, ev.target.value) },
          PLAY_TYPES.map(t => h('option', { value: t, selected: t === e.type }, PLAY_LABELS[t]))),
          SHOT_TYPES.includes(e.type)
            ? h('button', { class: 'btn small spot-btn' + (e.zone ? '' : ' empty'), title: 'コート図で位置を選ぶ', onclick: () => editSpot(e) },
              '位置：' + (e.zone ? ZONE_LABELS[e.zone] : 'なし'))
            : null,
          e.type === 'PF' ? h('select', { class: 'foul-type', onchange: ev => setFoulType(e, ev.target.value) },
            FOUL_TYPES.map(([v, label]) => h('option', { value: v, selected: v === (e.foulType || 'P') }, label))) : null),
        h('td', {}, h('button', { class: 'btn small danger', onclick: () => deleteEvent(e) }, '削除')),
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
    shotSection(game, teamName, state.params.shotPlayer || '', state.params.shotTeam || 'own'),
    h('h2', {}, game.opponent || '相手'), statsTable(game, 'opp'),
    shotFillButton(game),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn primary', onclick: () => showScreen('analysis') }, 'この試合の分析')),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', onclick: () => showScreen('review', { showEvents: !showEvents }) }, showEvents ? '記録の一覧を閉じる' : '記録の一覧（修正・削除）'),
      removeUnusedOppButton(game),
      h('button', { class: 'btn', title: '試合を丸ごとファイルにして、ほかの端末へ渡す', onclick: () => exportGameFile(state.game) }, 'ファイルに書き出す'),
      h('button', { class: 'btn', onclick: () => openExportMenu({
        title: '振り返り（個人成績）を PDF に', pdfName: `${game.date}_${safeName(game.opponent || '相手')}_個人成績.pdf`,
        getEl: () => document.getElementById('app'), breakSelector: 'h2, .shot-section, .row-actions' }) }, 'PDF・ドライブ'),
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

// 画面を描き直しても、いまのスクロール位置を保つ（シュート図の切り替えで先頭に戻らないように）
function keepScroll(fn) {
  const y = window.scrollY;
  fn();
  window.scrollTo(0, y);
}
