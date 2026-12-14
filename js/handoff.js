// 試合の引き継ぎ（iPad の充電切れ・持ち主が帰るときなどに、別の端末で続きから記録する）
// ・ファイル：試合を丸ごと1つのファイルにして、AirDrop などで渡す（ネットがなくてもよい）
// ・シート：送信のたびに試合を丸ごとシートにも残し、別の端末で読み込む
// どちらも、試合の中身（記録・コートの5人・ファウルの種類・試合の情報・選手）をそのまま渡すので、続きから記録できる。

export const FILE_KIND = 'minibas-game';
export const FILE_FORMAT = 1;

// 端末ごとに1つの番号（どの端末の記録が新しいかを比べるのに使う）
let memDevice = null;
export function deviceId(storage = globalThis.localStorage) {
  const KEY = 'mb.device';
  let id = memDevice;
  try { id = storage.getItem(KEY) || id; } catch { /* 読めないときは手元の値 */ }
  if (!id) {
    id = 'd-' + (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    try { storage.setItem(KEY, id); } catch { /* 保存できなくても続ける */ }
  }
  memDevice = id;
  return id;
}

// 変更のたびに数を1つ増やし、最後に変えた端末を書く（setGame から呼ぶ）
export function stamp(game, device) {
  return { ...game, rev: (game.rev || 0) + 1, device };
}

// 端末の中だけの項目（チーム・シーズンの番号、送信済み）は渡さない
export function portableGame(game) {
  const { teamId, seasonId, sent, ...rest } = game;
  return rest;
}

export function gameToFile(game, { teamName = '', season = '' } = {}) {
  return JSON.stringify({ kind: FILE_KIND, format: FILE_FORMAT, exportedAt: new Date().toISOString(), teamName, season, game: portableGame(game) });
}

export function fileName(game) {
  const safe = s => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  return `試合_${safe(game.date)}_${safe(game.opponent || '相手')}.minibas.json`;
}

// 試合として使えるかを確かめる。だめなときは理由を投げる
export function checkGame(game) {
  if (!game || typeof game !== 'object') throw new Error('試合のデータではありません');
  if (!game.id || !game.players || !Array.isArray(game.players.own) || !Array.isArray(game.players.opp) || !Array.isArray(game.events)) {
    throw new Error('試合のデータが足りません（壊れているか、別のファイルです）');
  }
  return game;
}

export function parseGameFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('ファイルを読めませんでした（このアプリで書き出したファイルを選んでください）'); }
  if (!data || data.kind !== FILE_KIND) throw new Error('このアプリで書き出した試合のファイルではありません');
  if (data.format > FILE_FORMAT) throw new Error('新しい版のアプリで書き出したファイルです。アプリを新しくしてから読み込んでください');
  return { game: checkGame(data.game), teamName: data.teamName || '', season: data.season || '' };
}

// 端末に同じ試合があるとき、どちらが新しいか。'new'（端末にない）／'newer'（読み込む方が新しい）／'same'／'older'（端末の方が新しい）
export function compareWithLocal(local, incoming) {
  if (!local) return 'new';
  const a = local.rev || 0, b = incoming.rev || 0;
  if (b > a) return 'newer';
  if (b < a) return 'older';
  return (local.events?.length || 0) === (incoming.events?.length || 0) ? 'same' : (incoming.events.length > local.events.length ? 'newer' : 'older');
}

// 端末に取り込む（いま選んでいるチーム・シーズンの試合にする）。fromSheet なら送信済みのまま
export function importGame(store, game, { fromSheet = false } = {}) {
  const t = store.getTeam();
  const g = { ...portableGame(checkGame(game)), teamId: t.id, seasonId: store.getSeason().id, sent: fromSheet };
  if (!store.saveGame(g)) throw new Error('この端末に保存できませんでした（容量不足の可能性があります）');
  if (g.status === 'live') store.setCurrentGameId(g.id);
  return g;
}
