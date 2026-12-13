// 1試合の分析（得点の流れ、ラン、4ファクター、貢献度、5人の組み合わせ、Qごとの数字）。すべて純粋関数。
import { POINTS, boxScore } from './stats.js';

const FGA = ['P2M', 'P2X', 'P3M', 'P3X'];
const FGM = ['P2M', 'P3M'];

// 得点の流れ：得点が入るたびの点数。qEnds は Q が終わった位置（それまでに入った得点の数）、
// timeouts はタイムアウトを取った位置
export function scoreFlow(game) {
  const s = { own: 0, opp: 0 };
  const points = [{ n: 0, q: 1, own: 0, opp: 0, team: null }];
  const qEnds = [], timeouts = [];
  for (const e of game.events) {
    if (POINTS[e.type]) {
      s[e.team] += POINTS[e.type];
      points.push({ n: points.length, q: e.q, own: s.own, opp: s.opp, team: e.team });
    } else if (e.type === 'QEND') {
      qEnds.push({ q: e.q, n: points.length - 1 });
    } else if (e.type === 'TIMEOUT') {
      timeouts.push({ q: e.q, team: e.team, n: points.length - 1 });
    }
  }
  return { points, qEnds, timeouts };
}

// ラン：相手に点を取られずに、片方が続けて min 点以上取った場面
export function findRuns(game, min = 6) {
  const runs = [];
  const s = { own: 0, opp: 0 };
  let cur = null;
  const close = () => { if (cur && cur.pts >= min) runs.push(cur); };
  for (const e of game.events) {
    const pts = POINTS[e.type];
    if (!pts) continue;
    if (!cur || cur.team !== e.team) {
      close();
      cur = { team: e.team, pts: 0, fromQ: e.q, toQ: e.q, from: { ...s } };
    }
    s[e.team] += pts;
    cur.pts += pts;
    cur.toQ = e.q;
    cur.to = { ...s };
  }
  close();
  return runs;
}

// チームの合計（相手も同じ形で出す）
export function teamTotals(game, team, filter = () => true) {
  const t = { fgm: 0, fga: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, tov: 0, pf: 0, pts: 0, pt: 0 };
  for (const e of game.events) {
    if (e.team !== team || !filter(e)) continue;
    if (FGA.includes(e.type)) t.fga++;
    if (FGM.includes(e.type)) t.fgm++;
    if (e.type === 'P3M' || e.type === 'P3X') t.p3a++;
    if (e.type === 'P3M') t.p3m++;
    if (e.type === 'FTM') { t.ftm++; t.fta++; }
    if (e.type === 'FTX') t.fta++;
    if (e.type === 'ORB') t.orb++;
    if (e.type === 'DRB') t.drb++;
    if (e.type === 'AST') t.ast++;
    if (e.type === 'STL') t.stl++;
    if (e.type === 'TOV') t.tov++;
    if (e.type === 'PF') t.pf++;
    if (e.type === 'PT') t.pt++;
    if (POINTS[e.type]) t.pts += POINTS[e.type];
  }
  return t;
}

const ratio = (a, b) => (b ? a / b : null);

// 4ファクター（Dean Oliver）。攻撃回数は 試投 − Oリバウンド ＋ ターンオーバー ＋ 0.44×フリースロー試投 で推定する。
// ターンオーバーは、記録したターンオーバーと、相手に記録したスティールの多いほうを使う（片方しか記録しないことが多いため）
export function fourFactors(game) {
  const own = teamTotals(game, 'own'), opp = teamTotals(game, 'opp');
  const side = (t, o) => {
    const tov = Math.max(t.tov, o.stl);
    const poss = t.fga - t.orb + tov + 0.44 * t.fta;
    return {
      efg: ratio(t.fgm + 0.5 * t.p3m, t.fga),
      tov: ratio(tov, poss),
      orb: ratio(t.orb, t.orb + o.drb),
      ftr: ratio(t.ftm, t.fga),
      poss: Math.round(poss * 10) / 10,
      ppp: ratio(t.pts, poss),
    };
  };
  return { own: side(own, opp), opp: side(opp, own) };
}

// 貢献度。今の記録（ブロックは記録しない）で計算できる形にしている
// ・EFF（Bリーグ・国際大会の公式の式）：得点＋リバウンド＋アシスト＋スティール（＋ブロック）−シュート失敗−FT失敗−ターンオーバー
// ・ゲームスコア（NBA で使われる J.ホリンジャーの式）：得点＋0.4×FG成功−0.7×FG試投−0.4×FT失敗＋0.7×Oリバ＋0.3×Dリバ
//   ＋スティール＋0.7×アシスト（＋0.7×ブロック）−0.4×ファウル−ターンオーバー。リバウンドの種類やファウルまで重みを付けて見る
// ・1Qあたり：ミニバスは出る Q の数が選手で違うので、出場した Q の数で割って比べられるようにする
export function gameScore(r) {
  const fgm = r.p2m + r.p3m, fga = r.p2a + r.p3a;
  const v = r.pts + 0.4 * fgm - 0.7 * fga - 0.4 * (r.fta - r.ftm) + 0.7 * r.orb + 0.3 * r.drb + r.stl + 0.7 * r.ast - 0.4 * r.pf - r.tov;
  return Math.round(v * 10) / 10;
}
const perQ = (v, q) => (q ? Math.round((v / q) * 10) / 10 : null);

export function efficiency(game, team) {
  return boxScore(game, team)
    .filter(r => r.quarters.length)
    .map(r => {
      const fgMiss = (r.p2a - r.p2m) + (r.p3a - r.p3m);
      const ftMiss = r.fta - r.ftm;
      const eff = r.pts + r.reb + r.ast + r.stl - fgMiss - ftMiss - r.tov;
      const gmsc = gameScore(r);
      const qp = r.quarters.length;
      return { ...r, fgMiss, ftMiss, eff, gmsc, qp, effPerQ: perQ(eff, qp), gmscPerQ: perQ(gmsc, qp) };
    })
    .sort((a, b) => b.gmsc - a.gmsc || b.eff - a.eff || b.pts - a.pts);
}

// 5人の組み合わせ：その5人がコートにいた間の 得点・失点。times は何回その5人になったか
export function lineups(game, team = 'own') {
  const other = team === 'own' ? 'opp' : 'own';
  const map = new Map();
  let court = [];
  let key = null;
  const enter = () => {
    if (court.length !== 5) { key = null; return; }
    key = [...court].sort().join(',');
    if (!map.has(key)) map.set(key, { players: [...court], for: 0, against: 0, times: 0 });
    map.get(key).times++;
  };
  for (const e of game.events) {
    if (e.team === team && e.type === 'LINEUP') { court = [...e.players]; enter(); continue; }
    if (e.team === team && e.type === 'SUB') {
      court = court.map(id => (id === e.outId ? e.inId : id));
      enter();
      continue;
    }
    if (!key || !POINTS[e.type]) continue;
    const l = map.get(key);
    if (e.team === team) l.for += POINTS[e.type];
    else if (e.team === other) l.against += POINTS[e.type];
  }
  return [...map.values()]
    .map(l => ({ ...l, diff: l.for - l.against }))
    .sort((a, b) => b.diff - a.diff || b.for - a.for);
}

// Qごとのチームの数字
export function quarterTeamStats(game, team) {
  const qs = [...new Set(game.events.map(e => e.q).filter(Boolean))].sort((a, b) => a - b);
  return qs.map(q => ({ q, ...teamTotals(game, team, e => e.q === q) }));
}
