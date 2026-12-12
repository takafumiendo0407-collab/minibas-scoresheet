// ハーフコートの図（シュート位置の入力と、振り返りのシュート図に使う）
// 1m = 20px。上がエンドライン（ゴール側）、下がセンターライン。左右は、ゴールに向かって攻める選手から見た向き
// 図にはエリアの番号だけを薄く描き、エリア別の数字は図の外（表）に出す（印と重なって読みにくくなるため）

import { zoneOf } from '../model.js';
import { h } from './dom.js';

export const COURT_W = 300;
export const COURT_H = 280;

function lines() {
  const c = '#9a6b2f';
  return `<rect x="0" y="0" width="300" height="280" fill="#f6ead7" stroke="${c}" stroke-width="2"/>`
    + `<path d="M18 0 V59.8 A135 135 0 0 0 282 59.8 V0" fill="none" stroke="${c}" stroke-width="1.5"/>`
    + `<rect x="101" y="0" width="98" height="116" fill="#ecd2ac" stroke="${c}" stroke-width="1.5"/>`
    + `<path d="M114 116 A36 36 0 0 0 186 116" fill="none" stroke="${c}" stroke-width="1.5"/>`
    + `<path d="M114 280 A36 36 0 0 1 186 280" fill="none" stroke="${c}" stroke-width="1.5"/>`
    // エリア（①〜⑪）の境目（点線）：まん中の縦線、フリースローラインの高さの横線、3Pラインの外の区切り
    + `<path d="M150 0 V166.5 M101 116 H44.7 M199 116 H255.3 M0 59.8 H18 M282 59.8 H300 M101 157.3 V280 M199 157.3 V280"`
    + ` stroke="${c}" stroke-width="1.2" stroke-dasharray="4 4" fill="none"/>`
    + `<line x1="120" y1="24" x2="180" y2="24" stroke="#444" stroke-width="3"/>`
    + `<circle cx="150" cy="31.5" r="6" fill="none" stroke="#d9480f" stroke-width="2"/>`
    // エリアの番号（印より奥に、薄く小さく描く）
    + Object.entries(ZONE_NUM_POS).map(([n, [x, y]]) =>
      `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-size="13" fill="#9a6b2f" fill-opacity="0.75">${n}</text>`).join('');
}

// エリアの番号を置く場所（px）
export const ZONE_NUM_POS = {
  '①': [150, 200], '②': [24, 150], '③': [9, 30], '④': [291, 30], '⑤': [276, 150],
  '⑥': [205, 140], '⑦': [95, 140], '⑧': [178, 85], '⑨': [122, 85], '⑩': [240, 62], '⑪': [60, 62],
};

// エリアの形（ヒートマップの色分けに使う。境目は lines() の点線と同じ）
export const ZONE_PATHS = {
  z1: 'M101 157.3 A135 135 0 0 0 199 157.3 V280 H101 Z',
  z2: 'M0 59.8 H18 A135 135 0 0 0 101 157.3 V280 H0 Z',
  z3: 'M0 0 H18 V59.8 H0 Z',
  z4: 'M282 0 H300 V59.8 H282 Z',
  z5: 'M300 59.8 H282 A135 135 0 0 1 199 157.3 V280 H300 Z',
  z6: 'M255.3 116 A135 135 0 0 1 150 166.5 V116 Z',
  z7: 'M44.7 116 A135 135 0 0 0 150 166.5 V116 Z',
  z8: 'M150 0 H199 V116 H150 Z',
  z9: 'M101 0 H150 V116 H101 Z',
  z10: 'M282 0 V59.8 A135 135 0 0 1 255.3 116 H199 V0 Z',
  z11: 'M18 0 V59.8 A135 135 0 0 0 44.7 116 H101 V0 Z',
};

// エリア別の成功率で、成功/試投 と % を書く場所（px。札の中心）
const ZONE_LABEL_POS = {
  z1: [150, 228], z2: [42, 215], z3: [22, 22], z4: [278, 22], z5: [258, 215],
  z6: [196, 140], z7: [104, 140], z8: [175, 80], z9: [125, 80], z10: [236, 62], z11: [64, 62],
};

// 成功率（0〜1）→ 色。クリーム → オレンジ → 深い赤 の1色系（濃いほどよく入る）
const FG_STOPS = [[0, [255, 244, 224]], [0.3, [251, 201, 138]], [0.5, [245, 158, 76]], [0.7, [232, 96, 44]], [1, [179, 32, 42]]];
export function fgColor(rate) {
  const r = Math.min(1, Math.max(0, rate));
  for (let i = 1; i < FG_STOPS.length; i++) {
    const [p1, c1] = FG_STOPS[i], [p0, c0] = FG_STOPS[i - 1];
    if (r <= p1) {
      const t = (r - p0) / (p1 - p0);
      const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
      return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    }
  }
  return '#b3202a';
}
// 凡例の帯（0〜100% を10%きざみ）
export const FG_LEGEND = Array.from({ length: 11 }, (_, i) => [i * 10, fgColor(i / 10)]);

// コートの線だけ（色を塗った上に重ねる）。dark は暗いコート用
function courtLines(color, width = 1.6) {
  return `<rect x="0" y="0" width="300" height="280" fill="none" stroke="${color}" stroke-width="${width + 0.6}"/>`
    + `<path d="M18 0 V59.8 A135 135 0 0 0 282 59.8 V0" fill="none" stroke="${color}" stroke-width="${width}"/>`
    + `<rect x="101" y="0" width="98" height="116" fill="none" stroke="${color}" stroke-width="${width}"/>`
    + `<path d="M114 116 A36 36 0 0 0 186 116" fill="none" stroke="${color}" stroke-width="${width}"/>`
    + `<path d="M114 280 A36 36 0 0 1 186 280" fill="none" stroke="${color}" stroke-width="${width}"/>`
    + `<line x1="120" y1="24" x2="180" y2="24" stroke="${color}" stroke-width="3"/>`
    + `<circle cx="150" cy="31.5" r="6" fill="none" stroke="${color}" stroke-width="2"/>`;
}

// エリア別の成功率（chart：stats.shotChart の結果）。白いコートにエリアを塗り、札に 成功/試投 と % を出す
export function zoneMapSvg(chart) {
  let body = '<rect x="0" y="0" width="300" height="280" fill="#fff"/>';
  for (const [z, d] of Object.entries(ZONE_PATHS)) {
    const { m, a } = chart.zones[z];
    if (a) body += `<path d="${d}" fill="${fgColor(m / a)}"/>`;
  }
  body += courtLines('#4b4b4b', 1.4)
    + '<path d="M150 0 V166.5 M101 116 H44.7 M199 116 H255.3 M0 59.8 H18 M282 59.8 H300 M101 157.3 V280 M199 157.3 V280" stroke="#4b4b4b" stroke-width="0.8" stroke-dasharray="3 3" fill="none"/>';
  for (const [z, [x, y]] of Object.entries(ZONE_LABEL_POS)) {
    const { m, a } = chart.zones[z];
    if (!a) continue;   // 試投のないエリアは札を出さない
    const pctText = (Math.round((m / a) * 1000) / 10).toFixed(1) + '%';
    body += `<g class="zl"><rect x="${x - 21}" y="${y - 14}" width="42" height="28" rx="4" fill="#3f3f3f" fill-opacity="0.72"/>`
      + `<text x="${x}" y="${y - 4}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="bold" fill="#fff">${m}/${a}</text>`
      + `<text x="${x}" y="${y + 7}" text-anchor="middle" dominant-baseline="middle" font-size="8.5" fill="#fff">${pctText}</text></g>`;
  }
  return `<svg class="court-svg" viewBox="0 0 ${COURT_W} ${COURT_H}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

// 打った場所のヒートマップ用：暗いコートの線と、成功○・失敗× の小さな印（下にキャンバスの色を敷く）
export function densityOverlaySvg(points) {
  let body = courtLines('rgba(255,255,255,0.75)', 1.4);
  for (const p of points) {
    const x = (p.x * COURT_W).toFixed(1), y = (p.y * COURT_H).toFixed(1);
    body += p.made
      ? `<circle cx="${x}" cy="${y}" r="3.2" fill="none" stroke="#fff" stroke-opacity="0.8" stroke-width="1.2"/>`
      : `<g stroke="#fff" stroke-opacity="0.65" stroke-width="1.2"><line x1="${x - 3}" y1="${y - 3}" x2="${+x + 3}" y2="${+y + 3}"/><line x1="${+x + 3}" y1="${y - 3}" x2="${x - 3}" y2="${+y + 3}"/></g>`;
  }
  return `<svg class="court-svg" viewBox="0 0 ${COURT_W} ${COURT_H}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

// 打った場所の密度を、緑 → 黄 → 赤 の光で描く（多く打った場所ほど赤い）
export function drawDensity(canvas, points) {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1e2a33';
  ctx.fillRect(0, 0, W, H);
  if (!points.length) return;
  // 1) 透明なキャンバスに、点ごとにぼかした円を重ねて「濃さ」をためる
  const acc = document.createElement('canvas');
  acc.width = W; acc.height = H;
  const a = acc.getContext('2d');
  const r = W * 0.11;
  for (const p of points) {
    const x = p.x * W, y = p.y * H;
    const g = a.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    a.fillStyle = g;
    a.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 2) たまった濃さを色に置きかえる
  const pal = document.createElement('canvas');
  pal.width = 256; pal.height = 1;
  const pc = pal.getContext('2d');
  const lg = pc.createLinearGradient(0, 0, 256, 0);
  lg.addColorStop(0, '#16a34a'); lg.addColorStop(0.45, '#84cc16'); lg.addColorStop(0.7, '#facc15'); lg.addColorStop(0.85, '#f97316'); lg.addColorStop(1, '#dc2626');
  pc.fillStyle = lg; pc.fillRect(0, 0, 256, 1);
  const colors = pc.getImageData(0, 0, 256, 1).data;
  const img = a.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i + 3];
    if (!v) continue;
    const k = v * 4;
    d[i] = colors[k]; d[i + 1] = colors[k + 1]; d[i + 2] = colors[k + 2];
    d[i + 3] = Math.min(235, v * 1.6);
  }
  a.putImageData(img, 0, 0);
  ctx.drawImage(acc, 0, 0);
}

// コート図を押した場所 → { zone, x, y }（x, y は 0〜1、小数3けた）
export function spotFromClick(ev) {
  const r = ev.currentTarget.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
  const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
  const round = n => Math.round(n * 1000) / 1000;
  return { zone: zoneOf(x, y), x: round(x), y: round(y) };
}

// points：[{x, y, made, current}]（x, y は 0〜1。current は今入力中のシュートで、輪で囲む）
// type（P2M など）を渡すと、そのシュートでは押せない側を灰色にする（2P は外側、3P は内側）
const INSIDE_3P = 'M18 0 V59.8 A135 135 0 0 0 282 59.8 V0 Z';
export function courtSvg({ points = [], type = null } = {}) {
  let body = lines();
  if (type === 'P3M' || type === 'P3X') body += `<path d="${INSIDE_3P}" fill="#6b7280" fill-opacity="0.45"/>`;
  else if (type === 'P2M' || type === 'P2X') body += `<path d="M0 0 H300 V280 H0 Z ${INSIDE_3P}" fill-rule="evenodd" fill="#6b7280" fill-opacity="0.45"/>`;
  for (const p of points) {
    const x = Number(p.x) * COURT_W, y = Number(p.y) * COURT_H;
    const f = n => n.toFixed(1);
    if (p.current) body += `<circle cx="${f(x)}" cy="${f(y)}" r="11" fill="none" stroke="#1d4ed8" stroke-width="2.5"/>`;
    body += p.made
      ? `<circle cx="${f(x)}" cy="${f(y)}" r="6" fill="#0f766e" stroke="#fff" stroke-width="1.2"/>`
      : `<g stroke="#b91c1c" stroke-width="2.5" stroke-linecap="round"><line x1="${f(x - 5)}" y1="${f(y - 5)}" x2="${f(x + 5)}" y2="${f(y + 5)}"/><line x1="${f(x + 5)}" y1="${f(y - 5)}" x2="${f(x - 5)}" y2="${f(y + 5)}"/></g>`;
  }
  return `<svg class="court-svg" viewBox="0 0 ${COURT_W} ${COURT_H}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

// ヒートマップ（打った場所の多さ）の図と凡例。シュート図の隣に並べて使う
export function heatPanel(points, title = 'ヒートマップ（打った場所）') {
  const canvas = h('canvas', { width: 600, height: 560 });
  drawDensity(canvas, points);
  const lines = h('div', { class: 'heat-lines' });
  lines.innerHTML = densityOverlaySvg(points);
  return h('div', { class: 'shot-pane' },
    title ? h('h3', {}, title) : null,
    h('div', { class: 'heat-court dark' }, canvas, lines),
    h('div', { class: 'dens-legend' }, h('span', {}, '少ない'), h('b'), h('span', {}, '多い'), h('span', { class: 'muted' }, '　○成功　×失敗')));
}

// エリア別の成功率の図と凡例
export function zonePanel(chart, title = 'エリア別の成功率') {
  const court = h('div', { class: 'heat-court' });
  court.innerHTML = zoneMapSvg(chart);
  return h('div', { class: 'shot-pane' },
    title ? h('h3', {}, title) : null,
    court,
    h('div', { class: 'fg-legend' }, FG_LEGEND.map(([v, color]) => h('span', { style: { background: color } }, h('i', {}, v))), h('em', {}, '100 (%)')));
}
