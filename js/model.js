// 試合の記録（イベント列）の作成と変更。すべて元のオブジェクトを変えずに新しいものを返す。

export const PLAY_TYPES = ['P2M', 'P2X', 'P3M', 'P3X', 'FTM', 'FTX', 'ORB', 'DRB', 'AST', 'STL', 'TOV', 'PF'];

export const PLAY_LABELS = {
  P2M: '2P成功', P2X: '2P失敗', P3M: '3P成功', P3X: '3P失敗', FTM: 'FT成功', FTX: 'FT失敗',
  ORB: 'Oリバウンド', DRB: 'Dリバウンド', AST: 'アシスト', STL: 'スティール', TOV: 'ターンオーバー', PF: 'ファウル',
  SUB: '交代', LINEUP: 'メンバー', TIMEOUT: 'タイムアウト', QEND: 'Q終了',
};

function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function touch(game, events) {
  return { ...game, events, sent: false, updatedAt: new Date().toISOString() };
}

export function createGame({ date, tournament = '', venue = '', opponent = '', ownPlayers = [], oppNumbers = [], info = {} }) {
  return {
    id: newId(),
    date,
    tournament,
    venue,
    opponent,
    // 任意：gameNo, startTime, crewChief, umpire1, umpire2, ownCoach, ownAssistant, oppCoach, oppAssistant
    info: { ...info },
    players: {
      own: ownPlayers.map(p => ({ id: p.id, name: p.name, number: p.number })),
      opp: oppNumbers.map(n => ({ id: 'opp-' + n, number: n })),
    },
    events: [],
    status: 'live',
    sent: false,
    updatedAt: new Date().toISOString(),
  };
}

export function addEvent(game, partialEvent) {
  const event = { ...partialEvent, id: newId() };
  if (event.players) event.players = [...event.players];
  return touch(game, [...game.events, event]);
}

export function undo(game) {
  if (game.events.length === 0) return game;
  return touch(game, game.events.slice(0, -1));
}

export function removeEvent(game, eventId) {
  return touch(game, game.events.filter(e => e.id !== eventId));
}

export function replaceEvent(game, eventId, patch) {
  return touch(game, game.events.map(e => (e.id === eventId ? { ...e, ...patch, id: e.id } : e)));
}

export function currentQuarter(game) {
  for (let i = game.events.length - 1; i >= 0; i--) {
    if (game.events[i].type === 'LINEUP') return game.events[i].q;
  }
  return 1;
}

// uptoIndex: この添字のイベントの直前までを適用する（省略時は全件）
export function onCourt(game, team, uptoIndex = game.events.length) {
  let court = [];
  for (let i = 0; i < uptoIndex && i < game.events.length; i++) {
    const e = game.events[i];
    if (e.team !== team) continue;
    if (e.type === 'LINEUP') court = [...e.players];
    else if (e.type === 'SUB') court = court.map(id => (id === e.outId ? e.inId : id));
  }
  return court;
}

// 最後の QEND があればその Q は終わっている
export function quarterEnded(game) {
  const last = game.events.at(-1);
  return !!last && last.type === 'QEND';
}

export function playerById(game, id) {
  return game.players.own.find(p => p.id === id) || game.players.opp.find(p => p.id === id) || null;
}

export function quarterLabel(q) {
  return q <= 4 ? `第${q}Q` : `延長${q - 4}`;
}

function lastQendIndex(game) {
  for (let i = game.events.length - 1; i >= 0; i--) if (game.events[i].type === 'QEND') return i;
  return -1;
}

// 両チームの LINEUP が、最後の Q終了 より後にそろっていなければ、メンバー選択が必要
export function needsLineup(game) {
  const after = game.events.slice(lastQendIndex(game) + 1);
  const has = team => after.some(e => e.type === 'LINEUP' && e.team === team);
  return !(has('own') && has('opp'));
}

export function nextQuarter(game) {
  const i = lastQendIndex(game);
  return i < 0 ? 1 : game.events[i].q + 1;
}

// 「4-7, 10 12」「４～６」のような入力を背番号の配列にする（重複なし・昇順）
export function parseNumbers(text) {
  const norm = String(text || '')
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[～〜ー－−]/g, '-');
  const set = new Set();
  for (const part of norm.split(/[\s,、，]+/)) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
      for (let n = a; n <= b && n - a < 100; n++) set.add(n);
    } else if (/^\d+$/.test(part)) set.add(Number(part));
  }
  return [...set].sort((a, b) => a - b);
}
