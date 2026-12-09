// 小さな DOM 組み立て用の関数
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(message, kind = 'info') {
  const t = h('div', { class: 'toast ' + kind }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), 3000);
}

// アプリ画面の中に出す確認（ブラウザ標準の confirm は止められることがあるため使わない）
export function ask(message, { ok = 'はい', cancel = 'キャンセル', danger = false } = {}) {
  return new Promise(resolve => {
    const close = value => { overlay.remove(); resolve(value); };
    const overlay = h('div', { class: 'modal-overlay' },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, message),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn big', onclick: () => close(false) }, cancel),
          h('button', { class: 'btn big ' + (danger ? 'danger-fill' : 'primary'), onclick: () => close(true) }, ok))));
    document.body.append(overlay);
  });
}

// 文字を1つ入れてもらう画面（prompt() の代わり）。キャンセルなら null
export function promptText(message, { value = '', ok = 'OK', cancel = 'キャンセル', note = '' } = {}) {
  return new Promise(resolve => {
    const input = h('input', { type: 'text', value, class: 'modal-input' });
    const close = v => { overlay.remove(); resolve(v); };
    const overlay = h('div', { class: 'modal-overlay' },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, message),
        note ? h('p', { class: 'muted modal-note' }, note) : null,
        input,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn big', onclick: () => close(null) }, cancel),
          h('button', { class: 'btn big primary', onclick: () => close(input.value.trim()) }, ok))));
    document.body.append(overlay);
    input.focus();
  });
}
