// Google スプレッドシート（Apps Script）への送信と、選手一覧の取得
import { boxScore, quarterScores, score } from './stats.js';
import { playerById, ZONE_LABELS, normNumber } from './model.js';
import { portableGame, checkGame, deviceId } from './handoff.js';

export function buildPayload(game, settings, roster = []) {
  const s = score(game);
  const players = ['own', 'opp'].flatMap(team => boxScore(game, team).map(r => ({
    team,
    ...r,
    name: team === 'own' ? r.name : '',
    quarters: r.quarters.join(','),
  })));
  const events = game.events.map((e, i) => {
    const p = e.playerId ? playerById(game, e.playerId) : null;
    const pin = e.inId ? playerById(game, e.inId) : null;
    const pout = e.outId ? playerById(game, e.outId) : null;
    return {
      seq: i + 1, q: e.q, team: e.team, type: e.type,
      number: p ? p.number : null,
      playerId: e.playerId || '',
      inNumber: pin ? pin.number : null,
      outNumber: pout ? pout.number : null,
      zone: ZONE_LABELS[e.zone] || '',
      x: e.x ?? null,
      y: e.y ?? null,
    };
  });
  return {
    secret: settings.secret,
    action: 'saveGame',
    teamName: settings.teamName || '',
    season: settings.season || '',
    game: {
      id: game.id, date: game.date, tournament: game.tournament || '', venue: game.venue || '', opponent: game.opponent || '',
      ownScore: s.own, oppScore: s.opp, quarters: quarterScores(game),
    },
    players,
    events,
    // 引き継ぎ用：試合を丸ごと（別の端末で続きから記録・分析できるように）
    gameData: {
      json: JSON.stringify(portableGame(game)),
      rev: game.rev || 0,
      device: game.device || deviceId(),
      updatedAt: game.updatedAt || '',
      status: game.status || '',
      events: game.events.length,
    },
    roster: roster.map(p => ({ id: p.id, name: p.name, number: p.number, ...(p.bib != null ? { bib: p.bib } : {}) })),
  };
}

async function post(settings, body, fetchFn) {
  if (!settings.endpoint) throw new Error('設定で送信先 URL を入れてください');
  let res;
  try {
    res = await fetchFn(settings.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
    });
  } catch {
    throw new Error('ネットにつながっていないか、送信先に届きませんでした');
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error('送信先の応答を読めませんでした（URL を確認してください）');
  }
  if (!data || !data.ok) throw new Error((data && data.message) || '送信先でエラーになりました');
  return data;
}

export async function sendGame(game, settings, store, fetchFn = globalThis.fetch) {
  try {
    // 選手一覧は、この端末で変えたときだけ送る（シート側の変更を古い一覧で上書きしないため）
    const rosterChanged = store.isRosterDirty();
    const data = await post(settings, buildPayload(game, settings, rosterChanged ? store.getRoster() : []), fetchFn);
    if (rosterChanged) store.clearRosterDirty();
    const latest = store.getGame(game.id) || game;
    store.saveGame({ ...latest, sent: true });
    return { ok: true, message: data.message || '送信しました' };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

export async function fetchRoster(settings, fetchFn = globalThis.fetch) {
  const data = await post(settings, { secret: settings.secret, action: 'getRoster', season: settings.season || '' }, fetchFn);
  return (data.roster || []).map(p => {
    const r = { id: String(p.id), name: String(p.name), number: normNumber(p.number) ?? Number(p.number) };
    if (p.bib !== '' && p.bib != null) r.bib = normNumber(p.bib) ?? Number(p.bib);
    return r;
  });
}

// シートに残っている試合の一覧（引き継ぎ用）
export async function listSheetGames(settings, fetchFn = globalThis.fetch) {
  const data = await post(settings, { secret: settings.secret, action: 'listGames', season: settings.season || '' }, fetchFn);
  return data.games || [];
}

// シートから試合を丸ごと読む
export async function fetchSheetGame(settings, id, fetchFn = globalThis.fetch) {
  const data = await post(settings, { secret: settings.secret, action: 'getGame', season: settings.season || '', id }, fetchFn);
  let game;
  try { game = JSON.parse(data.json); } catch { throw new Error('シートの試合データを読めませんでした'); }
  return checkGame(game);
}

// PDF を Google ドライブの保存先フォルダに入れる（シーズンごとのフォルダに分ける）
export async function savePdfToDrive(settings, { name, data }, fetchFn = globalThis.fetch) {
  if (!settings.driveFolder) throw new Error('設定で、保存先の Google ドライブのフォルダを入れてください');
  return post(settings, { secret: settings.secret, action: 'savePdf', season: settings.season || '', folder: settings.driveFolder, name, data }, fetchFn);
}
