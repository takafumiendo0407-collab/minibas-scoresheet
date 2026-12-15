// JPEG の画像を A4 縦のページに並べた PDF を作る（ライブラリを使わない小さな作り）
// pages：[{ jpeg: Uint8Array, w: 画像の幅(px), h: 画像の高さ(px) }]。1枚が1ページ。

export const A4 = { w: 595.28, h: 841.89 }; // ポイント（1/72インチ）
export const MARGIN = 20;

// ページに入れられる画像の縦横比（高さ ÷ 幅）。これより長い画像は、呼ぶ側で分けておく
export const PAGE_RATIO = (A4.h - MARGIN * 2) / (A4.w - MARGIN * 2);

const enc = s => {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
};
const num = v => (Math.round(v * 100) / 100).toString();

export function buildPdf(pages) {
  if (!pages.length) throw new Error('PDF にするページがありません');
  const chunks = [];
  const offsets = [];
  let pos = 0;
  const push = b => { chunks.push(b); pos += b.length; };
  const obj = (n, body) => { offsets[n] = pos; push(enc(`${n} 0 obj\n`)); for (const b of [].concat(body)) push(typeof b === 'string' ? enc(b) : b); push(enc('\nendobj\n')); };

  push(enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  // 1: カタログ、2: ページの一覧、3 から：ページごとに ページ・中身・画像 の3つ
  const pageIds = pages.map((_, i) => 3 + i * 3);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const pageId = pageIds[i], contentId = pageId + 1, imageId = pageId + 2;
    const maxW = A4.w - MARGIN * 2, maxH = A4.h - MARGIN * 2;
    const scale = Math.min(maxW / p.w, maxH / p.h);
    const dw = p.w * scale, dh = p.h * scale;
    const x = (A4.w - dw) / 2, y = A4.h - MARGIN - dh; // 上寄せ・左右中央
    const content = `q ${num(dw)} 0 0 ${num(dh)} ${num(x)} ${num(y)} cm /Im0 Do Q`;
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    obj(contentId, [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream']);
    obj(imageId, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
  });
  const count = 3 + pages.length * 3;
  const xref = pos;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
  push(enc(table + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// 長い画像を、ページに入る高さで分ける位置を決める。breaks：切ってよい位置（上からの px、小さい順）
// 切ってよい位置がページの中にあれば、そこで切る（表やグラフの途中で切らない）。なければページの高さで切る
export function splitPositions(totalH, pageH, breaks = []) {
  const cuts = [];
  let top = 0;
  while (totalH - top > pageH) {
    const limit = top + pageH;
    const ok = breaks.filter(b => b > top + pageH * 0.3 && b <= limit);
    const cut = ok.length ? ok[ok.length - 1] : limit;
    cuts.push([top, cut]);
    top = cut;
  }
  cuts.push([top, totalH]);
  return cuts;
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
