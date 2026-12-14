// 試合の引き継ぎの画面（書き出す側のメニューと、読み込む側の画面）
import { h, toast, ask } from './dom.js';
import { state, showScreen, openGame } from './app.js';
import { gameToFile, fileName, parseGameFile, compareWithLocal, importGame } from '../handoff.js';
import { sendGame, listSheetGames, fetchSheetGame } from '../sync.js';
import { score } from '../stats.js';

// ファイルを渡す。iPad では共有シート（AirDrop・LINE・ファイルに保存など）、パソコンではダウンロード
export async function shareFile(text, name, type = 'application/json') {
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], name, { type });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return true;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return false; // 共有をやめた
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

export async function exportGameFile(game) {
  const s = state.store.getSettings();
  const ok = await shareFile(gameToFile(game, { teamName: s.teamName, season: s.season }), fileName(game));
  if (ok) toast('試合のファイルを作りました。引き継ぐ端末で「引き継ぎ・読み込み」→「ファイルから読み込む」を押してください');
}

// 記録画面の「引き継ぎ」：シートに送る／ファイルに書き出す
export function openHandoffMenu(game) {
  const close = () => overlay.remove();
  const settings = state.store.getSettings();
  const sendBtn = h('button', { class: 'btn big primary', disabled: !settings.endpoint }, 'シートに送る（ネットがあるとき）');
  sendBtn.addEventListener('click', async () => {
    sendBtn.disabled = true;
    sendBtn.textContent = '送信中…';
    const r = await sendGame(state.game, settings, state.store);
    if (r.ok) state.game = state.store.getGame(game.id);
    toast(r.ok ? 'シートに送りました。引き継ぐ端末で「引き継ぎ・読み込み」→「シートから読み込む」を押してください' : '送れませんでした：' + r.message, r.ok ? 'info' : 'error');
    if (r.ok) close(); else { sendBtn.disabled = false; sendBtn.textContent = 'シートに送る（ネットがあるとき）'; }
  });
  const overlay = h('div', { class: 'modal-overlay' },
    h('div', { class: 'modal handoff-modal', role: 'dialog', 'aria-modal': 'true' },
      h('h2', {}, '別の端末に引き継ぐ'),
      h('p', {}, '充電が切れそうなときや、この端末の持ち主が帰るときに、いまの続きから別の端末で記録できます。'),
      h('div', { class: 'handoff-choices' },
        sendBtn,
        settings.endpoint ? null : h('p', { class: 'muted small' }, 'シートに送るには、設定で送信先 URL と合言葉を入れてください。'),
        h('button', { class: 'btn big', onclick: async () => { await exportGameFile(state.game); close(); } }, 'ファイルに書き出す（ネットがなくてもよい）'),
        h('p', { class: 'muted small' }, 'iPad では共有の画面が出ます。AirDrop で相手の端末に送るか、LINE などで送ってください。')),
      h('p', { class: 'notice warn' }, '引き継いだあとは、この端末では記録しないでください。2台の記録を1つにまとめることはできません。'),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn big', onclick: close }, '閉じる'))));
  document.body.append(overlay);
}

// 取り込んで、続きを開く
async function takeIn(game, { fromSheet }) {
  const local = state.store.getGame(game.id);
  const cmp = compareWithLocal(local, game);
  if (cmp === 'older' && !(await ask('この端末にある同じ試合の方が新しい記録です。読み込む記録で置き換えますか？（この端末の新しい分は消えます）', { ok: '置き換える', danger: true }))) return;
  if (cmp === 'newer' && local && !(await ask('この端末にある同じ試合を、読み込む新しい記録で置き換えます。よろしいですか？', { ok: '置き換える' }))) return;
  const g = importGame(state.store, game, { fromSheet });
  openGame(g.id);
  const s = score(g);
  toast(`${g.date} vs ${g.opponent || '相手'}（${s.own} - ${s.opp}）を読み込みました` + (g.status === 'live' ? '。続きから記録できます' : ''));
  if (g.status === 'live') {
    const { goToGame } = await import('./setup.js');
    goToGame(g);
  } else {
    showScreen('review');
  }
}

// ホームの「引き継ぎ・読み込み」
export function renderHandoff(root, params) {
  const settings = state.store.getSettings();
  const list = params.sheetGames || null;

  const loadList = async btn => {
    btn.disabled = true;
    btn.textContent = '読み込み中…';
    try {
      showScreen('handoff', { sheetGames: await listSheetGames(settings) });
    } catch (e) {
      toast('読み込めませんでした：' + e.message, 'error');
      btn.disabled = false;
      btn.textContent = 'シートの試合を見る';
    }
  };
  const listBtn = h('button', { class: 'btn big primary', disabled: !settings.endpoint }, list ? 'もう一度読み込む' : 'シートの試合を見る');
  listBtn.addEventListener('click', () => loadList(listBtn));

  const sheetTable = list == null ? null
    : list.length === 0 ? h('p', { class: 'muted' }, `シート（${settings.season}）に、引き継ぎ用の試合がまだありません。元の端末で「引き継ぎ」→「シートに送る」を押してもらってください。`)
      : h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, ['日付', '相手', '状態', '記録の数', 'シートに送った時刻', ''].map(c => h('th', {}, c)))),
        h('tbody', {}, list.map(g => {
          const local = state.store.getGame(g.id);
          const btn = h('button', { class: 'btn small primary' }, g.status === '試合中' ? '引き継ぐ' : '読み込む');
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              await takeIn(await fetchSheetGame(settings, g.id), { fromSheet: true });
            } catch (e) {
              toast('読み込めませんでした：' + e.message, 'error');
              btn.disabled = false;
            }
          });
          return h('tr', {},
            h('td', {}, g.date), h('td', {}, g.opponent || '相手'), h('td', {}, g.status + (local ? '（この端末にもあり）' : '')),
            h('td', {}, g.events), h('td', {}, g.sentAt), h('td', {}, btn));
        })));

  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'file-input' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const { game } = parseGameFile(await f.text());
      await takeIn(game, { fromSheet: false });
    } catch (e) {
      toast(e.message, 'error');
    }
    fileInput.value = '';
  });

  root.append(
    h('header', { class: 'topbar' },
      h('button', { class: 'btn', onclick: () => showScreen('home') }, '← ホーム'),
      h('h1', {}, '引き継ぎ・読み込み')),
    h('p', {}, `読み込んだ試合は、いま選んでいるチーム・シーズン（${settings.teamName || '名前未設定'}・${settings.season}）に入ります。違うときは、ホームで切り替えてから開いてください。`),
    h('section', { class: 'ana' },
      h('h2', {}, 'シートから読み込む（ネットがあるとき）'),
      h('p', { class: 'muted' }, '元の端末で「スプレッドシートへ送信」か「引き継ぎ」→「シートに送る」をした試合が出ます。試合中の試合は、続きから記録できます。終わった試合は、分析やシーズン集計を見られます。'),
      settings.endpoint ? null : h('p', { class: 'notice warn' }, '設定で、送信先 URL と合言葉を入れてください（元の端末と同じもの）。'),
      listBtn, sheetTable),
    h('section', { class: 'ana' },
      h('h2', {}, 'ファイルから読み込む'),
      h('p', { class: 'muted' }, '元の端末で「ファイルに書き出す」をして、AirDrop などで受け取ったファイルを選んでください。'),
      h('label', { class: 'btn big file-label' }, 'ファイルを選ぶ', fileInput)),
    h('p', { class: 'notice warn' }, '引き継いだら、元の端末では記録しないでください。元の端末からあとで古い記録が送られても、シートの新しい記録は上書きされません。'));
}
