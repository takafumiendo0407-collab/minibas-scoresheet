// スコアシート・分析・シーズン集計を PDF にして、Google ドライブに保存する／共有する
// 画面を画像にして PDF にするので、iPad の印刷のように形が崩れない。
// ドライブへは、送信先（Apps Script）を通してスプレッドシートの持ち主のフォルダに保存する（毎回のログインは要らない）
import { h, toast } from './dom.js';
import { state } from './app.js';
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
export async function makePdf(el, { breakSelector = null } = {}) {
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
  return buildPdf(pages);
}

export const safeName = s => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

// 「PDF・ドライブ」ボタンのメニュー。getEl：PDF にする要素を返す関数
export function openExportMenu({ title, pdfName, getEl, breakSelector = null }) {
  const settings = state.store.getSettings();
  const close = () => overlay.remove();
  const status = h('p', { class: 'muted small export-status' });
  const busy = on => overlay.querySelectorAll('button').forEach(b => { b.disabled = on || b.dataset.off === '1'; });
  const run = async (label, fn) => {
    busy(true);
    status.textContent = label;
    try {
      await fn(await makePdf(getEl(), { breakSelector }));
    } catch (e) {
      toast(e.message || String(e), 'error');
    } finally {
      busy(false);
      status.textContent = '';
    }
  };
  const canDrive = !!(settings.endpoint && settings.driveFolder);
  const driveBtn = h('button', { class: 'btn big primary', 'data-off': canDrive ? '0' : '1', disabled: !canDrive, onclick: () => run('PDF を作って、ドライブに送っています…', async pdf => {
    const r = await savePdfToDrive(state.store.getSettings(), { name: pdfName, data: toBase64(pdf) });
    toast(r.message || 'ドライブに保存しました');
    close();
  }) }, 'Google ドライブに保存');
  const overlay = h('div', { class: 'modal-overlay' },
    h('div', { class: 'modal export-modal', role: 'dialog', 'aria-modal': 'true' },
      h('h2', {}, title),
      h('p', { class: 'muted' }, `ファイル名：${pdfName}`),
      h('div', { class: 'handoff-choices' },
        driveBtn,
        canDrive ? h('p', { class: 'muted small' }, '設定の保存先フォルダに入ります（シーズンごとのフォルダに分けます）。同じ名前のファイルは新しいものに置き換えます。')
          : h('p', { class: 'muted small' }, settings.endpoint ? '設定で「保存先の Google ドライブのフォルダ」を入れると使えます。' : '設定で送信先 URL・合言葉と、保存先の Google ドライブのフォルダを入れると使えます。'),
        // iPad の共有画面は、押した直後でないと開けない。PDF ができてから、もう一度押してもらう
        h('button', { class: 'btn big', onclick: ev => run('PDF を作っています…', async pdf => {
          const ready = h('button', { class: 'btn big primary', onclick: async () => { if (await shareFile(pdf, pdfName, 'application/pdf')) close(); } }, 'できた PDF を共有・保存する');
          ev.target.replaceWith(ready);
        }) }, 'PDF を作って共有・保存'),
        h('p', { class: 'muted small' }, 'iPad では共有の画面が出ます。「ファイルに保存」や LINE・メールを選べます。'),
        h('button', { class: 'btn big', onclick: () => { close(); window.print(); } }, '印刷する')),
      status,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn big', onclick: close }, '閉じる'))));
  document.body.append(overlay);
}
