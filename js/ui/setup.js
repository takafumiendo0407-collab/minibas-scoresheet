// ホーム、選手、設定、新しい試合
import { h, toast, ask, promptText } from './dom.js';
import { defaultSeasonName } from '../store.js';
import { state, showScreen, setGame, openGame } from './app.js';
import { createGame, parseNumbers, needsLineup, normNumber, byNumber } from '../model.js';
import { score } from '../stats.js';
import { APP_VERSION } from '../version.js';

// 公式戦の登録は15人まで。練習試合などでは、確かめたうえでそれ以上も使える
const OFFICIAL_MAX = 15;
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
  const unsentAll = store.unsentAll();
  const teamName = store.getSettings().teamName || '自チーム';

  root.append(
    h('header', { class: 'topbar' }, h('h1', {}, 'ミニバス スコアシート'),
      h('span', { class: 'app-version' }, APP_VERSION),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => showScreen('help', { from: 'home' }) }, '使い方'),
      h('button', { class: 'btn', onclick: () => showScreen('roster') }, '選手'),
      h('button', { class: 'btn', onclick: () => showScreen('settings') }, '設定')),
    contextBar(),
    unsentAll.length ? h('div', { class: 'notice warn' },
      `未送信の試合が ${unsentAll.length} 件あります` + (unsentAll.length > unsent.length ? `（このチーム・シーズンは ${unsent.length} 件。ほかは切り替えて確認）` : '') + '。ネットにつながったら送信してください。') : null,
    h('div', { class: 'home-actions' },
      current && current.status === 'live'
        ? h('button', { class: 'btn big primary', onclick: () => { openGame(current.id); goToGame(current); } },
            `続きから（${current.date} vs ${current.opponent || '相手'}${current.teamId && current.teamId !== store.getTeam().id ? '・' + (store.getTeams().find(t => t.id === current.teamId)?.name || '別チーム') : ''}）`)
        : null,
      h('button', { class: 'btn big', onclick: () => showScreen('newGame') }, '新しい試合'),
      games.some(g => g.status === 'final') ? h('button', { class: 'btn big', onclick: () => showScreen('season') }, 'シーズン集計') : null,
      h('button', { class: 'btn big', onclick: () => showScreen('handoff') }, '引き継ぎ・読み込み')),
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

// チームとシーズンの切り替え（ホームの上）
function contextBar() {
  const { store } = state;
  const team = store.getTeam();
  const season = store.getSeason();
  const ADD = '__add__';

  const addTeam = async () => {
    const name = await promptText('追加するチームの名前', { note: '例：男子、女子、Aチーム' });
    if (!name) return showScreen('home');
    const seasonName = await promptText('最初のシーズンの名前', { value: defaultSeasonName(), note: '例：2026年度、2026春季' });
    if (!seasonName) return showScreen('home');
    try {
      store.addTeam(name, seasonName);
      toast(`「${name}」を追加しました。送信先と合言葉を入れてください`);
      showScreen('settings');
    } catch (e) {
      toast(e.message, 'error');
      showScreen('home');
    }
  };
  const addSeason = async () => {
    const name = await promptText('新しいシーズンの名前', { value: defaultSeasonName(), note: `いまのシーズン（${season.name}）の選手を引き継ぎます。卒業した子を外したり、背番号を変えたりは「選手」で行ってください。` });
    if (!name) return showScreen('home');
    try {
      store.addSeason(name);
      toast(`シーズン「${name}」を始めました`);
      showScreen('roster');
    } catch (e) {
      toast(e.message, 'error');
      showScreen('home');
    }
  };

  return h('div', { class: 'ctx-bar' },
    h('label', {}, 'チーム',
      h('select', { onchange: e => { if (e.target.value === ADD) addTeam(); else { store.setCurrentTeam(e.target.value); showScreen('home'); } } },
        store.getTeams().map(t => h('option', { value: t.id, selected: t.id === team.id }, t.name || '（名前未設定）')),
        h('option', { value: ADD }, '＋ チームを追加'))),
    h('label', {}, 'シーズン',
      h('select', { onchange: e => { if (e.target.value === ADD) addSeason(); else { store.setCurrentSeason(e.target.value); showScreen('home'); } } },
        team.seasons.map(s => h('option', { value: s.id, selected: s.id === season.id }, s.name)),
        h('option', { value: ADD }, '＋ 新しいシーズン'))));
}

export function renderRoster(root) {
  const { store } = state;
  let rows = store.getRoster().map(p => ({ ...p }));
  // まだ誰も登録していなければ、背番号4〜18の15人分の欄を用意する
  if (rows.length === 0) rows = DEFAULT_NUMBERS.map(n => ({ id: newPlayerId(), name: '', number: n }));
  const body = h('tbody');

  const draw = () => {
    body.replaceChildren(...rows.map((p, i) => h('tr', {},
      h('td', {}, h('input', { type: 'text', inputmode: 'numeric', maxlength: 2, class: 'num-input', value: p.number ?? '', oninput: e => { p.number = e.target.value.trim(); } })),
      h('td', {}, h('input', { type: 'text', value: p.name || '', oninput: e => { p.name = e.target.value; } })),
      h('td', {}, h('input', { type: 'text', inputmode: 'numeric', maxlength: 2, class: 'num-input', value: p.bib ?? '', placeholder: '－', oninput: e => { p.bib = e.target.value.trim(); } })),
      h('td', {}, h('button', { class: 'btn small danger', onclick: () => { rows.splice(i, 1); draw(); } }, '削除')))));
  };
  draw();

  const save = () => {
    if (rows.some(r => String(r.number ?? '').trim() === '')) return toast('背番号が空の行があります。番号を入れるか、行を削除してください', 'error');
    const nums = rows.map(r => normNumber(r.number));
    if (nums.some(n => n == null)) return toast('背番号は 0〜99 と 00 で入れてください（3桁は使えません）', 'error');
    if (new Set(nums).size !== nums.length) return toast('背番号が重なっています', 'error');
    const hasBib = r => r.bib !== '' && r.bib != null;
    const bibs = rows.filter(hasBib).map(r => normNumber(r.bib));
    if (bibs.some(n => n == null)) return toast('ビブス番号は 0〜99 と 00 で入れてください', 'error');
    if (new Set(bibs).size !== bibs.length) return toast('ビブス番号が重なっています', 'error');
    store.saveRoster(rows.map((r, i) => {
      const p = { id: r.id, name: String(r.name || '').trim(), number: nums[i] };
      if (hasBib(r)) p.bib = normNumber(r.bib);
      return p;
    }));
    toast('保存しました');
    showScreen('home');
  };

  root.append(
    h('header', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'), h('h1', {}, `選手（${store.getSettings().teamName || '自チーム'}・${store.getSeason().name}）`), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', id: 'load-roster', onclick: async () => {
        const { fetchRoster } = await import('../sync.js');
        try {
          const list = await fetchRoster(store.getSettings());
          if (!list.length) return toast('このシーズンの選手は、まだシートにありません（一度試合を送ると入ります）', 'error');
          if (!(await ask(`シートの選手 ${list.length} 人で、この画面の一覧を置き換えます。よろしいですか？`, { ok: '置き換える' }))) return;
          rows = list.map(p => ({ ...p }));
          draw();
          store.saveRoster(list, { fromSheet: true });
          toast('シートの選手一覧を読み込みました');
        } catch (e) {
          toast('読み込めませんでした：' + e.message, 'error');
        }
      } }, 'シートから選手を読み込む')),
    h('p', { class: 'muted' }, '名前は空でも保存できます（番号だけで表示します）。使わない行は削除してください。背番号は 0〜99 と 00 を入れられ（0 と 00 は別の番号）、15人を超えても登録できます（公式戦で出られるのは15人まで）。背番号が変わったときは、ここで番号を書き換えてください。過去の試合の記録は変わりません。'),
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, '背番号'), h('th', {}, '名前'), h('th', {}, 'ビブス番号（任意）'), h('th', {}))), body),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', onclick: () => {
        rows.push({ id: newPlayerId(), name: '', number: '' }); draw();
        if (rows.length === OFFICIAL_MAX + 1) toast(`公式戦で出られるのは ${OFFICIAL_MAX} 人までです。試合を始めるときに、出場する選手を選んでください`);
        body.lastElementChild?.querySelector('input')?.focus();
      } }, '＋ 選手を追加'),
      h('button', { class: 'btn primary', onclick: save }, '保存')));
}

export function renderSettings(root) {
  const { store } = state;
  const s = store.getSettings();
  const season = store.getSeason();
  let seasonName = season.name;
  const field = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { value: s[key] || '', oninput: e => { s[key] = e.target.value.trim(); }, ...attrs }));
  const save = () => {
    try {
      if (seasonName !== season.name) store.renameSeason(season.id, seasonName);
    } catch (e) {
      return toast('シーズン名：' + e.message, 'error');
    }
    store.saveSettings(s);
    toast('保存しました');
    showScreen('home');
  };
  root.append(
    h('header', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'), h('h1', {}, `設定（${s.teamName || '新しいチーム'}）`)),
    h('p', { class: 'muted' }, 'このチームの設定です。チームごとに、別のスプレッドシート（送信先）を使ってください。'),
    h('div', { class: 'form' },
      field('チーム名', 'teamName', { type: 'text' }),
      field('送信先 URL（Google Apps Script のウェブアプリ URL）', 'endpoint', { type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec' }),
      field('合言葉', 'secret', { type: 'text', autocomplete: 'off' }),
      field('保存先の Google ドライブのフォルダ（URL。スコアシートや分析の PDF を入れます）', 'driveFolder', { type: 'url', placeholder: 'https://drive.google.com/drive/folders/…' }),
      h('p', { class: 'muted small' }, 'スプレッドシートの持ち主が書き込めるフォルダにしてください。ドライブでフォルダを開いたときのアドレスをそのまま貼ります。'),
      h('label', { class: 'field' }, h('span', {}, 'いまのシーズンの名前（スプレッドシートのシート名にも使います）'),
        h('input', { type: 'text', value: seasonName, oninput: e => { seasonName = e.target.value.trim(); } })),
      h('button', { class: 'btn primary', onclick: save }, '保存')),
    h('p', { class: 'muted' }, `アプリの版：${APP_VERSION}`));
}

export function renderNewGame(root, params = {}) {
  const { store } = state;
  // edit：第1Qのメンバー選択から戻ってきたとき。いまの試合の内容を入れたまま直す（まだ記録が無い試合だけ）
  const editing = params.edit && state.game && state.game.events.length === 0 ? state.game : null;
  const roster = [...store.getRoster()].sort(byNumber);
  const today = new Date();
  const pad = n => String(n).padStart(2, '0');
  const f = {
    date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
    tournament: '', venue: '', opponent: '', oppText: '4-18',
    selected: new Set(roster.map(p => p.id)),
    numbers: 'uniform', // uniform：ユニホームの背番号、bib：ビブス番号
  };
  const hasBib = roster.some(p => p.bib != null);
  if (editing) {
    Object.assign(f, {
      date: editing.date, tournament: editing.tournament || '', venue: editing.venue || '', opponent: editing.opponent || '',
      oppText: editing.players.opp.map(p => p.number).join(','),
      selected: new Set(editing.players.own.map(p => p.id)),
    });
    const usedBib = editing.players.own.some(p => { const r = roster.find(x => x.id === p.id); return r && r.bib != null && r.bib !== r.number && p.number === r.bib; });
    if (usedBib) f.numbers = 'bib';
  }
  const numberOf = p => (f.numbers === 'bib' && p.bib != null ? p.bib : p.number);
  // スコアシート用の任意の欄。自チームのコーチは前の試合の値を引き継ぐ
  const last = store.listGames()[0]?.info || {};
  const info = { gameNo: '', startTime: '', crewChief: '', umpire1: '', umpire2: '',
    ownCoach: last.ownCoach || '', ownAssistant: last.ownAssistant || '', oppCoach: '', oppAssistant: '',
    uniform: 'light', darkColor: '青' };
  if (editing) Object.assign(info, editing.info);
  const infoField = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { type: 'text', value: info[key], oninput: e => { info[key] = e.target.value.trim(); }, ...attrs }));
  const preview = h('span', { class: 'muted' });
  const updatePreview = () => {
    const nums = parseNumbers(f.oppText);
    preview.textContent = nums.length ? `${nums.length} 人：${nums.join(', ')}` : '背番号を入れてください';
  };
  updatePreview();

  // 相手の背番号の入れ方：range（4-18 のように文字で）／ keypad（数字キーパッドで1人ずつ）。前回の入れ方を覚えておく
  let oppMode = store.getSettings().oppInput === 'keypad' ? 'keypad' : 'range';
  // キーパッドで新しい試合を始めるときは空から（範囲の初期値 4-18 は入れない）
  let oppList = editing || oppMode === 'range' ? parseNumbers(f.oppText) : [];
  let typed = '';
  const oppNumbers = () => (oppMode === 'keypad' ? [...oppList] : parseNumbers(f.oppText));
  const oppBox = h('div', { class: 'opp-box' });
  const drawOpp = () => {
    const modeBtn = (m, label) => h('button', { type: 'button', class: 'btn small' + (oppMode === m ? ' primary' : ''), onclick: () => {
      if (m === oppMode) return;
      if (m === 'keypad') oppList = parseNumbers(f.oppText);
      else { f.oppText = oppList.join(','); updatePreview(); }
      oppMode = m;
      typed = '';
      store.saveSettings({ ...store.getSettings(), oppInput: m });
      drawOpp();
    } }, label);
    const head = h('div', { class: 'field-label opp-head' }, '相手の背番号', h('span', { class: 'seg' }, modeBtn('range', '範囲で入力'), modeBtn('keypad', 'キーパッド')));
    if (oppMode === 'range') {
      return oppBox.replaceChildren(head,
        h('input', { type: 'text', value: f.oppText, inputmode: 'numeric', placeholder: '例：4-18 や 4,5,7', oninput: e => { f.oppText = e.target.value; updatePreview(); } }),
        preview);
    }
    const add = () => {
      const n = normNumber(typed);
      if (n === null) return toast('背番号は 0〜99 か 00 です', 'error');
      if (oppList.includes(n)) { typed = ''; drawOpp(); return toast(`#${n} はもう入っています`, 'error'); }
      oppList = [...oppList, n].sort((a, b) => byNumber({ number: a }, { number: b }));
      typed = '';
      drawOpp();
    };
    const key = k => h('button', { type: 'button', class: 'key', onclick: () => {
      if (k === '消す') typed = typed.slice(0, -1);
      else if (typed.length < 2) typed += k;
      drawOpp();
    } }, k);
    oppBox.replaceChildren(head,
      h('div', { class: 'opp-list' },
        oppList.length ? oppList.map(n => h('button', { type: 'button', class: 'chip opp-chip', title: '押すと消す', onclick: () => { oppList = oppList.filter(x => x !== n); drawOpp(); } }, `#${n}`, h('span', { class: 'x' }, '×')))
          : h('span', { class: 'muted' }, 'まだ入っていません'),
        oppList.length ? h('span', { class: 'muted' }, `　${oppList.length} 人`) : null),
      h('div', { class: 'keypad' },
        h('div', { class: 'key-display' + (typed ? '' : ' empty') }, typed ? '#' + typed : '番号を押す'),
        h('div', { class: 'key-grid' },
          ['1', '2', '3', '4', '5', '6', '7', '8', '9', '消す', '0'].map(key),
          h('button', { type: 'button', class: 'key enter', disabled: !typed, onclick: add }, '追加')),
        oppList.length ? h('button', { type: 'button', class: 'btn small', onclick: async () => {
          if (await ask('入れた背番号をすべて消しますか？', { ok: '消す', danger: true })) { oppList = []; drawOpp(); }
        } }, 'すべて消す') : null));
  };
  drawOpp();

  const text = (label, key, attrs = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { type: 'text', value: f[key], oninput: e => { f[key] = e.target.value; if (key === 'oppText') updatePreview(); }, ...attrs }));

  const chips = h('div', { class: 'chips' });
  const drawChips = () => chips.replaceChildren(...[...roster].sort((a, b) => numberOf(a) - numberOf(b)).map(p => h('label', { class: 'chip' },
    h('input', { type: 'checkbox', checked: f.selected.has(p.id), onchange: e => { e.target.checked ? f.selected.add(p.id) : f.selected.delete(p.id); } }),
    ` #${numberOf(p)} ${p.name}`)));
  drawChips();

  const start = async () => {
    // この試合で使う番号（ビブスのときはビブス番号。無い選手はユニホームの番号）
    const own = roster.filter(p => f.selected.has(p.id)).map(p => ({ id: p.id, name: p.name, number: numberOf(p) }));
    if (new Set(own.map(p => p.number)).size !== own.length) return toast('この試合の番号が重なっています（ビブス番号を確認してください）', 'error');
    const opp = oppNumbers();
    if (own.length < 5) return toast('自チームの出場選手を5人以上選んでください', 'error');
    if ((own.length > OFFICIAL_MAX || opp.length > OFFICIAL_MAX)
      && !(await ask(`公式戦は各チーム ${OFFICIAL_MAX} 人までです（自チーム ${own.length} 人・相手 ${opp.length} 人）。練習試合などとして、このまま始めますか？`, { ok: 'このまま始める' }))) return;
    if (opp.length < 5) return toast('相手の背番号を5人以上入れてください', 'error');
    const g = { ...createGame({ date: f.date, tournament: f.tournament.trim(), venue: f.venue.trim(), opponent: f.opponent.trim(), ownPlayers: own, oppNumbers: opp, info }),
      teamId: store.getTeam().id, seasonId: store.getSeason().id };
    // 戻って直したときは、同じ試合として置き換える（試合が2つにならないように）
    if (editing) Object.assign(g, { id: editing.id, teamId: editing.teamId ?? g.teamId, seasonId: editing.seasonId ?? g.seasonId });
    store.setCurrentGameId(g.id);
    setGame(g, { rerender: false });
    showScreen('lineup');
  };

  root.append(
    h('header', { class: 'topbar' },
      editing
        ? h('button', { class: 'btn', onclick: () => showScreen('lineup') }, '← メンバー選択に戻る')
        : h('button', { class: 'btn', onclick: () => showScreen('home') }, '← 戻る'),
      h('h1', {}, editing ? '試合の設定を直す' : '新しい試合')),
    roster.length < 5 ? h('div', { class: 'notice warn' }, '自チームの選手が5人未満です。先に「選手」で登録してください。',
      h('button', { class: 'btn small', onclick: () => showScreen('roster') }, '選手を登録')) : null,
    h('div', { class: 'form two-col' },
      h('div', {},
        h('label', { class: 'field' }, h('span', {}, '日付'), h('input', { type: 'date', value: f.date, oninput: e => { f.date = e.target.value; } })),
        text('大会名（任意）', 'tournament'),
        text('会場（任意）', 'venue'),
        text('相手チーム名', 'opponent'),
        oppBox,
        // ユニホームの淡いほうがスコアシートのチームA（上側）、濃いほうがチームB（下側）
        h('label', { class: 'field' }, h('span', {}, '自チームのユニホーム'),
          h('select', { onchange: e => { info.uniform = e.target.value; } },
            h('option', { value: 'light', selected: info.uniform === 'light' }, '淡（白）… スコアシートの上側（チームA）'),
            h('option', { value: 'dark', selected: info.uniform === 'dark' }, '濃 … スコアシートの下側（チームB）'))),
        h('label', { class: 'field' }, h('span', {}, '濃いほうのユニホームの色'),
          h('select', { onchange: e => { info.darkColor = e.target.value; } },
            ['青', '赤', ''].map(c => h('option', { value: c, selected: info.darkColor === c }, c || '書かない'))))),
      h('div', {},
        hasBib ? h('label', { class: 'field' }, h('span', {}, 'この試合の番号'),
          h('select', { onchange: e => { f.numbers = e.target.value; drawChips(); } },
            h('option', { value: 'uniform', selected: f.numbers === 'uniform' }, 'ユニホームの背番号'),
            h('option', { value: 'bib', selected: f.numbers === 'bib' }, 'ビブス番号'))) : null,
        h('span', { class: 'field-label' }, '自チームの出場選手'),
        chips)),
    h('details', { class: 'more-info' },
      h('summary', {}, 'スコアシート用の項目（任意：Game No.・審判・コーチ。開始・終了時間は自動で入ります）'),
      h('div', { class: 'form three-col' },
        infoField('Game No.', 'gameNo'),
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
