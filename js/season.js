// シーズン集計（いまのチーム・シーズンの、終わった試合をまとめる）。すべて純粋関数。
import { score, shotChart } from './stats.js';
import { fourFactors, efficiency } from './analysis.js';
import { SHOT_ZONES, byNumber } from './model.js';

// 日付の古い順（同じ日は記録の古い順）
export function seasonGames(games) {
  return games.filter(g => g.status === 'final')
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.updatedAt || '').localeCompare(b.updatedAt || ''));
}

// 試合ごとの結果と4ファクター
export function gameResults(games) {
  return seasonGames(games).map(g => {
    const s = score(g);
    return { id: g.id, date: g.date, opponent: g.opponent || '相手', own: s.own, opp: s.opp,
      result: s.own > s.opp ? 'W' : s.own < s.opp ? 'L' : 'D', ff: fourFactors(g) };
  });
}

export function seasonSummary(games) {
  const rs = gameResults(games);
  const n = rs.length;
  const sum = k => rs.reduce((a, r) => a + r[k], 0);
  return {
    games: n,
    wins: rs.filter(r => r.result === 'W').length,
    losses: rs.filter(r => r.result === 'L').length,
    draws: rs.filter(r => r.result === 'D').length,
    ptsFor: n ? sum('own') / n : 0,
    ptsAgainst: n ? sum('opp') / n : 0,
  };
}

// 選手ごとの合計と平均。選手は id でまとめ、背番号・名前はいちばん新しい試合のものを使う
export function seasonPlayers(games) {
  const map = new Map();
  for (const g of seasonGames(games)) {
    for (const r of efficiency(g, 'own')) {
      const t = map.get(r.playerId) || { playerId: r.playerId, games: 0, pts: 0, reb: 0, orb: 0, drb: 0, ast: 0, stl: 0, tov: 0, pf: 0,
        fgm: 0, fga: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, eff: 0, gmsc: 0, qp: 0, plusMinus: 0 };
      t.number = r.number; t.name = r.name;
      t.games++;
      for (const k of ['pts', 'reb', 'orb', 'drb', 'ast', 'stl', 'tov', 'pf', 'p3m', 'p3a', 'ftm', 'fta', 'eff', 'gmsc', 'qp', 'plusMinus']) t[k] += r[k];
      t.fgm += r.p2m + r.p3m;
      t.fga += r.p2a + r.p3a;
      map.set(r.playerId, t);
    }
  }
  return [...map.values()].map(t => {
    const per = k => (t.games ? t[k] / t.games : 0);
    return { ...t, avg: { pts: per('pts'), reb: per('reb'), ast: per('ast'), stl: per('stl'), tov: per('tov'), eff: per('eff'), gmsc: per('gmsc'),
      gmscPerQ: t.qp ? t.gmsc / t.qp : null } };
  }).sort((a, b) => b.avg.pts - a.avg.pts || byNumber(a, b));
}

// 選手の試合ごとの数字（成長グラフ用）。出場しなかった試合は played: false
export const TREND_METRICS = [
  ['pts', '得点'], ['gmsc', '貢献度（ゲームスコア）'], ['eff', 'EFF'], ['fgp', 'シュート成功率'], ['reb', 'リバウンド'], ['ast', 'アシスト'], ['stl', 'スティール'], ['tov', 'ターンオーバー'],
];
export function playerTrend(games, playerId) {
  return seasonGames(games).map(g => {
    const r = efficiency(g, 'own').find(x => x.playerId === playerId);
    if (!r) return { date: g.date, opponent: g.opponent || '相手', played: false };
    const fga = r.p2a + r.p3a;
    return { date: g.date, opponent: g.opponent || '相手', played: true,
      pts: r.pts, eff: r.eff, gmsc: r.gmsc, reb: r.reb, ast: r.ast, stl: r.stl, tov: r.tov, fgp: fga ? (r.p2m + r.p3m) / fga : null };
  });
}

// 勝った試合と負けた試合の、4ファクターの平均
export function winLossFactors(games) {
  const rs = gameResults(games);
  const avg = (list, side, k) => {
    const vals = list.map(r => r.ff[side][k]).filter(v => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const pack = list => ({
    games: list.length,
    own: Object.fromEntries(['efg', 'tov', 'orb', 'ftr'].map(k => [k, avg(list, 'own', k)])),
    opp: Object.fromEntries(['efg', 'tov', 'orb', 'ftr'].map(k => [k, avg(list, 'opp', k)])),
    pts: list.length ? list.reduce((a, r) => a + r.own, 0) / list.length : null,
    against: list.length ? list.reduce((a, r) => a + r.opp, 0) / list.length : null,
  });
  return { win: pack(rs.filter(r => r.result === 'W')), loss: pack(rs.filter(r => r.result === 'L')) };
}

// シーズン全体のシュートの場所（team：own 自チーム／opp 相手チーム＝打たれた場所）
export function seasonShotChart(games, playerId = null, team = 'own') {
  const zones = Object.fromEntries(SHOT_ZONES.map(([k]) => [k, { m: 0, a: 0 }]));
  const none = { m: 0, a: 0 };
  const points = [];
  for (const g of seasonGames(games)) {
    const c = shotChart(g, team, playerId);
    for (const [k] of SHOT_ZONES) { zones[k].m += c.zones[k].m; zones[k].a += c.zones[k].a; }
    none.m += c.none.m; none.a += c.none.a;
    points.push(...c.points);
  }
  return { zones, none, points };
}
