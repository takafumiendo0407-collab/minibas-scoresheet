// 1試合の分析の画面（振り返り画面の「この試合の分析」から開く）
import { h } from './dom.js';
import { state, showScreen } from './app.js';
import { openExportMenu, safeName } from './export.js';
import { quarterLabel } from '../model.js';
import { score } from '../stats.js';
import { scoreFlow, findRuns, fourFactors, efficiency, lineups, quarterTeamStats } from '../analysis.js';
import { paintTouches } from '../model.js';

const OWN_C = '#2563eb', OPP_C = '#c2410c';
const pctText = v => (v == null ? '-' : (Math.round(v * 1000) / 10).toFixed(1) + '%');

// 得点の流れの折れ線（階段状）。Q の区切りは点線、タイムアウトは下に▲
export function flowChartSvg(flow, names) {
  const W = 720, H = 260, L = 36, R = 12, T = 14, B = 34;
  const pts = flow.points;
  const nMax = Math.max(1, pts.length - 1);
  const yMax = Math.max(10, ...pts.map(p => Math.max(p.own, p.opp)));
  const step = yMax > 60 ? 20 : yMax > 30 ? 10 : 5;
  const top = Math.ceil(yMax / step) * step;
  const x = n => L + (n / nMax) * (W - L - R);
  const y = v => T + (1 - v / top) * (H - T - B);
  const line = team => {
    let d = `M${x(0)} ${y(0)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${x(i).toFixed(1)} V${y(pts[i][team]).toFixed(1)}`;
    return d;
  };
  let svg = '';
  for (let v = 0; v <= top; v += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e7eb"/>`
      + `<text x="${L - 6}" y="${y(v)}" text-anchor="end" dominant-baseline="middle" font-size="11" fill="#6b7280">${v}</text>`;
  }
  // Q の区切りと Q の名前
  let prev = 0;
  const qLabel = (from, to, q) => `<text x="${(x(from) + x(to)) / 2}" y="${H - B + 16}" text-anchor="middle" font-size="12" fill="#374151">${quarterLabel(q)}</text>`;
  for (const qe of flow.qEnds) {
    const end = Math.min(nMax, qe.n + 0.5);
    if (qe.n < pts.length - 1) svg += `<line x1="${x(end)}" x2="${x(end)}" y1="${T}" y2="${H - B}" stroke="#9ca3af" stroke-dasharray="4 4"/>`;
    svg += qLabel(prev, end, qe.q);
    prev = end;
  }
  // まだ終わっていない Q（試合中に開いたとき）
  if (prev < nMax && pts.length > 1) svg += qLabel(prev, nMax, pts.at(-1).q);
  for (const to of flow.timeouts) {
    const xt = x(Math.min(nMax, to.n + 0.5));
    const c = to.team === 'own' ? OWN_C : OPP_C;
    svg += `<path d="M${xt - 5} ${H - B - 1} L${xt + 5} ${H - B - 1} L${xt} ${H - B - 10} Z" fill="${c}"><title>タイムアウト</title></path>`;
  }
  svg += `<path d="${line('opp')}" fill="none" stroke="${OPP_C}" stroke-width="2.5"/>`
    + `<path d="${line('own')}" fill="none" stroke="${OWN_C}" stroke-width="2.5"/>`;
  const last = pts.at(-1);
  svg += `<text x="${W - R}" y="${y(last.own) - 6}" text-anchor="end" font-size="12" font-weight="bold" fill="${OWN_C}">${names.own} ${last.own}</text>`
    + `<text x="${W - R}" y="${y(last.opp) + (last.opp === last.own ? 14 : -6)}" text-anchor="end" font-size="12" font-weight="bold" fill="${OPP_C}">${names.opp} ${last.opp}</text>`;
  return `<svg class="flow-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

const FACTORS = [
  ['efg', 'シュートの決定率（eFG%）', '高いほど良い。3Pは1.5本分として数える', true],
  ['tov', 'ターンオーバーの多さ（TOV%）', '低いほど良い。攻撃100回あたり何回ボールを失ったか', false],
  ['orb', 'Oリバウンドを取れた割合（ORB%）', '高いほど良い。自分たちが外したシュートのうち、取り返した割合', true],
  ['ftr', 'フリースローをもらえた多さ（FT率）', '高いほど良い。シュート試投1本あたりのフリースロー成功', true],
];

export function renderAnalysis(root) {
  const game = state.game;
  if (!game) return showScreen('home');
  const teamName = state.store.getSettings().teamName || '自チーム';
  const oppName = game.opponent || '相手';
  const s = score(game);
  const nameOf = (team, id) => {
    const p = game.players[team].find(x => x.id === id);
    return p ? `#${p.number}${p.name ? ' ' + p.name : ''}` : '?';
  };

  // 1. 得点の流れ
  const flow = scoreFlow(game);
  const chart = h('div', { class: 'flow-chart' });
  chart.innerHTML = flowChartSvg(flow, { own: teamName, opp: oppName });

  // 2. ラン
  const runs = findRuns(game, 6);
  const runList = runs.length
    ? h('ul', { class: 'run-list' }, runs.map(r => h('li', {},
      h('b', { style: { color: r.team === 'own' ? OWN_C : OPP_C } }, `${r.team === 'own' ? teamName : oppName} ${r.pts}-0`),
      `　${quarterLabel(r.fromQ)}${r.toQ !== r.fromQ ? '〜' + quarterLabel(r.toQ) : ''}　（${r.from.own}-${r.from.opp} → ${r.to.own}-${r.to.opp}）`)))
    : h('p', { class: 'muted' }, '6点以上の連続得点はありませんでした。');

  // 3. 4ファクター
  const ff = fourFactors(game);
  const better = (k, hi) => {
    const a = ff.own[k], b = ff.opp[k];
    if (a == null || b == null || a === b) return '';
    return (hi ? a > b : a < b) ? 'own' : 'opp';
  };
  const ffTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, teamName), h('th', {}, oppName))),
    h('tbody', {}, FACTORS.map(([k, label, note, hi]) => {
      const b = better(k, hi);
      return h('tr', {},
        h('th', {}, label, h('div', { class: 'muted small' }, note)),
        h('td', { class: b === 'own' ? 'win own' : '' }, pctText(ff.own[k])),
        h('td', { class: b === 'opp' ? 'win opp' : '' }, pctText(ff.opp[k])));
    }),
      h('tr', {}, h('th', {}, '攻撃回数（推定）', h('div', { class: 'muted small' }, '試投 − Oリバウンド ＋ ターンオーバー ＋ 0.44×FT試投')),
        h('td', {}, ff.own.poss), h('td', {}, ff.opp.poss)),
      h('tr', {}, h('th', {}, '攻撃1回あたりの得点'),
        h('td', {}, ff.own.ppp == null ? '-' : ff.own.ppp.toFixed(2)), h('td', {}, ff.opp.ppp == null ? '-' : ff.opp.ppp.toFixed(2)))));

  // 4. 貢献度
  const eff = efficiency(game, 'own');
  const effTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, ['順', '選手', '貢献度', '1Qあたり', 'EFF', '出場Q', '得点', 'OR', 'DR', 'AST', 'STL', 'シュート失敗', 'FT失敗', 'TO', 'F'].map(c => h('th', {}, c)))),
    h('tbody', {}, eff.map((r, i) => h('tr', {},
      h('td', {}, i + 1), h('td', { class: 'left' }, nameOf('own', r.playerId)), h('td', { class: 'eff' }, r.gmsc.toFixed(1)),
      h('td', {}, r.gmscPerQ == null ? '-' : r.gmscPerQ.toFixed(1)), h('td', {}, r.eff), h('td', {}, r.qp),
      h('td', {}, r.pts), h('td', {}, r.orb), h('td', {}, r.drb), h('td', {}, r.ast), h('td', {}, r.stl), h('td', {}, r.fgMiss), h('td', {}, r.ftMiss), h('td', {}, r.tov), h('td', {}, r.pf)))));

  // 5. 5人の組み合わせ
  const lus = lineups(game, 'own');
  const luTable = lus.length
    ? h('table', { class: 'stats ana-table' },
      h('thead', {}, h('tr', {}, ['5人', '回数', '得点', '失点', '＋／－'].map(c => h('th', {}, c)))),
      h('tbody', {}, lus.map(l => h('tr', {},
        h('td', { class: 'left' }, [...l.players].map(id => game.players.own.find(p => p.id === id)?.number ?? '?').sort((a, b) => a - b).map(n => '#' + n).join(' ')),
        h('td', {}, l.times), h('td', {}, l.for), h('td', {}, l.against),
        h('td', { class: l.diff > 0 ? 'plus' : l.diff < 0 ? 'minus' : '' }, (l.diff > 0 ? '+' : '') + l.diff)))))
    : h('p', { class: 'muted' }, 'メンバーの記録がありません。');

  // 6. Qごと
  const qRows = quarterTeamStats(game, 'own');
  const qTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, ['Q', '得点', 'シュート', '成功率', 'FT', 'Oリバ', 'Dリバ', 'TO', 'ファウル'].map(c => h('th', {}, c)))),
    h('tbody', {}, qRows.map(r => h('tr', {},
      h('td', {}, quarterLabel(r.q)), h('td', {}, r.pts), h('td', {}, `${r.fgm}/${r.fga}`), h('td', {}, pctText(r.fga ? r.fgm / r.fga : null)),
      h('td', {}, `${r.ftm}/${r.fta}`), h('td', {}, r.orb), h('td', {}, r.drb), h('td', {}, r.tov), h('td', {}, r.pf)))));

  // 7. ペイントタッチ（記録したときだけ）
  const ptc = paintTouches(game);
  const hasPT = game.events.some(e => e.type === 'PT');
  const ptQs = [...new Set(game.events.map(e => e.q).filter(Boolean))].sort((a, b) => a - b);
  const ptSum = t => Object.values(ptc[t]).reduce((a, b) => a + b, 0);
  const ptRow = (t, label) => h('tr', {}, h('th', {}, label), ptQs.map(q => h('td', {}, ptc[t][q] || 0)), h('td', {}, h('b', {}, ptSum(t))));
  const ptTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, h('th', {}), ptQs.map(q => h('th', {}, quarterLabel(q))), h('th', {}, '計'))),
    h('tbody', {}, ptRow('own', teamName), ptRow('opp', oppName)));
  const ptByPlayer = efficiencyRowsPT(game);

  root.append(
    h('header', { class: 'topbar' },
      h('button', { class: 'btn', onclick: () => showScreen('review') }, '振り返りに戻る'),
      h('h1', {}, `この試合の分析　${teamName} ${s.own} - ${s.opp} ${oppName}`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn primary', onclick: () => openExportMenu({
        title: 'この試合の分析を PDF に', pdfName: `${game.date}_${safeName(oppName)}_分析.pdf`,
        getEl: () => document.getElementById('app'), breakSelector: 'section.ana' }) }, 'PDF・ドライブ'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => showScreen('help', { from: 'analysis', topic: 'terms' }) }, '用語の説明')),
    h('p', { class: 'muted' }, `${game.date}　${[game.tournament, game.venue].filter(Boolean).join('　')}`),
    h('section', { class: 'ana' }, h('h2', {}, '得点の流れ'), chart,
      h('p', { class: 'muted small' }, '横は得点が入った順、縦は点数。点線は Q の区切り、▲ はタイムアウト（青：自チーム、橙：相手）。')),
    h('section', { class: 'ana' }, h('h2', {}, 'ラン（相手に点を与えずに 6点以上）'), runList),
    h('section', { class: 'ana' }, h('h2', {}, '4ファクター（勝ち負けを決める4つの要素）'), ffTable,
      h('p', { class: 'muted small' }, '色の付いた方が有利。ターンオーバーは、記録したターンオーバーと相手のスティールの多い方で数えます。')),
    h('section', { class: 'ana' }, h('h2', {}, `選手の貢献度（${teamName}）`), effTable,
      h('p', { class: 'muted small' }, '貢献度（ゲームスコア・NBA で使われる式）＝ 得点 ＋ 0.4×FG成功 − 0.7×FG試投 − 0.4×FT失敗 ＋ 0.7×OR ＋ 0.3×DR ＋ STL ＋ 0.7×AST − 0.4×F − TO。1Qあたり ＝ 貢献度 ÷ 出場Q（出場時間の違う選手どうしを比べるとき）。EFF（Bリーグの式）＝ 得点＋リバウンド＋アシスト＋スティール − シュート失敗 − FT失敗 − TO。ブロックは記録していないので、どちらも入れていません。出場した選手だけ。')),
    h('section', { class: 'ana' }, h('h2', {}, `5人の組み合わせ（${teamName}）`), luTable,
      h('p', { class: 'muted small' }, 'その5人がコートにいた間の得点と失点。回数は、その5人でコートに出た回数。')),
    h('section', { class: 'ana' }, h('h2', {}, `Qごとの数字（${teamName}）`), qTable),
    hasPT ? h('section', { class: 'ana' }, h('h2', {}, 'ペイントタッチ（ボールがペイントエリアに入った回数）'), ptTable,
      ptByPlayer.length ? h('p', { class: 'muted small' }, `選手別（${teamName}）：` + ptByPlayer.map(([p, n]) => `#${p.number} ${n}回`).join('、')) : null,
      h('p', { class: 'muted small' }, '多いほど、ゴールに近いところまで攻め込めています。')) : null);
}

// 自チームの選手別ペイントタッチ（選手を選んで記録した分だけ）
function efficiencyRowsPT(game) {
  const n = {};
  for (const e of game.events) if (e.type === 'PT' && e.team === 'own' && e.playerId) n[e.playerId] = (n[e.playerId] || 0) + 1;
  return game.players.own.filter(p => n[p.id]).sort((a, b) => n[b.id] - n[a.id]).map(p => [p, n[p.id]]);
}
