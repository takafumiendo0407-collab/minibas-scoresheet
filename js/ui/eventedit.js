// 記録の修正（振り返りの「記録の一覧」と、試合中のスコアシートで共通に使う）
import { h, toast, ask } from './dom.js';
import { state, setGame } from './app.js';
import { removeUnusedPlayers, playerUsed } from '../model.js';
import { PLAY_TYPES, PLAY_LABELS, SHOT_TYPES, spotFits, replaceEvent, removeEvent, quarterLabel, insertEventAfter, onCourt, playerById, byNumber } from '../model.js';
import { describe, pickShotSpot } from './game.js';

// 最後に直した記録（行が多くても、どこを直したかわかるように色を付ける。画面上だけ、保存しない）
// kind：edit 直した／add 足した／del この下を消した
export let touched = { id: null, kind: null };
export function markTouched(id, kind = 'edit') { touched = { id, kind }; }
export const TOUCHED_LABEL = { edit: '直した', add: '足した', del: 'この下を消した' };
// 記録を消す（消した場所がわかるように、1つ前の記録に印を付ける）
export async function deleteEvent(e) {
  if (!(await ask('この記録を削除しますか？', { ok: '削除', danger: true }))) return;
  const i = state.game.events.findIndex(x => x.id === e.id);
  markTouched(state.game.events[i - 1]?.id ?? null, 'del');
  setGame(removeEvent(state.game, e.id));
}

// ファウルの種類（スコアシートに書く記号）
export const FOUL_TYPES = [['P', 'P（パーソナル）'], ['O', 'P（オフェンス・チャージング）'], ['T', 'T（テクニカル）'], ['U', 'U（アンスポーツマンライク）'], ['D', 'D（ディスクォリファイング）']];

// ファウルの種類を変える。オフェンスファウルにしたときは、ターンオーバーも記録するか聞く
export async function setFoulType(e, foulType) {
  markTouched(e.id);
  let g = replaceEvent(state.game, e.id, { foulType });
  if (foulType === 'O') {
    const i = g.events.findIndex(x => x.id === e.id);
    const next = g.events[i + 1];
    const hasTov = next && next.type === 'TOV' && next.team === e.team && next.playerId === e.playerId;
    if (!hasTov && (await ask('オフェンスファウルは、ボールを失うのでターンオーバーにもなります。同じ選手のターンオーバーも記録しますか？', { ok: '記録する' }))) {
      g = insertEventAfter(g, e.id, { team: e.team, playerId: e.playerId, type: 'TOV' });
      setGame(g);
      return toast('ターンオーバーも記録しました');
    }
  }
  setGame(g);
}

// シュートの位置をコート図で直す（両チーム）
export async function editSpot(e) {
  const p = playerById(state.game, e.playerId);
  const spot = await pickShotSpot(`${e.team === 'own' ? '自' : '相'} #${p?.number} ${PLAY_LABELS[e.type]}`, e.type, { current: e, noneLabel: '位置を消す' });
  if (spot == null) return;
  markTouched(e.id);
  setGame(replaceEvent(state.game, e.id, { zone: spot.zone || null, x: spot.x ?? null, y: spot.y ?? null }));
}

// 種類を2P⇔3Pに変えて、いまの位置が合わなくなったら、位置を消して知らせる
export function changeType(e, type) {
  markTouched(e.id);
  const patch = { type };
  if (SHOT_TYPES.includes(type) && e.x != null && !spotFits(type, e.x, e.y)) {
    Object.assign(patch, { zone: null, x: null, y: null });
    toast('種類に合わない位置だったので、位置を消しました。「位置」から入れ直してください');
  }
  if (type === 'PF' && !e.foulType) patch.foulType = 'P';
  setGame(replaceEvent(state.game, e.id, patch));
}

function chooseNewEvent(game, index, title = null) {
  const anchor = game.events[index];
  return new Promise(resolve => {
    let team = 'own', playerId = null, type = null;
    const box = h('div', { class: 'modal add-modal', role: 'dialog', 'aria-modal': 'true' });
    const overlay = h('div', { class: 'modal-overlay' }, box);
    const close = v => { overlay.remove(); resolve(v); };
    const draw = () => {
      // その時点でコートにいた選手を先に、ほかの選手は後ろに薄く並べる
      const court = onCourt(game, team, index + 1);
      const players = [...game.players[team]].sort(byNumber);
      const ordered = [...players.filter(p => court.includes(p.id)), ...players.filter(p => !court.includes(p.id))];
      if (playerId && !players.some(p => p.id === playerId)) playerId = null;
      box.replaceChildren(
        h('p', {}, h('b', {}, title || `${index + 1}番目「${describe(game, anchor)}」の後ろに足す`), `（${quarterLabel(anchor.q)}）`),
        h('div', { class: 'add-row' },
          h('button', { class: 'chip' + (team === 'own' ? ' on' : ''), onclick: () => { team = 'own'; draw(); } }, '自チーム'),
          h('button', { class: 'chip' + (team === 'opp' ? ' on' : ''), onclick: () => { team = 'opp'; draw(); } }, game.opponent || '相手')),
        h('div', { class: 'muted' }, type === 'PT' ? '選手（ペイントタッチは選ばなくてもよい。選ぶとその選手にも付く）' : '選手（その時コートにいた選手が先頭）'),
        h('div', { class: 'add-players' }, ordered.map(p => h('button', {
          class: 'pick' + (p.id === playerId ? ' on' : '') + (court.includes(p.id) ? '' : ' bench'),
          onclick: () => { playerId = playerId === p.id && type === 'PT' ? null : p.id; draw(); } }, `#${p.number}`))),
        h('div', { class: 'muted' }, '種類'),
        h('div', { class: 'add-types' }, [...PLAY_TYPES, 'PT'].map(t => h('button', {
          class: 'pick' + (t === type ? ' on' : ''), onclick: () => { type = t; draw(); } }, PLAY_LABELS[t]))),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn big', onclick: () => close(null) }, 'やめる'),
          h('button', { class: 'btn big primary', onclick: () => {
            if (type === 'PT') return close({ team, type, ...(playerId ? { playerId } : {}) });
            if (!playerId || !type) return toast('選手と種類を選んでください', 'error');
            close({ team, playerId, type });
          } }, '追加する')));
    };
    draw();
    document.body.append(overlay);
  });
}

// title：選ぶ画面の見出し（スコアシートの「この前に記録を足す」では、前に足す記録の名前を出す）
export async function addEventAfter(index, title = null) {
  const game = state.game;
  const anchor = game.events[index];
  const pick = await chooseNewEvent(game, index, title);
  if (!pick) return;
  let ev = { ...pick, q: anchor.q };
  if (pick.type === 'PF') ev.foulType = 'P';
  // 2P・3P は、続けて位置も入れられる（「場所なしで記録」も可）。相手は「位置：両チーム」のときだけ
  if ((pick.team === 'own' || state.store.getSettings().shotTeams === 'both') && SHOT_TYPES.includes(pick.type)) {
    const p = playerById(game, pick.playerId);
    const spot = await pickShotSpot(`${pick.team === 'own' ? '自' : '相'} #${p?.number} ${PLAY_LABELS[pick.type]}`, pick.type);
    if (!spot) return;
    ev = { ...ev, ...spot };
  }
  const g = insertEventAfter(state.game, anchor.id, ev);
  markTouched(g.events[g.events.findIndex(x => x.id === anchor.id) + 1].id, 'add');
  setGame(g);
  toast(state.game.status === 'live' ? '記録を追加しました' : '記録を追加しました。スプレッドシートへもう一度送ってください');
}


// 出場のなかった相手選手（記録に一度も出てこない選手）をまとめて消すボタン。いなければ出さない
export function removeUnusedOppButton(game) {
  const unused = game.players.opp.filter(p => !playerUsed(game, p.id));
  if (!unused.length) return null;
  return h('button', { class: 'btn', onclick: async () => {
    const nums = unused.map(p => '#' + p.number);
    const list = nums.length > 12 ? nums.slice(0, 12).join(' ') + ` …ほか${nums.length - 12}人` : nums.join(' ');
    if (!(await ask(`出場のなかった相手選手 ${unused.length}人を消しますか？（${list}）。記録に出てくる選手は残ります。`, { ok: `${unused.length}人を消す`, danger: true }))) return;
    const r = removeUnusedPlayers(state.game, 'opp');
    setGame(r.game);
    toast(`出場のなかった相手選手 ${r.removed}人を消しました`);
  } }, `出場のなかった相手選手を消す（${unused.length}人）`);
}
