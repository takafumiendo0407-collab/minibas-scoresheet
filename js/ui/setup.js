// ホーム、選手、設定、新しい試合
import { h, toast, ask } from './dom.js';
import { state, showScreen, setGame, openGame } from './app.js';
import { createGame, parseNumbers, needsLineup } from '../model.js';
import { score } from '../stats.js';

const MAX_PLAYERS = 15;
// ミニバスは基本15人登録で、背番号は4〜18
const DEFAULT_NUMBERS = Array.from({ length: 15 }, (_, i) => i + 4);

function newPlayerId() {
  return globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'p-' + Date.now() + Math.random().toString(36).slice(2, 6);
}

export function goToGame(game) {
  showScreen(needsLineup(game) ? 'lineup' : 'game');
}

export function renderHome(root) {
  const { store } = state;
  const current = store.getGame(store.getCurrentGameId());
  const games = store.listGames();
  const unsent = store.unsentGames();
  const teamName = store.getSettings().teamName || '自チーム';

  root.append(
    h('header', { class: 'topbar' }, h('h1', {}, 'ミニバス スコアシート'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => showScreen('roster') }, '選手'),
      h('button', { class: 'btn', onclick: () => showScreen('settings') }, '設定')),
    unsent.length ? h('div', { class: 'notice warn' }, `未送信の試合が ${unsent.length} 件あります。ネットにつながったら送信してください。`) : null,
    h('div', { class: 'home-actions' },
      current && current.status === 'live'
        ? h('button', { class: 'btn big primary', onclick: () => { openGame(current.id); goToGame(current); } },
            `続きから（${current.date} vs ${current.opponent || '相手'}）`)
        : null,
      h('button', { class: 'btn big', onclick: () => showScreen('newGame') }, '新しい試合')),
    h('h2', {}, '試合一覧'),
    games.length === 0 ? h('p', { class: 'muted' }, 'まだ試合がありません。') :
      h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, h('th', {}, '日付'), h('th', {}, '相手'), h('th', {}, 'スコア'), h('th', {}, '状態'), h('th', {}))),
        h('tbody', {}, games.map(g => {
          const s = score(g);
          const status = g.status === 'live' ? '試合中' : g.sent ? '送信済み' : '未送信';
          return h('tr', {},
            h('td', {}, g.date), h('td', {}, g.opponent || '相手'),
            h('td', {}, `${teamName} ${s.own} - ${s.opp}`),
            h('td', { class: g.status === 'final' && !g.sent ? 'warn-text' : '' }, status),
            h('td', {}, h('button', { class: 'btn small', onclick: () => {
              openGame(g.id);
              if (g.status === 'live') goToGame(g); else showScreen('review');
            } }, '開く'),
            h('button', { class: 'btn small danger', onclick: async () => {
              if (await ask(`${g.date} vs ${g.opponent || '相手'} の記録を削除します。元に戻せません。よろしいですか？`, { ok: '削除', danger: true })) {
                store.deleteGame(g.id);
                showScreen('home');
              }
            } }, '削除')));
        }))));
}

export function renderRoster(root) {
  const { store } = state;
  let rows = store.getRoster().map(p => ({ ...p }));
  // まだ誰も登録していなければ、背番号4〜18の15人分の欄を用意する
  if (rows.length === 0) rows = DEFAULT_NUMBERS.map(n => ({ id: newPlayerId(), name: '', number: n }));
  const body = h('tbody');

  const draw = () => {
    body.replaceChildren(...rows.map((p, i) => h('tr', {},
      h('td', {}, h('input', { type: 'number', inputmode: 'numeric', class: 'num-input', value: p.number ?? '', oninput: e => { p.number = e.target.value === '' ? '' : Number(e.target.value); } })),
      h('td', {}, h('input', { type: 'text', value: p.name || '', oninput: e => { p.name = e.target.value; } })),
      h('td', {}, h('button', { class: 'btn small danger', onclick: () => { rows.splice(i, 1); draw(); } }, '削除')))));
  };
  draw();

  const save = () => {
    const nums = rows.map(r => r.number).filter(n => n !== '');
    if (rows.some(r => r.number === '')) return toast('背番号が空の行があります。番号を入れるか、行を削除してください', 'error');
    if (new Set(nums).size !== nums.length) return toast('背番号が重なっています', 'error');
    store.saveRoster(rows.map(r => ({ id: r.id, name: String(r.name || '').trim(), number: Number(r.number) })));
    toast('保存しました');
    showScreen('home');
  };

  root.append(
    h('header', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'), h('h1', {}, '自チームの選手'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', id: 'load-roster', onclick: async () => {
        const { fetchRoster } = await import('../sync.js');
        try {
          const list = await fetchRoster(store.getSettings());
          if (!(await ask(`シートの選手 ${list.length} 人で、この画面の一覧を置き換えます。よろしいですか？`, { ok: '置き換える' }))) return;
          rows = list.map(p => ({ ...p }));
          draw();
          store.saveRoster(list, { fromSheet: true });
          toast('シートの選手一覧を読み込みました');
        } catch (e) {
          toast('読み込めませんでした：' + e.message, 'error');
        }
      } }, 'シートから選手を読み込む')),
    h('p', { class: 'muted' }, '名前は空でも保存できます（番号だけで表示します）。使わない行は削除してください。背番号が変わったときは、ここで番号を書き換えてください。過去の試合の記録は変わりません。'),
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, '背番号'), h('th', {}, '名前'), h('th', {}))), body),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', onclick: () => {
        if (rows.length >= MAX_PLAYERS) return toast(`登録できるのは ${MAX_PLAYERS} 人までです`, 'error');
        rows.push({ id: newPlayerId(), name: '', number: '' }); draw();
      } }, '＋ 選手を追加'),
      h('button', { class: 'btn primary', onclick: save }, '保存')));
}

export function renderSettings(root) {
  const { store } = state;
  const s = store.getSettings();
  const field = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { value: s[key] || '', oninput: e => { s[key] = e.target.value.trim(); }, ...attrs }));
  root.append(
    h('header', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'), h('h1', {}, '設定')),
    h('div', { class: 'form' },
      field('チーム名', 'teamName', { type: 'text' }),
      field('送信先 URL（Google Apps Script のウェブアプリ URL）', 'endpoint', { type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec' }),
      field('合言葉', 'secret', { type: 'text', autocomplete: 'off' }),
      h('button', { class: 'btn primary', onclick: () => { store.saveSettings(s); toast('保存しました'); showScreen('home'); } }, '保存')));
}

export function renderNewGame(root) {
  const { store } = state;
  const roster = [...store.getRoster()].sort((a, b) => a.number - b.number);
  const today = new Date();
  const pad = n => String(n).padStart(2, '0');
  const f = {
    date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
    tournament: '', venue: '', opponent: '', oppText: '4-18',
    selected: new Set(roster.map(p => p.id)),
  };
  // スコアシート用の任意の欄。自チームのコーチは前の試合の値を引き継ぐ
  const last = store.listGames()[0]?.info || {};
  const info = { gameNo: '', startTime: '', crewChief: '', umpire1: '', umpire2: '',
    ownCoach: last.ownCoach || '', ownAssistant: last.ownAssistant || '', oppCoach: '', oppAssistant: '',
    uniform: 'light', darkColor: '青' };
  const infoField = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { type: 'text', value: info[key], oninput: e => { info[key] = e.target.value.trim(); }, ...attrs }));
  const preview = h('span', { class: 'muted' });
  const updatePreview = () => {
    const nums = parseNumbers(f.oppText);
    preview.textContent = nums.length ? `${nums.length} 人：${nums.join(', ')}` : '背番号を入れてください';
  };
  updatePreview();

  const text = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { type: 'text', value: f[key], oninput: e => { f[key] = e.target.value; if (key === 'oppText') updatePreview(); }, ...attrs }));

  const start = () => {
    const own = roster.filter(p => f.selected.has(p.id));
    const opp = parseNumbers(f.oppText);
    if (own.length < 5) return toast('自チームの出場選手を5人以上選んでください', 'error');
    if (own.length > MAX_PLAYERS || opp.length > MAX_PLAYERS) return toast(`各チーム ${MAX_PLAYERS} 人までです`, 'error');
    if (opp.length < 5) return toast('相手の背番号を5人以上入れてください', 'error');
    const g = createGame({ date: f.date, tournament: f.tournament.trim(), venue: f.venue.trim(), opponent: f.opponent.trim(), ownPlayers: own, oppNumbers: opp, info });
    store.setCurrentGameId(g.id);
    setGame(g, { rerender: false });
    showScreen('lineup');
  };

  root.append(
    h('header', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'), h('h1', {}, '新しい試合')),
    roster.length < 5 ? h('div', { class: 'notice warn' }, '自チームの選手が5人未満です。先に「選手」で登録してください。',
      h('button', { class: 'btn small', onclick: () => showScreen('roster') }, '選手を登録')) : null,
    h('div', { class: 'form two-col' },
      h('div', {},
        h('label', { class: 'field' }, h('span', {}, '日付'), h('input', { type: 'date', value: f.date, oninput: e => { f.date = e.target.value; } })),
        text('大会名（任意）', 'tournament'),
        text('会場（任意）', 'venue'),
        text('相手チーム名', 'opponent'),
        text('相手の背番号（例：4-18 や 4,5,7）', 'oppText', { inputmode: 'numeric' }),
        preview,
        // ユニホームの淡いほうがスコアシートのチームA（上側）、濃いほうがチームB（下側）
        h('label', { class: 'field' }, h('span', {}, '自チームのユニホーム'),
          h('select', { onchange: e => { info.uniform = e.target.value; } },
            h('option', { value: 'light', selected: info.uniform === 'light' }, '淡（白）… スコアシートの上側（チームA）'),
            h('option', { value: 'dark', selected: info.uniform === 'dark' }, '濃 … スコアシートの下側（チームB）'))),
        h('label', { class: 'field' }, h('span', {}, '濃いほうのユニホームの色'),
          h('select', { onchange: e => { info.darkColor = e.target.value; } },
            ['青', '赤', ''].map(c => h('option', { value: c, selected: info.darkColor === c }, c || '書かない'))))),
      h('div', {},
        h('span', { class: 'field-label' }, '自チームの出場選手'),
        h('div', { class: 'chips' }, roster.map(p => h('label', { class: 'chip' },
          h('input', { type: 'checkbox', checked: f.selected.has(p.id), onchange: e => { e.target.checked ? f.selected.add(p.id) : f.selected.delete(p.id); } }),
          ` #${p.number} ${p.name}`))))),
    h('details', { class: 'more-info' },
      h('summary', {}, 'スコアシート用の項目（任意：Game No.・時間・審判・コーチ）'),
      h('div', { class: 'form three-col' },
        infoField('Game No.', 'gameNo'),
        infoField('時間（開始）', 'startTime', { type: 'time' }),
        infoField('クルーチーフ', 'crewChief'),
        infoField('1st アンパイア', 'umpire1'),
        infoField('2nd アンパイア', 'umpire2'),
        h('span'),
        infoField('自チーム コーチ', 'ownCoach'),
        infoField('自チーム A.コーチ', 'ownAssistant'),
        h('span'),
        infoField('相手 コーチ', 'oppCoach'),
        infoField('相手 A.コーチ', 'oppAssistant'))),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn big primary', onclick: start }, 'メンバー選択へ')));
}
