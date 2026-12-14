// 画面の切り替えと全体の状態
import { createStore } from '../store.js';
import { stamp, deviceId } from '../handoff.js';

export const state = {
  store: createStore(),
  game: null,
  screen: 'home',
  params: {},
};

const screens = {};
let root = null;

export function registerScreen(name, render) {
  screens[name] = render;
}

export function mount(el) {
  root = el;
  // 画面側で「表示しない部分」に null を渡せるよう、null や false は無視する
  const append = Element.prototype.append;
  root.append = (...children) => append.apply(root, children.flat(Infinity).filter(c => c != null && c !== false));
}

export function render() {
  if (!root) return;
  const fn = screens[state.screen];
  root.replaceChildren();
  root.className = 'screen-' + state.screen;
  if (fn) fn(root, state.params);
}

export function showScreen(name, params = {}) {
  state.screen = name;
  state.params = params;
  window.scrollTo(0, 0);
  render();
}

// 試合を変更するときは必ずここを通す（1タップごとに端末へ保存）
// 変更のたびに版（rev）を1つ上げ、この端末で変えたことを書く（引き継いだあと、どちらが新しいかを比べるため）
export function setGame(game, { rerender = true } = {}) {
  game = stamp(game, deviceId());
  state.game = game;
  const saved = state.store.saveGame(game);
  showSaveError(!saved);
  if (rerender) render();
}

function showSaveError(on) {
  let bar = document.getElementById('save-error');
  if (on && !bar) {
    bar = document.createElement('div');
    bar.id = 'save-error';
    bar.textContent = 'この iPad に保存できませんでした。容量不足かプライベートブラウズの可能性があります。送信済みの古い試合を削除してください。';
    document.body.prepend(bar);
  } else if (!on && bar) {
    bar.remove();
  }
}

export function openGame(id) {
  const g = state.store.getGame(id);
  if (!g) return;
  state.store.focusGame(g); // 別のチーム・シーズンの試合なら、そちらに切り替える
  state.game = g;
  if (g.status === 'live') state.store.setCurrentGameId(g.id);
  return g;
}
