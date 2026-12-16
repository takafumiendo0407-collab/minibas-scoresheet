// スコアシート・分析・シーズン集計を PDF にして、Google ドライブに保存する／共有する
// 画面を画像にして PDF にするので、iPad の印刷のように形が崩れない。
// ドライブへは、送信先（Apps Script）を通してスプレッドシートの持ち主のフォルダに保存する（毎回のログインは要らない）
import { h, toast } from './dom.js';
import { state, showScreen } from './app.js';
import { buildPdf, splitPositions, PAGE_RATIO, toBase64 } from '../pdf.js';
import { savePdfToDrive } from '../sync.js';
import { shareFile } from './handoff.js';

let loading = null;
function loadHtml2canvas() {
  if (globalThis.html2canvas) return Promise.resolve(globalThis.html2canvas);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './js/vendor/html2canvas.min.js';
      s.onload = () => resolve(globalThis.html2canvas);
      s.onerror = () => { loading = null; reject(new Error('PDF を作る部品を読み込めませんでした')); };
      document.head.append(s);
    });
  }
  return loading;
}

const dataUrlBytes = url => {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
};

// el を画像にして PDF を作る。breakSelector に合う要素の上端では、ページを切ってよい
export async function makePdf(el, opts = {}) {
  return buildPdf(await makePages(el, opts));
}

// el を画像にして、A4 のページの画像に分ける
export async function makePages(el, { breakSelector = null } = {}) {
  const html2canvas = await loadHtml2canvas();
  const width = el.scrollWidth || el.offsetWidth;
  // iPad は大きすぎる画像を作れないので、幅は 1600px までにする
  const scale = Math.min(2, 1600 / width);
  const elTop = el.getBoundingClientRect().top;
  const breaks = breakSelector ? [...el.querySelectorAll(breakSelector)].map(x => Math.max(0, x.getBoundingClientRect().top - elTop - 12) * scale) : [];
  const canvas = await html2canvas(el, {
    scale, backgroundColor: '#ffffff', logging: false,
    windowWidth: document.documentElement.clientWidth,
    ignoreElements: x => x.classList?.contains('no-pdf') || x.classList?.contains('print-sheet') || x.classList?.contains('btn'),
    onclone: doc => {
      doc.querySelectorAll('.ev-hit').forEach(x => x.classList.remove('ev-hit'));
      doc.querySelectorAll('.editable').forEach(x => x.classList.remove('editable'));
      // 使わない欄の線（SVG の背景）は html2canvas が描けないので、細い四角を置いて描く
      const BARS = {
        'unused-1': [['0', '0', 'calc(50% - .6px)', '1.2px']],
        'unused-h': [['0', '0', '38%', '6%'], ['0', '0', '56%', '6%']],
        'unused-v': [['38%', 'auto', '0', '100%', '6%'], ['56%', 'auto', '0', '100%', '6%']],
      };
      for (const [cls, bars] of Object.entries(BARS)) {
        doc.querySelectorAll('.' + cls).forEach(cell => {
          cell.style.background = 'none';
          cell.style.position = 'relative';
          for (const b of bars) {
            const s = doc.createElement('span');
            s.style.cssText = 'position:absolute;background:#111;display:block;' + (cls === 'unused-v'
              ? `left:${b[0]};top:0;height:100%;width:${b[4]};`
              : `left:0;right:0;top:${b[2]};height:${b[3]};`);
            cell.append(s);
          }
        });
      }
    },
  });
  const pageH = Math.floor(canvas.width * PAGE_RATIO);
  const pages = splitPositions(canvas.height, pageH, breaks.map(Math.round)).map(([top, bottom]) => {
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = bottom - top;
    const ctx = part.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, part.width, part.height);
    ctx.drawImage(canvas, 0, top, canvas.width, part.height, 0, 0, canvas.width, part.height);
    return { jpeg: dataUrlBytes(part.toDataURL('image/jpeg', 0.92)), w: part.width, h: part.height };
  });
  return pages;
}

const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// 1試合の資料（スコアシート・個人成績・分析）。screen の画面を開いて、getEl の要素を画像にする
export function gameParts(game) {
  const base = `${game.date}_${safeName(game.opponent || '相手')}`;
  const app = () => document.getElementById('app');
  return [
    { key: 'scoresheet', label: 'スコアシート', screen: 'scoresheet', pdfName: `${base}_スコアシート.pdf`,
      getEl: () => document.querySelector('.screen-scoresheet > .os-sheet, .ss-main > .os-sheet') },
    { key: 'review', label: '個人成績（振り返り）', screen: 'review', pdfName: `${base}_個人成績.pdf`,
      getEl: app, breakSelector: 'h2, .shot-section, .row-actions' },
    { key: 'analysis', label: 'この試合の分析', screen: 'analysis', pdfName: `${base}_分析.pdf`,
      getEl: app, breakSelector: 'section.ana' },
  ];
}

// 選んだ資料を順に画面に出して画像にし、1つの PDF にまとめる。終わったら元の画面に戻す
async function makeBundle(parts, onStep) {
  const back = { screen: state.screen, params: state.params, y: window.scrollY };
  const pages = [];
  try {
    for (const [i, part] of parts.entries()) {
      onStep?.(`PDF を作っています…（${i + 1}/${parts.length}：${part.label}）`);
      if (state.screen !== part.screen) showScreen(part.screen, part.params || {});
      await nextFrame();
      const el = part.getEl();
      if (!el) throw new Error(`${part.label}を開けませんでした`);
      pages.push(...await makePages(el, { breakSelector: part.breakSelector }));
    }
  } finally {
    if (state.screen !== back.screen) {
      showScreen(back.screen, back.params);
      await nextFrame();
      window.scrollTo(0, back.y);
    }
  }
  return buildPdf(pages);
}

// 試合の画面（スコアシート・振り返り・分析）の「PDF・ドライブ」。いまの画面のほか、ほかの資料も選んで1つの PDF にできる
export function openGameExport(game, currentKey) {
  const parts = gameParts(game);
  openExportMenu({ title: 'この試合の資料を PDF に', parts, current: currentKey,
    bundleName: `${game.date}_${safeName(game.opponent || '相手')}_試合まとめ.pdf` });
}

export const safeName = s => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

// 「PDF・ドライブ」ボタンのメニュー。getEl：PDF にする要素を返す関数
export function openExportMenu({ title, pdfName, getEl, breakSelector = null, parts = null, current = null, bundleName = '' }) {
  const settings = state.store.getSettings();
  const close = () => overlay.remove();
  const status = h('p', { class: 'muted small export-status' });
  const busy = on => overlay.querySelectorAll('button, input').forEach(b => { b.disabled = on || b.dataset.off === '1'; });
  // まとめる資料の選択（parts があるとき）。最初は全部に印を付けておく
  const picked = new Set(parts ? parts.map(x => x.key) : []);
  const chosen = () => parts.filter(x => picked.has(x.key));
  const nameLine = h('p', { class: 'muted' });
  const currentName = () => {
    if (!parts) return pdfName;
    const c = chosen();
    return c.length === 1 ? c[0].pdfName : bundleName;
  };
  const showName = () => { nameLine.textContent = `ファイル名：${currentName()}`; };
  const build = async onStep => {
    if (!parts) return makePdf(getEl(), { breakSelector });
    const c = chosen();
    if (!c.length) throw new Error('PDF にする資料を1つ以上選んでください');
    return makeBundle(c, onStep);
  };
  const run = async (label, fn) => {
    busy(true);
    status.textContent = label;
    try {
      await fn(await build(t => { status.textContent = t; }));
    } catch (e) {
      toast(e.message || String(e), 'error');
    } finally {
      busy(false);
      status.textContent = '';
    }
  };
  const canDrive = !!(settings.endpoint && settings.driveFolder);
  const driveBtn = h('button', { class: 'btn big primary', 'data-off': canDrive ? '0' : '1', disabled: !canDrive, onclick: () => run('PDF を作って、ドライブに送っています…', async pdf => {
    const r = await savePdfToDrive(state.store.getSettings(), { name: currentName(), data: toBase64(pdf) });
    toast(r.message || 'ドライブに保存しました');
    close();
  }) }, 'Google ドライブに保存');
  const overlay = h('div', { class: 'modal-overlay' },
    h('div', { class: 'modal export-modal', role: 'dialog', 'aria-modal': 'true' },
      h('h2', {}, title),
      parts ? h('div', { class: 'export-parts' },
        h('p', { class: 'small' }, 'PDF に入れる資料（印を付けたものを、この順に1つの PDF にまとめます）'),
        ...parts.map(x => h('label', { class: 'export-part' },
          h('input', { type: 'checkbox', checked: true, onchange: ev => { ev.target.checked ? picked.add(x.key) : picked.delete(x.key); showName(); } }),
          ` ${x.label}${x.key === current ? '（この画面）' : ''}`))) : null,
      nameLine,
      h('div', { class: 'handoff-choices' },
        driveBtn,
        canDrive ? h('p', { class: 'muted small' }, '設定の保存先フォルダに入ります（シーズンごとのフォルダに分けます）。同じ名前のファイルは新しいものに置き換えます。')
          : h('p', { class: 'muted small' }, settings.endpoint ? '設定で「保存先の Google ドライブのフォルダ」を入れると使えます。' : '設定で送信先 URL・合言葉と、保存先の Google ドライブのフォルダを入れると使えます。'),
        // iPad の共有画面は、押した直後でないと開けない。PDF ができてから、もう一度押してもらう
        h('button', { class: 'btn big', onclick: ev => run('PDF を作っています…', async pdf => {
          const name = currentName();
          const ready = h('button', { class: 'btn big primary', onclick: async () => { if (await shareFile(pdf, name, 'application/pdf')) close(); } }, 'できた PDF を共有・保存する');
          ev.target.replaceWith(ready);
        }) }, 'PDF を作って共有・保存'),
        h('p', { class: 'muted small' }, 'iPad では共有の画面が出ます。「ファイルに保存」や LINE・メールを選べます。'),
        h('button', { class: 'btn big', onclick: () => { close(); window.print(); } }, parts ? 'この画面だけ印刷する' : '印刷する'),
        parts ? h('p', { class: 'muted small' }, 'まとめて印刷するときは「PDF を作って共有・保存」で PDF を作り、共有の画面の「プリント」を選びます。') : null),
      status,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn big', onclick: close }, '閉じる'))));
  showName();
  document.body.append(overlay);
}
