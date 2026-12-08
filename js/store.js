// 端末（localStorage）への保存と読み込み。
const K = {
  roster: 'mb.roster',
  rosterDirty: 'mb.rosterDirty',
  settings: 'mb.settings',
  gameIds: 'mb.gameIds',
  current: 'mb.current',
  game: id => 'mb.game.' + id,
};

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

  return {
    getRoster() {
      const v = read(K.roster, []);
      return Array.isArray(v) ? v : [];
    },
    // fromSheet: シートから読み込んだ一覧は「この端末で変えた」扱いにしない
    saveRoster(list, { fromSheet = false } = {}) {
      write(K.roster, list);
      write(K.rosterDirty, !fromSheet);
    },
    isRosterDirty() { return read(K.rosterDirty, false) === true; },
    clearRosterDirty() { write(K.rosterDirty, false); },

    getSettings() {
      return { endpoint: '', secret: '', teamName: '', ...read(K.settings, {}) };
    },
    saveSettings(s) { write(K.settings, s); },

    getGame(id) { return id ? read(K.game(id), null) : null; },
    // 書き込めなかった（容量不足・プライベートブラウズなど）ときは false を返す
    saveGame(game) {
      try {
        write(K.game(game.id), game);
        const list = ids();
        if (!list.includes(game.id)) write(K.gameIds, [...list, game.id]);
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
    listGames() {
      return ids()
        .map(id => read(K.game(id), null))
        .filter(Boolean)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    },

    getCurrentGameId() { return read(K.current, null); },
    setCurrentGameId(id) { write(K.current, id); },

    unsentGames() {
      return this.listGames().filter(g => g.status === 'final' && !g.sent);
    },
  };
}
