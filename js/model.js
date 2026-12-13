// 試合の記録（イベント列）の作成と変更。すべて元のオブジェクトを変えずに新しいものを返す。

export const PLAY_TYPES = ['P2M', 'P2X', 'P3M', 'P3X', 'FTM', 'FTX', 'ORB', 'DRB', 'AST', 'STL', 'TOV', 'PF'];

export const PLAY_LABELS = {
  P2M: '2P成功', P2X: '2P失敗', P3M: '3P成功', P3X: '3P失敗', FTM: 'FT成功', FTX: 'FT失敗',
  ORB: 'Oリバウンド', DRB: 'Dリバウンド', AST: 'アシスト', STL: 'スティール', TOV: 'ターンオーバー', PF: 'ファウル',
  SUB: '交代', LINEUP: 'メンバー', TIMEOUT: 'タイムアウト', QEND: 'Q終了',
  PT: 'ペイントタッチ', // ボールがペイントエリアに入った回数（チームで数える。選手を選んでいればその選手にも付く）
};

// シュートの場所（エリア）。左右は、ゴールに向かって攻める選手から見た向き
// ①〜⑤は3Pラインの外、⑥〜⑪は内側（チームで決めた11の区分け）
export const SHOT_ZONES = [
  ['z1', '① トップ'], ['z2', '② 左45度'], ['z3', '③ 左コーナー'], ['z4', '④ 右コーナー'], ['z5', '⑤ 右45度'],
  ['z6', '⑥ 右ミドル'], ['z7', '⑦ 左ミドル'], ['z8', '⑧ ゴール下右'], ['z9', '⑨ ゴール下左'],
  ['z10', '⑩ 右ベースライン'], ['z11', '⑪ 左ベースライン'],
];
export const ZONE_LABELS = Object.fromEntries(SHOT_ZONES);
export const SHOT_TYPES = ['P2M', 'P2X', 'P3M', 'P3X'];

// 自チームのシュート（2P・3P）を記録した順に返す。あとから位置を入れる画面で使う
export function ownShots(game) {
  return game.events.filter(e => e.team === 'own' && SHOT_TYPES.includes(e.type));
}

// 位置（コート上の点かエリア）が入っているか
export function hasSpot(e) {
  return e.x != null || !!e.zone;
}

// 位置を入れるシュート。teams：own（自チームだけ）／both（相手も）
export function placeShots(game, teams = 'own') {
  return game.events.filter(e => (teams === 'both' || e.team === 'own') && SHOT_TYPES.includes(e.type));
}

// from 番目以降で、位置が入っていない最初のシュートの番号（なければ -1）
export function nextUnplacedShot(game, from = 0, teams = 'own') {
  const shots = placeShots(game, teams);
  for (let i = Math.max(0, from); i < shots.length; i++) if (!hasSpot(shots[i])) return i;
  return -1;
}

// コートの寸法（メートル）。図（ui/court.js）と同じ値を使う
export const COURT_M = { W: 15, D: 14, HOOP_Y: 1.575, LANE_HALF: 2.45, LANE_D: 5.8, ARC: 6.75, CORNER: 6.6 };
COURT_M.CORNER_Y = COURT_M.HOOP_Y + Math.sqrt(COURT_M.ARC ** 2 - COURT_M.CORNER ** 2); // コーナーの直線が弧に変わる高さ

// 3Pラインの外か（x：左端0〜右端1、y：エンドライン0〜センターライン1）
export function isThreeSpot(x, y) {
  const { W, D, HOOP_Y, ARC, CORNER } = COURT_M;
  const X = x * W - W / 2, Y = y * D;
  return Math.abs(X) > CORNER || Math.hypot(X, Y - HOOP_Y) > ARC;
}

// その種類のシュートとして押してよい場所か（2P は3Pラインの内側だけ、3P は外側だけ）
export function spotFits(type, x, y) {
  if (!SHOT_TYPES.includes(type)) return true;
  return isThreeSpot(x, y) === (type === 'P3M' || type === 'P3X');
}
export function spotHint(type) {
  return type === 'P3M' || type === 'P3X' ? '3Pは3Pラインの外側を押してください' : '2Pは3Pラインの内側を押してください';
}

// コート図の位置（x：左端0〜右端1、y：エンドライン0〜センターライン1）からエリアを決める
export function zoneOf(x, y) {
  const { W, D, HOOP_Y, LANE_HALF, LANE_D, ARC, CORNER, CORNER_Y } = COURT_M;
  const X = x * W - W / 2, Y = y * D;
  const left = X < 0;
  if (isThreeSpot(x, y)) {   // 3Pラインの外
    if (Y <= CORNER_Y) return left ? 'z3' : 'z4';
    if (Math.abs(X) <= LANE_HALF) return 'z1';
    return left ? 'z2' : 'z5';
  }
  if (Y <= LANE_D) {                                               // フリースローラインより上
    if (Math.abs(X) <= LANE_HALF) return left ? 'z9' : 'z8';
    return left ? 'z11' : 'z10';
  }
  return left ? 'z7' : 'z6';
}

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

// afterId の記録のすぐ後ろに差し込む（試合後に、入れ損ねた記録を正しい場面に足す）。Q はその記録と同じにする
export function insertEventAfter(game, afterId, partialEvent) {
  const i = game.events.findIndex(e => e.id === afterId);
  if (i < 0) return addEvent(game, partialEvent);
  const event = { q: game.events[i].q, ...partialEvent, id: newId() };
  return touch(game, [...game.events.slice(0, i + 1), event, ...game.events.slice(i + 1)]);
}

// いまの時刻（hh:mm）。スコアシートの開始時間・終了時間に使う
export function clockNow(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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
// 背番号を整える。0〜99 は数、00 だけは 0 と区別するため文字の '00'。3桁や数字以外は null
export function normNumber(v) {
  const s = String(v ?? '').trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (s === '00') return '00';
  if (!/^\d{1,2}$/.test(s)) return null;
  return Number(s);
}

// 背番号の並べ方（00 は 0 の前）
const numKey = n => (n === '00' ? -0.5 : Number(n));
export const byNumber = (a, b) => numKey(a.number) - numKey(b.number);

export function parseNumbers(text) {
  const norm = String(text || '')
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[～〜ー－−]/g, '-');
  const set = new Set();
  for (const part of norm.split(/[\s,、，]+/)) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
      for (let n = a; n <= Math.min(b, 99); n++) set.add(n);
    } else if (normNumber(part) != null) set.add(normNumber(part));
  }
  // 00 は 0 の前に並べる
  return [...set].sort((a, b) => a - b || (a === '00' ? -1 : b === '00' ? 1 : 0));
}

// ---- 試合が始まってからの登録の直し（スコアシートから使う） ----

// ユニホームの濃淡を入れ替える（自チームが淡＝上側のチームA ⇔ 濃＝下側のチームB）
export function swapUniform(game, darkColor) {
  const info = game.info || {};
  const next = { ...info, uniform: info.uniform === 'dark' ? 'light' : 'dark' };
  if (darkColor != null) next.darkColor = darkColor;
  return { ...game, info: next, updatedAt: new Date().toISOString() };
}

// その選手が記録に出てくるか（出ていれば登録から外せない）
export function playerUsed(game, id) {
  return game.events.some(e => e.playerId === id || e.inId === id || e.outId === id || (e.players || []).includes(id));
}

const withPlayers = (game, team, list) => ({
  ...game, players: { ...game.players, [team]: list }, sent: false, updatedAt: new Date().toISOString(),
});

// 選手の背番号・名前を直す。番号がほかの選手と重なるときは { error: 'dup', other } を返す
export function updatePlayer(game, team, id, { number, name }) {
  const n = normNumber(number);
  if (n === null) return { error: 'number' };
  const other = game.players[team].find(p => p.id !== id && p.number === n);
  if (other) return { error: 'dup', other };
  const list = game.players[team].map(p => (p.id !== id ? p
    : team === 'own' ? { ...p, number: n, name: String(name ?? p.name ?? '').trim() } : { ...p, number: n }));
  return { game: withPlayers(game, team, list) };
}

// 2人の背番号を入れ替える（記録はそのまま、番号だけが入れ替わる）
export function swapNumbers(game, team, idA, idB) {
  const a = game.players[team].find(p => p.id === idA), b = game.players[team].find(p => p.id === idB);
  if (!a || !b) return game;
  const list = game.players[team].map(p => (p.id === idA ? { ...p, number: b.number } : p.id === idB ? { ...p, number: a.number } : p));
  return withPlayers(game, team, list);
}

// 出場選手を足す（選び忘れ）。名簿の選手を足すときは id を渡す。相手チームは名前を持たない
export function addPlayer(game, team, { number, name, id: givenId }) {
  const n = normNumber(number);
  if (n === null) return { error: 'number' };
  const other = game.players[team].find(p => p.number === n);
  if (other) return { error: 'dup', other };
  const ids = new Set([...game.players.own, ...game.players.opp].map(p => p.id));
  if (givenId && ids.has(givenId)) return { error: 'already' };
  let id = givenId || (team === 'opp' ? 'opp-' + n : 'g-' + newId());
  for (let k = 2; !givenId && ids.has(id); k++) id = (team === 'opp' ? 'opp-' + n : 'g-' + newId()) + '-' + k;
  const p = team === 'own' ? { id, name: String(name || '').trim(), number: n } : { id, number: n };
  return { game: withPlayers(game, team, [...game.players[team], p]), player: p };
}

// 選手を登録から外す（記録に出てこない選手だけ）
export function removePlayer(game, team, id) {
  if (playerUsed(game, id)) return { error: 'used' };
  return { game: withPlayers(game, team, game.players[team].filter(p => p.id !== id)) };
}

// 出場選手をほかの選手に替える（選び間違い）。その選手の記録は、すべて新しい選手に付け替える
export function replacePlayer(game, team, oldId, newPlayer) {
  const n = normNumber(newPlayer.number);
  if (n === null) return { error: 'number' };
  if ([...game.players.own, ...game.players.opp].some(p => p.id === newPlayer.id)) return { error: 'already' };
  const other = game.players[team].find(p => p.id !== oldId && p.number === n);
  if (other) return { error: 'dup', other };
  const np = team === 'own' ? { id: newPlayer.id, name: newPlayer.name || '', number: n } : { id: newPlayer.id, number: n };
  const swap = id => (id === oldId ? np.id : id);
  const events = game.events.map(e => {
    const x = { ...e };
    if ('playerId' in x) x.playerId = swap(x.playerId);
    if ('inId' in x) x.inId = swap(x.inId);
    if ('outId' in x) x.outId = swap(x.outId);
    if (x.players) x.players = x.players.map(swap);
    return x;
  });
  const g = withPlayers(game, team, game.players[team].map(p => (p.id === oldId ? np : p)));
  return { game: { ...g, events } };
}

// ペイントタッチの数（チーム・Qごと）
export function paintTouches(game) {
  const out = { own: {}, opp: {} };
  for (const e of game.events) if (e.type === 'PT') out[e.team][e.q] = (out[e.team][e.q] || 0) + 1;
  return out;
}

// ---- コートに出た選手（メンバー決定・交代）を直す ----

// i 番目より後ろ（そのチームの次のメンバー決定まで）の交代で、a と b を入れ替える。
// 直した時点でコートにいる選手が a⇔b で入れ替わるので、後ろの交代も合わせないと食い違うため
function swapLaterSubs(events, i, team, a, b) {
  const sw = id => (id === a ? b : id === b ? a : id);
  const out = [...events];
  for (let k = i + 1; k < out.length; k++) {
    const e = out[k];
    if (e.team !== team) continue;
    if (e.type === 'LINEUP') break;
    if (e.type === 'SUB') out[k] = { ...e, inId: sw(e.inId), outId: sw(e.outId) };
  }
  return out;
}

// メンバー決定（クォーター最初の5人）を直す
export function changeLineup(game, lineupId, players) {
  const i = game.events.findIndex(e => e.id === lineupId);
  const e = game.events[i];
  if (!e || e.type !== 'LINEUP') return { error: 'notfound' };
  if (players.length !== e.players.length || new Set(players).size !== players.length) return { error: 'count' };
  const removed = e.players.filter(id => !players.includes(id));
  const added = players.filter(id => !e.players.includes(id));
  let events = game.events.map(x => (x.id === lineupId ? { ...x, players: [...players] } : x));
  removed.forEach((a, k) => { events = swapLaterSubs(events, i, e.team, a, added[k]); });
  return { game: touch(game, events) };
}

// 交代（入った選手・出た選手）を直す
export function changeSub(game, subId, { inId, outId }) {
  const i = game.events.findIndex(e => e.id === subId);
  const e = game.events[i];
  if (!e || e.type !== 'SUB') return { error: 'notfound' };
  const court = onCourt(game, e.team, i);
  if (inId === outId) return { error: 'same' };
  if (!court.includes(outId)) return { error: 'outNotOnCourt' };
  if (court.includes(inId)) return { error: 'inOnCourt' };
  let events = game.events.map(x => (x.id === subId ? { ...x, inId, outId } : x));
  if (inId !== e.inId) events = swapLaterSubs(events, i, e.team, e.inId, inId);
  if (outId !== e.outId) events = swapLaterSubs(events, i, e.team, e.outId, outId);
  return { game: touch(game, events) };
}

// コートにいない時間に記録が付いている選手（直したあとの確認用）
export function offCourtPlays(game, team) {
  const bad = [];
  game.events.forEach((e, i) => {
    if (e.team !== team || !PLAY_TYPES.includes(e.type) || !e.playerId) return;
    if (!game.events.slice(0, i).some(x => x.team === team && x.type === 'LINEUP')) return;
    if (!onCourt(game, team, i).includes(e.playerId)) bad.push(e);
  });
  return bad;
}

// そのQの出場（メンバー決定と交代）だけ、選手 a と b を入れ替える（例：第1Q の #6 は、実は #9 だった）
export function swapCourtInQuarter(game, team, q, a, b) {
  const sw = id => (id === a ? b : id === b ? a : id);
  const events = game.events.map(e => {
    if (e.team !== team || e.q !== q) return e;
    if (e.type === 'LINEUP') return { ...e, players: e.players.map(sw) };
    if (e.type === 'SUB') return { ...e, inId: sw(e.inId), outId: sw(e.outId) };
    return e;
  });
  return touch(game, events);
}

// 記録に一度も出てこない（出場していない）選手を、まとめて登録から外す（例：相手を 0-99 で100人入れてしまった）
export function removeUnusedPlayers(game, team) {
  const keep = game.players[team].filter(p => playerUsed(game, p.id));
  const removed = game.players[team].length - keep.length;
  if (!removed) return { game, removed: 0 };
  return { game: { ...game, players: { ...game.players, [team]: keep }, sent: false, updatedAt: new Date().toISOString() }, removed };
}
