// 端末（localStorage）への保存と読み込み。
// 1台で複数のチームを持てる。チームごとに送信先・合言葉・スコアシートの版を持ち、
// その下にシーズン（例：2026年度、2026秋季）があり、選手一覧と試合はシーズンごとに分かれる。
const K = {
  teams: 'mb.teams',
  team: 'mb.team',
  roster: seasonId => 'mb.roster.' + seasonId,
  rosterDirty: seasonId => 'mb.rosterDirty.' + seasonId,
  gameIds: 'mb.gameIds',
  current: 'mb.current',
  game: id => 'mb.game.' + id,
  // 1チームだったころの保存先（移行のときだけ読む）
  oldRoster: 'mb.roster',
  oldRosterDirty: 'mb.rosterDirty',
  oldSettings: 'mb.settings',
};

function newId(prefix) {
  return prefix + (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
}

// 4月始まりの年度（ミニバスの登録は年度ごと）
export function defaultSeasonName(now = new Date()) {
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}年度`;
}

export function createStore(storage = globalThis.localStorage) {
  const read = (key, fallback) => {
    try {
      const v = storage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => storage.setItem(key, JSON.stringify(value));
  const ids = () => {
    const v = read(K.gameIds, []);
    return Array.isArray(v) ? v : [];
  };
  // 端末に書き込めないとき（容量不足・プライベートブラウズ）も動くよう、チーム一覧は手元にも持つ
  let memTeams = null, memTeamId = null;
  const tryWrite = (key, value) => { try { write(key, value); } catch { /* 書けなくても手元の値で続ける */ } };
  const teams = () => {
    const v = read(K.teams, null);
    return Array.isArray(v) ? v : memTeams;
  };
  const saveTeams = list => { memTeams = list; tryWrite(K.teams, list); };
  const setTeamId = id => { memTeamId = id; tryWrite(K.team, id); };
  const teamId = () => read(K.team, null) ?? memTeamId;
  const allGames = () => ids().map(id => read(K.game(id), null)).filter(Boolean);
  const newSeason = name => ({ id: newId('s-'), name });
  const newTeam = (name, seasonName, extra = {}) => {
    const season = newSeason(seasonName);
    return { id: newId('t-'), name, endpoint: '', secret: '', sheetFormat: 'mini', seasons: [season], seasonId: season.id, ...extra };
  };

  // 初めて開いたとき：1チームだったころのデータを最初のチーム・シーズンに移す
  if (!teams()) {
    const old = read(K.oldSettings, {}) || {};
    const t = newTeam(old.teamName || '', defaultSeasonName(), {
      endpoint: old.endpoint || '', secret: old.secret || '', sheetFormat: old.sheetFormat === 'general' ? 'general' : 'mini',
    });
    const oldRoster = read(K.oldRoster, []);
    if (Array.isArray(oldRoster) && oldRoster.length) tryWrite(K.roster(t.seasonId), oldRoster);
    if (read(K.oldRosterDirty, false) === true) tryWrite(K.rosterDirty(t.seasonId), true);
    for (const g of allGames()) if (!g.teamId) tryWrite(K.game(g.id), { ...g, teamId: t.id, seasonId: t.seasonId });
    saveTeams([t]);
    setTeamId(t.id);
  }

  const team = () => {
    const list = teams();
    return list.find(t => t.id === teamId()) || list[0];
  };
  const season = (t = team()) => t.seasons.find(s => s.id === t.seasonId) || t.seasons[0];
  const updateTeam = (id, patch) => saveTeams(teams().map(t => (t.id === id ? { ...t, ...patch } : t)));
  const checkName = (name, existing) => {
    const n = String(name || '').trim();
    if (!n) throw new Error('名前を入れてください');
    if (existing.some(x => x.name === n)) throw new Error('同じ名前がすでにあります');
    return n;
  };
  const inCurrent = g => {
    const t = team();
    return g.teamId === t.id && g.seasonId === season(t).id;
  };
  const byNewest = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || '');

  return {
    // ---- チームとシーズン ----
    getTeams() { return teams(); },
    getTeam() { return team(); },
    getSeason() { return season(); },
    setCurrentTeam(id) { if (teams().some(t => t.id === id)) setTeamId(id); },
    addTeam(name, seasonName = defaultSeasonName()) {
      const t = newTeam(checkName(name, teams()), checkName(seasonName, []));
      saveTeams([...teams(), t]);
      setTeamId(t.id);
      return t;
    },
    setCurrentSeason(id) {
      const t = team();
      if (t.seasons.some(s => s.id === id)) updateTeam(t.id, { seasonId: id });
    },
    // 新しいシーズンは、いまのシーズンの選手一覧を引き継いで始める（卒業した子を外す・番号を変えるのは選手画面で）
    addSeason(name) {
      const t = team();
      const prev = season(t);
      const s = newSeason(checkName(name, t.seasons));
      updateTeam(t.id, { seasons: [...t.seasons, s], seasonId: s.id });
      write(K.roster(s.id), read(K.roster(prev.id), []));
      write(K.rosterDirty(s.id), true);
      return s;
    },
    renameSeason(id, name) {
      const t = team();
      const n = checkName(name, t.seasons.filter(s => s.id !== id));
      updateTeam(t.id, { seasons: t.seasons.map(s => (s.id === id ? { ...s, name: n } : s)) });
    },
    // 開いた試合のチーム・シーズンに切り替える（続きから開いたときなど）
    focusGame(game) {
      if (!game?.teamId) return;
      const t = teams().find(x => x.id === game.teamId);
      if (!t) return;
      setTeamId(t.id);
      if (t.seasons.some(s => s.id === game.seasonId)) updateTeam(t.id, { seasonId: game.seasonId });
    },

    // ---- いまのチームの設定（チーム名・送信先・合言葉・スコアシートの版・シーズン名） ----
    getSettings() {
      const t = team();
      return { teamName: t.name || '', endpoint: t.endpoint || '', secret: t.secret || '', sheetFormat: t.sheetFormat || 'mini', shotInput: t.shotInput || 'simple', season: season(t).name };
    },
    saveSettings(s) {
      const patch = {};
      if ('teamName' in s) patch.name = s.teamName;
      for (const k of ['endpoint', 'secret', 'sheetFormat', 'shotInput']) if (k in s) patch[k] = s[k];
      updateTeam(team().id, patch);
    },

    // ---- いまのシーズンの選手一覧 ----
    getRoster() {
      const v = read(K.roster(season().id), []);
      return Array.isArray(v) ? v : [];
    },
    // fromSheet: シートから読み込んだ一覧は「この端末で変えた」扱いにしない
    saveRoster(list, { fromSheet = false } = {}) {
      const id = season().id;
      write(K.roster(id), list);
      write(K.rosterDirty(id), !fromSheet);
    },
    isRosterDirty() { return read(K.rosterDirty(season().id), false) === true; },
    clearRosterDirty() { write(K.rosterDirty(season().id), false); },

    // ---- 試合 ----
    getGame(id) { return id ? read(K.game(id), null) : null; },
    // チーム・シーズンが付いていない試合は、いまのチーム・シーズンのものとして保存する。
    // 書き込めなかった（容量不足・プライベートブラウズなど）ときは false を返す
    saveGame(game) {
      try {
        const t = team();
        const g = game.teamId ? game : { ...game, teamId: t.id, seasonId: season(t).id };
        write(K.game(g.id), g);
        const list = ids();
        if (!list.includes(g.id)) write(K.gameIds, [...list, g.id]);
        return true;
      } catch {
        return false;
      }
    },
    deleteGame(id) {
      storage.removeItem(K.game(id));
      write(K.gameIds, ids().filter(x => x !== id));
      if (read(K.current, null) === id) write(K.current, null);
    },
    // いまのチーム・シーズンの試合
    listGames() { return allGames().filter(inCurrent).sort(byNewest); },

    getCurrentGameId() { return read(K.current, null); },
    setCurrentGameId(id) { write(K.current, id); },

    unsentGames() { return this.listGames().filter(g => g.status === 'final' && !g.sent); },
    // すべてのチーム・シーズンの未送信
    unsentAll() { return allGames().filter(g => g.status === 'final' && !g.sent); },
  };
}
