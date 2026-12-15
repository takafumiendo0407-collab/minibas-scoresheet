// シーズン集計の画面（ホームの「シーズン集計」から開く。いまのチーム・シーズンの終わった試合が対象）
import { h } from './dom.js';
import { state, showScreen, openGame } from './app.js';
import { openExportMenu, safeName } from './export.js';
import { seasonSummary, seasonPlayers, playerTrend, TREND_METRICS, gameResults, winLossFactors, seasonShotChart } from '../season.js';
import { zonePanel, heatPanel } from './court.js';
import { byNumber } from '../model.js';

const pctText = v => (v == null ? '-' : (Math.round(v * 1000) / 10).toFixed(1) + '%');
const one = v => (Math.round(v * 10) / 10).toFixed(1);
const md = d => (d || '').slice(5).replace('-', '/');

// 成長グラフ（試合ごとの折れ線。出なかった試合は線を切る）
export function trendSvg(rows, key) {
  const W = 720, H = 240, L = 40, R = 14, T = 16, B = 40;
  const isPct = key === 'fgp';
  const vals = rows.map(r => (r.played && r[key] != null ? (isPct ? r[key] * 100 : r[key]) : null));
  const nums = vals.filter(v => v != null);
  const lo = Math.min(0, ...nums);
  let hi = isPct ? 100 : Math.max(4, ...nums);
  const step = isPct ? 20 : hi > 40 ? 10 : hi > 16 ? 5 : 2;
  hi = Math.ceil(hi / step) * step;
  const low = Math.floor(lo / step) * step;
  const n = Math.max(1, rows.length - 1);
  const x = i => (rows.length === 1 ? (L + W - R) / 2 : L + (i / n) * (W - L - R));
  const y = v => T + (1 - (v - low) / (hi - low || 1)) * (H - T - B);
  let svg = '';
  for (let v = low; v <= hi; v += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#9ca3af' : '#e5e7eb'}"/>`
      + `<text x="${L - 6}" y="${y(v)}" text-anchor="end" dominant-baseline="middle" font-size="11" fill="#6b7280">${v}${isPct ? '%' : ''}</text>`;
  }
  let d = '', pen = false;
  vals.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    pen = true;
  });
  svg += `<path d="${d}" fill="none" stroke="#2563eb" stroke-width="2.5"/>`;
  rows.forEach((r, i) => {
    const v = vals[i];
    const label = rows.length <= 12 || i % Math.ceil(rows.length / 12) === 0;
    if (label) svg += `<text x="${x(i)}" y="${H - B + 16}" text-anchor="middle" font-size="11" fill="#374151">${md(r.date)}</text>`;
    if (v == null) {
      svg += `<text x="${x(i)}" y="${H - B - 4}" text-anchor="middle" font-size="10" fill="#9ca3af">欠</text>`;
      return;
    }
    svg += `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="#2563eb"><title>${md(r.date)} vs ${r.opponent}：${isPct ? one(v) + '%' : v}</title></circle>`
      + `<text x="${x(i)}" y="${y(v) - 9}" text-anchor="middle" font-size="11" fill="#1e3a8a">${isPct ? Math.round(v) : v}</text>`;
  });
  return `<svg class="flow-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

export function renderSeason(root) {
  const { store } = state;
  const settings = store.getSettings();
  const teamName = settings.teamName || '自チーム';
  const games = store.listGames();
  const sum = seasonSummary(games);
  const header = h('header', { class: 'topbar' },
    h('button', { class: 'btn', onclick: () => showScreen('home') }, 'ホーム'),
    h('h1', {}, `シーズン集計　${teamName}　${settings.season || ''}`),
    h('div', { class: 'spacer' }),
    sum.games ? h('button', { class: 'btn primary', onclick: () => openExportMenu({
      title: 'シーズン集計を PDF に', pdfName: `シーズン集計_${safeName(settings.season)}_${new Date().toISOString().slice(0, 10)}.pdf`,
      getEl: () => document.getElementById('app'), breakSelector: 'section.ana' }) }, 'PDF・ドライブ') : null,
    h('button', { class: 'btn', onclick: () => showScreen('help', { from: 'season', topic: 'season' }) }, '使い方'));
  if (!sum.games) {
    root.append(header, h('p', { class: 'muted' }, 'まだ終わった試合がありません。試合を記録して「試合終了」を押すと、ここに集計されます。'));
    return;
  }
  const params = state.params || {};
  const players = seasonPlayers(games);
  // 選手や項目を選び直したときは、画面を描き直しても今の位置のままにする
  const go = patch => {
    const y = window.scrollY;
    showScreen('season', { ...params, ...patch });
    window.scrollTo(0, y);
  };

  // 1. まとめ
  const card = (label, value) => h('div', { class: 'metric' }, h('div', { class: 'muted' }, label), h('div', { class: 'metric-v' }, value));
  const cards = h('div', { class: 'metric-row' },
    card('試合', `${sum.games}`),
    card('勝敗', `${sum.wins}勝 ${sum.losses}敗` + (sum.draws ? ` ${sum.draws}分` : '')),
    card('平均得点', one(sum.ptsFor)),
    card('平均失点', one(sum.ptsAgainst)));

  // 2. 選手の成績
  const pTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, ['#', '選手', '試合', '貢献度', '1Qあたり', '得点', 'REB', 'AST', 'STL', 'TO', 'シュート', 'FT', 'EFF', '＋／－'].map(c => h('th', {}, c)))),
    h('tbody', {}, players.map(p => h('tr', {},
      h('td', {}, p.number), h('td', { class: 'left' }, p.name || ''), h('td', {}, p.games),
      h('td', { class: 'eff' }, one(p.avg.gmsc)), h('td', {}, p.avg.gmscPerQ == null ? '-' : one(p.avg.gmscPerQ)),
      h('td', {}, one(p.avg.pts)), h('td', {}, one(p.avg.reb)), h('td', {}, one(p.avg.ast)), h('td', {}, one(p.avg.stl)), h('td', {}, one(p.avg.tov)),
      h('td', {}, `${p.fgm}/${p.fga}（${pctText(p.fga ? p.fgm / p.fga : null)}）`),
      h('td', {}, `${p.ftm}/${p.fta}（${pctText(p.fta ? p.ftm / p.fta : null)}）`),
      h('td', {}, one(p.avg.eff)),
      h('td', { class: p.plusMinus > 0 ? 'plus' : p.plusMinus < 0 ? 'minus' : '' }, (p.plusMinus > 0 ? '+' : '') + p.plusMinus)))));

  // 3. 成長グラフ
  const tp = players.some(p => p.playerId === params.trendPlayer) ? params.trendPlayer : players[0]?.playerId;
  const tm = TREND_METRICS.some(([k]) => k === params.trendMetric) ? params.trendMetric : 'pts';
  const trend = h('div', { class: 'flow-chart' });
  trend.innerHTML = trendSvg(playerTrend(games, tp), tm);
  const trendBox = h('div', {},
    h('div', { class: 'heat-filters' },
      h('select', { onchange: e => go({ trendPlayer: e.target.value }) },
        [...players].sort(byNumber).map(p => h('option', { value: p.playerId, selected: p.playerId === tp }, `#${p.number} ${p.name || ''}`))),
      h('select', { onchange: e => go({ trendMetric: e.target.value }) },
        TREND_METRICS.map(([k, label]) => h('option', { value: k, selected: k === tm }, label)))),
    trend);

  // 4. 試合ごと
  const rs = gameResults(games);
  const gTable = h('table', { class: 'stats ana-table' },
    h('thead', {}, h('tr', {}, ['日付', '相手', 'スコア', '', 'シュート決定率', 'ターンオーバー', 'Oリバウンド', 'FT率', ''].map(c => h('th', {}, c)))),
    h('tbody', {}, [...rs].reverse().map(r => h('tr', {},
      h('td', {}, r.date), h('td', { class: 'left' }, r.opponent), h('td', {}, `${r.own} - ${r.opp}`),
      h('td', { class: r.result === 'W' ? 'plus' : r.result === 'L' ? 'minus' : '' }, r.result === 'W' ? '勝' : r.result === 'L' ? '負' : '分'),
      h('td', {}, pctText(r.ff.own.efg)), h('td', {}, pctText(r.ff.own.tov)), h('td', {}, pctText(r.ff.own.orb)), h('td', {}, pctText(r.ff.own.ftr)),
      h('td', {}, h('button', { class: 'btn small', onclick: () => { openGame(r.id); showScreen('analysis'); } }, '分析'))))));

  // 5. 勝ち試合と負け試合の差
  const wl = winLossFactors(games);
  const wlRow = (label, k, hi) => {
    const a = wl.win.own[k], b = wl.loss.own[k];
    const diff = a != null && b != null ? (a - b) * (hi ? 1 : -1) : null;
    return h('tr', {}, h('th', {}, label), h('td', {}, pctText(a)), h('td', {}, pctText(b)),
      h('td', { class: diff == null ? '' : diff > 0.03 ? 'plus' : diff < -0.03 ? 'minus' : '' }, diff == null ? '-' : (diff > 0.03 ? '勝ちに大きく関係' : diff < -0.03 ? '逆の傾向' : '差は小さい')));
  };
  const wlBox = wl.win.games && wl.loss.games
    ? h('table', { class: 'stats ana-table' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, `勝った試合（${wl.win.games}）`), h('th', {}, `負けた試合（${wl.loss.games}）`), h('th', {}, ''))),
      h('tbody', {},
        h('tr', {}, h('th', {}, '平均得点'), h('td', {}, one(wl.win.pts)), h('td', {}, one(wl.loss.pts)), h('td', {})),
        h('tr', {}, h('th', {}, '平均失点'), h('td', {}, one(wl.win.against)), h('td', {}, one(wl.loss.against)), h('td', {})),
        wlRow('シュートの決定率（eFG%）', 'efg', true),
        wlRow('ターンオーバーの多さ（TOV%）', 'tov', false),
        wlRow('Oリバウンドを取れた割合（ORB%）', 'orb', true),
        wlRow('フリースローをもらえた多さ（FT率）', 'ftr', true)))
    : h('p', { class: 'muted' }, '勝った試合と負けた試合が両方そろうと出ます。');

  // 6. シュート分布
  const shooters = players.filter(p => p.fga);
  const oppChart = seasonShotChart(games, null, 'opp');
  const shotTeam = params.shotTeam === 'opp' && oppChart.points.length ? 'opp' : 'own';
  const sp = shotTeam === 'own' && shooters.some(p => p.playerId === params.shotPlayer) ? params.shotPlayer : '';
  const chart = shotTeam === 'opp' ? oppChart : seasonShotChart(games, sp || null);
  const ownHas = seasonShotChart(games).points.length > 0;
  const teamSel = oppChart.points.length ? h('select', { onchange: e => go({ shotTeam: e.target.value, shotPlayer: '' }) },
    h('option', { value: 'own', selected: shotTeam === 'own' }, '自チームのシュート'),
    h('option', { value: 'opp', selected: shotTeam === 'opp' }, '相手チームのシュート（打たれた場所）')) : null;
  const shotBox = chart.points.length || (shotTeam === 'own' && oppChart.points.length)
    ? h('div', {},
      h('div', { class: 'heat-filters' }, teamSel,
        shotTeam === 'own' && ownHas ? h('select', { onchange: e => go({ shotPlayer: e.target.value }) },
          h('option', { value: '' }, '全員'),
          [...shooters].sort(byNumber).map(p => h('option', { value: p.playerId, selected: p.playerId === sp }, `#${p.number} ${p.name || ''}`))) : null),
      h('div', { class: 'shot-pair' }, zonePanel(chart), heatPanel(chart.points)),
      h('p', { class: 'muted small' }, `位置のあるシュート ${chart.points.length}本で集計（位置なし ${chart.none.a}本は含まない）`))
    : h('p', { class: 'muted' }, 'シュートの位置が入った試合がまだありません。');

  root.append(header,
    h('p', { class: 'muted' }, `このチーム・シーズンの、終わった試合 ${sum.games}試合を集計しています（この端末に残っている試合のみ）。`),
    cards,
    h('section', { class: 'ana' }, h('h2', {}, '選手の成績（1試合平均）'), pTable,
      h('p', { class: 'muted small' }, '貢献度（ゲームスコア）・得点〜TO・EFF は1試合平均。1Qあたり は シーズンの貢献度の合計 ÷ 出場したQの合計。シュート・FT は シーズンの合計（成功/試投と成功率）。＋／－ はシーズンの合計。')),
    h('section', { class: 'ana' }, h('h2', {}, '成長グラフ'), trendBox,
      h('p', { class: 'muted small' }, '横は試合（日付の古い順）。「欠」はその試合に出場していないことを表します。')),
    h('section', { class: 'ana' }, h('h2', {}, '試合ごとの結果'), gTable,
      h('p', { class: 'muted small' }, 'ターンオーバーは低いほど良く、ほかは高いほど良い数字です。「分析」でその試合の分析を開きます。')),
    h('section', { class: 'ana' }, h('h2', {}, '勝った試合と負けた試合の差（自チーム）'), wlBox,
      h('p', { class: 'muted small' }, '4ファクターの平均。差が大きい項目ほど、このチームの勝ち負けに関係しています。')),
    h('section', { class: 'ana' }, h('h2', {}, 'シュートの分布（シーズン合計）'), shotBox));
}
