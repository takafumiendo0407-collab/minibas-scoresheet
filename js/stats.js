// イベント列から集計する。すべて純粋関数。
export const POINTS = { P2M: 2, P3M: 3, FTM: 1 };

function maxQuarter(game) {
  return game.events.reduce((m, e) => Math.max(m, e.q || 0), 0);
}

export function score(game) {
  const s = { own: 0, opp: 0 };
  for (const e of game.events) if (POINTS[e.type]) s[e.team] += POINTS[e.type];
  return s;
}

export function quarterScores(game) {
  const n = maxQuarter(game);
  const qs = { own: Array(n).fill(0), opp: Array(n).fill(0) };
  for (const e of game.events) if (POINTS[e.type]) qs[e.team][e.q - 1] += POINTS[e.type];
  return qs;
}

// 延長は第4Qの続きとして数える（FIBA/JBA のルール）
export function teamFouls(game, q) {
  const f = { own: 0, opp: 0 };
  const inPeriod = eq => (q <= 4 ? eq === q : eq >= 4 && eq <= q);
  for (const e of game.events) if (e.type === 'PF' && inPeriod(e.q)) f[e.team]++;
  return f;
}

export function timeouts(game) {
  const n = maxQuarter(game);
  const t = { own: Array(n).fill(0), opp: Array(n).fill(0) };
  for (const e of game.events) if (e.type === 'TIMEOUT') t[e.team][e.q - 1]++;
  return t;
}

function emptyRow(p) {
  return {
    playerId: p.id, number: p.number, name: p.name || '',
    pts: 0, p2m: 0, p2a: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0,
    orb: 0, drb: 0, reb: 0, ast: 0, stl: 0, tov: 0, pf: 0,
    quarters: [], plusMinus: 0,
  };
}

const COUNT = {
  P2M: ['p2m', 'p2a'], P2X: ['p2a'], P3M: ['p3m', 'p3a'], P3X: ['p3a'], FTM: ['ftm', 'fta'], FTX: ['fta'],
  ORB: ['orb', 'reb'], DRB: ['drb', 'reb'], AST: ['ast'], STL: ['stl'], TOV: ['tov'], PF: ['pf'],
};

export function boxScore(game, team) {
  const rows = new Map(game.players[team].map(p => [p.id, emptyRow(p)]));
  const sideCourt = { own: [], opp: [] };
  const mark = (id, q) => {
    const r = rows.get(id);
    if (r && !r.quarters.includes(q)) r.quarters.push(q);
  };
  for (const e of game.events) {
    if (e.type === 'LINEUP') {
      sideCourt[e.team] = [...e.players];
      if (e.team === team) e.players.forEach(id => mark(id, e.q));
    } else if (e.type === 'SUB') {
      sideCourt[e.team] = sideCourt[e.team].map(id => (id === e.outId ? e.inId : id));
      if (e.team === team) mark(e.inId, e.q);
    }
    const r = e.playerId && e.team === team ? rows.get(e.playerId) : null;
    if (r && COUNT[e.type]) for (const k of COUNT[e.type]) r[k]++;
    if (r && POINTS[e.type]) r.pts += POINTS[e.type];
    if (POINTS[e.type]) {
      const sign = e.team === team ? 1 : -1;
      for (const id of sideCourt[team]) {
        const cr = rows.get(id);
        if (cr) cr.plusMinus += sign * POINTS[e.type];
      }
    }
  }
  for (const r of rows.values()) r.quarters.sort((a, b) => a - b);
  return [...rows.values()];
}

export function runningScore(game) {
  const totals = { own: 0, opp: 0 };
  const out = [];
  for (const e of game.events) {
    const pts = POINTS[e.type];
    if (!pts) continue;
    totals[e.team] += pts;
    const p = game.players[e.team].find(x => x.id === e.playerId);
    out.push({ q: e.q, team: e.team, points: pts, total: totals[e.team], number: p ? p.number : null });
  }
  return out;
}

export function pct(made, att) {
  return att ? Math.round((made / att) * 100) + '%' : '-';
}

// 出場の印：第1Q開始時の5人は 'starter'（ⓧ）、途中から出た選手は 'in'（×）
export function participation(game, team) {
  const out = {};
  let firstLineup = true;
  for (const e of game.events) {
    if (e.team !== team) continue;
    if (e.type === 'LINEUP') {
      for (const id of e.players) if (!out[id]) out[id] = firstLineup ? 'starter' : 'in';
      firstLineup = false;
    } else if (e.type === 'SUB' && !out[e.inId]) {
      out[e.inId] = 'in';
    }
  }
  return out;
}

// 選手ごとのファウルの記号（種類が無ければ P）とクォーター
export function foulMarks(game, team) {
  const out = {};
  for (const e of game.events) {
    if (e.type !== 'PF' || e.team !== team) continue;
    (out[e.playerId] ||= []).push({ q: e.q, type: e.foulType || 'P' });
  }
  return out;
}

// タイムアウトを取ったクォーター（順番どおり）
export function timeoutMarks(game) {
  const out = { own: [], opp: [] };
  for (const e of game.events) if (e.type === 'TIMEOUT') out[e.team].push(e.q);
  return out;
}
