// イベント列から集計する。すべて純粋関数。
import { SHOT_ZONES, SHOT_TYPES, zoneOf } from './model.js';
export const POINTS = { P2M: 2, P3M: 3, FTM: 1 };

function maxQuarter(game) {
  return game.events.reduce((m, e) => Math.max(m, e.q || 0), 0);
}

// シュートの場所の集計（2P・3P）。playerId を渡すとその選手だけ。
// zones：エリアごとの {m: 成功, a: 試投}、none：場所なし、points：コート図の位置があるもの
export function shotChart(game, team, playerId = null) {
  const zones = Object.fromEntries(SHOT_ZONES.map(([k]) => [k, { m: 0, a: 0 }]));
  const none = { m: 0, a: 0 };
  const points = [];
  for (const e of game.events) {
    if (e.team !== team || !SHOT_TYPES.includes(e.type)) continue;
    if (playerId && e.playerId !== playerId) continue;
    const made = e.type === 'P2M' || e.type === 'P3M';
    // 位置があれば、いまの区分けでエリアを決め直す（区分けを変えても、前の記録がそのまま使える）
    const zone = e.x != null && e.y != null ? zoneOf(e.x, e.y) : e.zone;
    const z = zones[zone] || none;
    z.a++;
    if (made) z.m++;
    if (e.x != null && e.y != null) points.push({ x: e.x, y: e.y, made });
  }
  return { zones, none, points };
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
    orb: 0, drb: 0, reb: 0, ast: 0, stl: 0, tov: 0, pf: 0, pt: 0,
    quarters: [], plusMinus: 0,
  };
}

const COUNT = {
  P2M: ['p2m', 'p2a'], P2X: ['p2a'], P3M: ['p3m', 'p3a'], P3X: ['p3a'], FTM: ['ftm', 'fta'], FTX: ['fta'],
  ORB: ['orb', 'reb'], DRB: ['drb', 'reb'], AST: ['ast'], STL: ['stl'], TOV: ['tov'], PF: ['pf'], PT: ['pt'],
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
    out.push({ id: e.id, q: e.q, team: e.team, points: pts, total: totals[e.team], number: p ? p.number : null });
  }
  return out;
}

export function pct(made, att) {
  return att ? Math.round((made / att) * 100) + '%' : '-';
}

// 出場の印（一般用の Player in 欄）：第1Q開始時の5人は starter（○付きの×）、
// 途中から出た選手は in（最初に出たクォーターの色の×）
export function participation(game, team) {
  const out = {};
  let firstLineup = true;
  for (const e of game.events) {
    if (e.team !== team) continue;
    if (e.type === 'LINEUP') {
      for (const id of e.players) if (!out[id]) out[id] = { kind: firstLineup ? 'starter' : 'in', q: e.q };
      firstLineup = false;
    } else if (e.type === 'SUB' && !out[e.inId]) {
      out[e.inId] = { kind: 'in', q: e.q };
    }
  }
  return out;
}

// ミニバスの出場時限：クォーターの最初から出た選手は start（／）、途中から出た選手は in（＼）
export function quarterParticipation(game, team) {
  const out = {};
  for (const e of game.events) {
    if (e.team !== team) continue;
    if (e.type === 'LINEUP') for (const id of e.players) (out[id] ||= {})[e.q] = 'start';
    else if (e.type === 'SUB') {
      const m = (out[e.inId] ||= {});
      if (!m[e.q]) m[e.q] = 'in';
    }
  }
  return out;
}

// ファウルのあとに相手が打ったフリースローの本数（交代・タイムアウトと、バスケットカウントの得点は飛ばす）
function freeThrowsAfter(game, i) {
  const team = game.events[i].team;
  let n = 0;
  for (let k = i + 1; k < game.events.length; k++) {
    const e = game.events[k];
    if (e.type === 'SUB' || e.type === 'TIMEOUT' || e.type === 'PT') continue;
    if (e.team !== team && (e.type === 'FTM' || e.type === 'FTX')) { n++; continue; }
    if (n === 0 && e.team !== team && (e.type === 'P2M' || e.type === 'P3M')) continue;
    break;
  }
  return n;
}

// 選手ごとのファウルの記号（種類が無ければ P）、クォーター、フリースローの本数
export function foulMarks(game, team) {
  const out = {};
  game.events.forEach((e, i) => {
    if (e.type !== 'PF' || e.team !== team) return;
    // オフェンスファウル（O）はパーソナルファウルなので、スコアシートには P と書き、フリースローは付かない
    const offensive = e.foulType === 'O';
    (out[e.playerId] ||= []).push({ id: e.id, q: e.q, type: offensive ? 'P' : e.foulType || 'P', ...(offensive ? { offensive } : {}), ft: offensive ? 0 : freeThrowsAfter(game, i) });
  });
  return out;
}

// 失格・退場（GD）になったファウルの位置。T 2個、U 2個、T と U 1個ずつのいずれか。なければ -1
export function disqualifiedAfter(list) {
  let t = 0, u = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i].type === 'T') t++;
    if (list[i].type === 'U') u++;
    if (t >= 2 || u >= 2 || (t >= 1 && u >= 1)) return i;
  }
  return -1;
}

// そのクォーター（延長）が終わっているか
export function periodEnded(game, q) {
  return game.status === 'final' || game.events.some(e => e.type === 'QEND' && e.q === q);
}

// タイムアウトを取ったクォーター（順番どおり）
export function timeoutMarks(game) {
  const out = { own: [], opp: [] };
  for (const e of game.events) if (e.type === 'TIMEOUT') out[e.team].push(e.q);
  return out;
}

// タイムアウトの記録そのもの（スコアシートの枠から、その記録を直すため）
export function timeoutEvents(game) {
  const out = { own: [], opp: [] };
  for (const e of game.events) if (e.type === 'TIMEOUT') out[e.team].push(e);
  return out;
}
