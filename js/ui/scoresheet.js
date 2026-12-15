// スコアシート（A4 縦1枚。振り返り用で公式記録ではない）
// ミニバス版（U12 のスコアシートの並び）と一般用（U15・U18 以上の並び）を切り替えられる。
// 書き方は JBA の TO マニュアル ハンドブック（2026年版）に合わせる：
//   色：第1・3Q は赤、第2・4Q と延長は濃色（黒）
//   ランニングスコア：外側の枠に背番号。2点は点数に対角線、3点はさらに背番号を○、フリースローは点数に塗りつぶした丸。
//   各Q・延長の終わり：最後の得点を太い○、点数と背番号の下に太線。試合終了：太い○と2本線、残りの欄に斜線。
//   ファウル：記号（P/T/U/D）の右下にフリースローの本数。第2Q後に使った枠と未使用の枠の間に太線。試合後は未使用の枠に横線。
import { h, ask, toast, promptText } from './dom.js';
import { state, showScreen, setGame, render } from './app.js';
import { openExportMenu, safeName } from './export.js';
import { quarterLabel, currentQuarter, byNumber, PLAY_TYPES, PLAY_LABELS, SHOT_TYPES, ZONE_LABELS, replaceEvent, removeEvent,
  swapUniform, addPlayer, removePlayer, playerUsed, replacePlayer,
  onCourt, changeLineup, changeSub, offCourtPlays, swapCourtInQuarter } from '../model.js';
import { describe } from './game.js';
import { FOUL_TYPES, addEventAfter, editSpot, changeType, setFoulType, removeUnusedOppButton , touched } from './eventedit.js';
import {
  runningScore, quarterScores, score, participation, quarterParticipation, foulMarks, disqualifiedAfter,
  timeoutEvents, periodEnded,
} from '../stats.js';

const ROWS = 40; // ランニングスコア1列の行数

const red = q => q === 1 || q === 3; // 第1・3Q は赤、第2・4Q と延長は濃色
const qcls = q => (red(q) ? 'q-red' : 'q-dark');
const circled = ['①', '②', '③', '④'];

// ユニホームの淡いほうがチームA（上側）、濃いほうがチームB（下側）
function sides(game, ownName) {
  const info = game.info || {};
  const own = { team: 'own', name: ownName, coach: info.ownCoach, assistant: info.ownAssistant };
  const opp = { team: 'opp', name: game.opponent || '相手', coach: info.oppCoach, assistant: info.oppAssistant };
  const dark = info.darkColor || '';
  return info.uniform === 'dark'
    ? { A: { ...opp, color: '白' }, B: { ...own, color: dark } }
    : { A: { ...own, color: '白' }, B: { ...opp, color: dark } };
}

// 出場時限の印のもとになった記録（そのQのメンバー決定か、入った交代）。押すとそこを直せる
function partEventId(game, team, pid, q) {
  const lu = game.events.find(e => e.team === team && e.type === 'LINEUP' && e.q === q && e.players.includes(pid));
  if (lu) return lu.id;
  return game.events.find(e => e.team === team && e.type === 'SUB' && e.q === q && e.inId === pid)?.id ?? null;
}

// チームファウルの数（延長は第4Qに続けて数える）
function teamFoulCount(game, team, q) {
  return game.events.filter(e => e.type === 'PF' && e.team === team && (q < 4 ? e.q === q : e.q >= 4)).length;
}

// 個人ファウルの5つの枠
function foulCells(game, list = [], hasPlayer = true) {
  const gd = disqualifiedAfter(list);
  const firstHalf = list.filter(f => f.q <= 2).length;
  const half = periodEnded(game, 2) && hasPlayer ? firstHalf : -1;
  const over = game.status === 'final' && hasPlayer;
  return Array.from({ length: 5 }, (_, i) => {
    const f = list[i];
    const cls = ['foul'];
    if (i === half) cls.push('half');
    let body = '';
    if (f) {
      cls.push(qcls(f.q));
      body = [f.type, f.ft ? h('sub', {}, f.ft) : null];
    } else if (gd >= 0 && i === gd + 1) {
      cls.push(qcls(list[gd].q));
      body = 'GD';
    } else if (over) {
      cls.push('unused-1');
    }
    return h('td', { class: cls.join(' '), 'data-ev': f ? f.id : null }, body);
  });
}

// コーチのファウルの枠。コーチのファウルは記録しないので、試合が終わったらすべて未使用として横線
function coachFoulCells(game) {
  return Array.from({ length: 5 }, () => h('td', { class: 'foul' + (game.status === 'final' ? ' unused-1' : '') }));
}

// ランニングスコア
function runningBlock(game, S, blocksMin) {
  const rs = runningScore(game);
  const blocks = Math.max(blocksMin, Math.ceil(Math.max(0, ...rs.map(r => r.total)) / ROWS));
  const final = game.status === 'final';
  const marks = { own: {}, opp: {} };
  const lastOfQ = { own: {}, opp: {} };
  for (const r of rs) {
    marks[r.team][r.total] = r;
    lastOfQ[r.team][r.q] = r.total;
  }
  const s = score(game);
  const qEnds = { own: new Set(), opp: new Set() };
  for (const t of ['own', 'opp']) {
    for (const [q, n] of Object.entries(lastOfQ[t])) if (periodEnded(game, Number(q))) qEnds[t].add(n);
    if (final) qEnds[t].delete(s[t]);
  }
  const endCls = (team, n) => (final && n === s[team] && n > 0 ? 'gend' : qEnds[team].has(n) ? 'qend' : '');
  // 試合終了後：最終得点の次の行から、その列の一番下まで、2つの枠をまたぐ1本の斜線を引く（あとで drawEndLines が描く）
  const voidMark = (team, n, side) => {
    if (!final) return {};
    const start = s[team] + 1;
    const lastOfBlock = Math.ceil(start / ROWS) * ROWS;
    if (side === 'left' && n === start) return { 'data-vs': team };
    if (side === 'right' && n === lastOfBlock) return { 'data-ve': team };
    return {};
  };
  const scoreCell = (team, n, side) => {
    const m = marks[team][n];
    const cls = ['sc', m ? qcls(m.q) : '', m && m.points >= 2 ? 'fg' : '', m && m.points === 1 ? 'ft' : '', endCls(team, n)].join(' ');
    return h('td', { class: cls, 'data-ev': m ? m.id : null, ...voidMark(team, n, side) }, h('span', {}, n));
  };
  const noCell = (team, n, side) => {
    const m = marks[team][n];
    const cls = ['pn', m ? qcls(m.q) : '', m && m.points === 3 ? 'three' : '', endCls(team, n)].join(' ');
    return h('td', { class: cls, 'data-ev': m ? m.id : null, ...voidMark(team, n, side) }, m && m.number != null ? h('span', {}, m.number) : '');
  };
  const A = S.A.team, B = S.B.team;
  return h('div', { class: 'os-running' },
    h('div', { class: 'lbl center' }, 'ランニング スコア', h('small', {}, '  RUNNING SCORE')),
    h('div', { class: 'rs-wrap', style: `grid-template-columns: repeat(${blocks}, 1fr)` },
      Array.from({ length: blocks }, (_, b) => h('div', { class: 'rs-block' }, h('table', { class: 'rs4' },
        h('thead', {}, h('tr', {}, h('th', { colspan: 2 }, 'A'), h('th', { colspan: 2, class: 'shade' }, 'B'))),
        h('tbody', {}, Array.from({ length: ROWS }, (_, i) => {
          const n = b * ROWS + i + 1;
          return h('tr', {}, noCell(A, n, 'left'), scoreCell(A, n, 'right'), scoreCell(B, n, 'left'), noCell(B, n, 'right'));
        })))))));
}

// 試合終了後の斜線を、ランニングスコアの列ごとに SVG で重ねる（位置は割合で持つので印刷でもずれない）
function drawEndLines(sheet) {
  const NS = 'http://www.w3.org/2000/svg';
  for (const block of sheet.querySelectorAll('.rs-block')) {
    const box = block.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'rs-endlines');
    for (const startCell of block.querySelectorAll('[data-vs]')) {
      const endCell = block.querySelector(`[data-ve="${startCell.dataset.vs}"]`);
      if (!endCell) continue;
      const a = startCell.getBoundingClientRect(), b = endCell.getBoundingClientRect();
      const line = document.createElementNS(NS, 'line');
      const pct = (v, base, size) => (((v - base) / size) * 100).toFixed(3) + '%';
      line.setAttribute('x1', pct(a.left, box.left, box.width));
      line.setAttribute('y1', pct(a.top, box.top, box.height));
      line.setAttribute('x2', pct(b.right, box.left, box.width));
      line.setAttribute('y2', pct(b.bottom, box.top, box.height));
      svg.append(line);
    }
    if (svg.childNodes.length) block.append(svg);
  }
}

// 印刷用の写し：画面と同じ形（幅780px）のまま、SVG の中に入れて紙の幅に合わせて縮める。
// そのまま印刷すると、紙の幅（iPad では画面より狭い）に押しつぶされて列が細くなり、ランニングスコアの線もずれるため
export function printCopy(sheet) {
  const NS = 'http://www.w3.org/2000/svg';
  const w = Math.ceil(sheet.offsetWidth), ht = Math.ceil(sheet.offsetHeight);
  if (!w || !ht) return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'print-sheet');
  svg.setAttribute('viewBox', `0 0 ${w} ${ht}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMin meet');
  const fo = document.createElementNS(NS, 'foreignObject');
  fo.setAttribute('x', '0');
  fo.setAttribute('y', '0');
  fo.setAttribute('width', String(w));
  fo.setAttribute('height', String(ht));
  const clone = sheet.cloneNode(true);
  clone.classList.remove('editable');
  clone.querySelectorAll('.ev-hit').forEach(el => el.classList.remove('ev-hit'));
  clone.style.width = w + 'px';
  clone.style.margin = '0';
  fo.append(clone);
  svg.append(fo);
  return svg;
}

const winnerOf = (game, S) => {
  const s = score(game);
  if (game.status !== 'final' || s.own === s.opp) return '';
  return s[S.A.team] > s[S.B.team] ? S.A.name : S.B.name;
};

/* ---------------- ミニバス版 ---------------- */

function miniTeam(game, side, letter) {
  const team = side.team;
  const players = [...game.players[team]].sort(byNumber);
  const qp = quarterParticipation(game, team);
  const fouls = foulMarks(game, team);
  const to = timeoutEvents(game)[team];

  // タイムアウト：各Qと延長に1回。取った枠に×、取らなかったQの枠には2本の横線
  const toBox = q => {
    const list = q === 5 ? to.filter(x => x.q >= 5) : to.filter(x => x.q === q);
    if (list.length) return h('td', { class: 'to ' + qcls(list[0].q), 'data-ev': list.at(-1).id }, list.length > 1 ? `×${list.length}` : '×');
    const ended = q === 5 ? game.status === 'final' : periodEnded(game, q);
    return h('td', { class: 'to ' + (ended ? 'unused-h' : '') });
  };

  const nRows = Math.max(15, players.length);
  const rows = Array.from({ length: nRows }, (_, i) => {
    const p = players[i];
    const marks = p ? qp[p.id] || {} : {};
    return h('tr', {},
      h('td', { class: 'idx' }, i + 1),
      [0, 1, 2].map(() => h('td', { class: 'lic' })),
      h('td', { class: 'pname', 'data-pl': `${team}:${p ? p.id : ''}` }, p ? p.name || '' : ''),
      h('td', { class: 'pno', 'data-pl': `${team}:${p ? p.id : ''}` }, p ? p.number : ''),
      [1, 2, 3, 4].map(q => h('td', { class: 'qp ' + (marks[q] ? qcls(q) : ''), 'data-ev': marks[q] ? partEventId(game, team, p.id, q) : null,
        'data-pl': p && !marks[q] ? `${team}:${p.id}:${q}` : null },
        marks[q] === 'start' ? '／' : marks[q] === 'in' ? '＼' : '')),
      foulCells(game, p ? fouls[p.id] : [], !!p));
  });
  const coachRow = (label, name) => h('tr', { class: 'coach' },
    h('td', { colspan: 1, class: 'clabel' }, label), [0, 1, 2].map(() => h('td', { class: 'lic' })),
    h('td', { colspan: 6, class: 'pname' }, name || ''), coachFoulCells(game));

  return h('section', { class: 'ms-team' },
    h('table', { class: 'ms-team-head' }, h('tbody', {},
      h('tr', {},
        h('td', { rowspan: 2, class: 'tname' },
          h('div', {}, `チーム${letter}：`, h('small', {}, ` Team ${letter}`)),
          h('div', { class: 'tname-row' }, h('span', { class: 'os-team-name' }, side.name), h('span', { class: 'ucolor' }, `（${side.color || '　　'}）`))),
        h('th', { colspan: 5 }, 'タイムアウト')),
      h('tr', {}, ['①', '②', '③', '④', 'OT'].map(t => h('th', { class: 'to-h' }, t))),
      h('tr', {}, h('td', { class: 'tname-pad' }), [1, 2, 3, 4, 5].map(toBox)))),
    h('table', { class: 'os-players ms-players' },
      h('thead', {},
        h('tr', {},
          h('th', { rowspan: 2, class: 'idx' }, 'No.'), h('th', { rowspan: 2, colspan: 3, class: 'lic-h' }, 'ライセンス', h('br'), 'No.'),
          h('th', { rowspan: 2, class: 'pname-h' }, '選手氏名', h('br'), h('small', {}, 'Players')),
          h('th', { rowspan: 2, class: 'pno' }, 'No.'),
          h('th', { colspan: 4 }, '出 場 時 限'), h('th', { colspan: 5 }, 'フ ァ ウ ル')),
        h('tr', {}, circled.map(c => h('th', { class: 'qp' }, c)), [1, 2, 3, 4, 5].map(n => h('th', { class: 'foul' }, n)))),
      h('tbody', {}, rows, coachRow('コーチ：', side.coach), coachRow('A.コーチ：', side.assistant))));
}

// チームファウル：各Q 1〜4 の数字を×で消す。終わったQの使わなかった枠には2本の縦線
function miniTeamFouls(game, team) {
  const pair = (q1, q2) => {
    const n1 = teamFoulCount(game, team, q1), n2 = teamFoulCount(game, team, q2);
    const cell = (q, n, k) => {
      const cls = k <= n ? 'x ' + qcls(q) : periodEnded(game, q) ? 'unused-v' : '';
      return h('td', { class: 'tfc ' + cls }, k);
    };
    return h('table', { class: 'ms-tf-q' },
      h('thead', {}, h('tr', {}, h('th', {}, `${q1}Q`), h('th', {}, `${q2}Q`))),
      h('tbody', {}, [1, 2, 3, 4].map(k => h('tr', {}, cell(q1, n1, k), cell(q2, n2, k)))));
  };
  return h('div', { class: 'ms-tf' },
    h('div', { class: 'ms-tf-title' }, 'チーム', h('br'), 'ファウル'),
    pair(1, 2), pair(3, 4));
}

function miniScoreBox(game, S) {
  const qs = quarterScores(game);
  const s = score(game);
  const A = S.A.team, B = S.B.team;
  const final = game.status === 'final';
  const line = q => (periodEnded(game, q) && qs[A][q - 1] != null ? `${qs[A][q - 1]} － ${qs[B][q - 1]}` : '－');
  const otA = qs[A].slice(4).reduce((a, b) => a + b, 0), otB = qs[B].slice(4).reduce((a, b) => a + b, 0);
  const hasOT = qs[A].length > 4;
  return h('div', { class: 'ms-score' },
    h('div', { class: 'ms-score-label' }, 'スコア', h('br'), h('small', {}, 'Score')),
    h('div', { class: 'ms-score-team' }, h('div', {}, 'チームA'), h('div', { class: 'ms-final' }, final ? s[A] : '')),
    h('div', { class: 'ms-score-lines' },
      [1, 2, 3, 4].map(q => h('div', { class: qcls(q) }, line(q))),
      h('div', { class: 'q-dark' }, hasOT && (final || periodEnded(game, qs[A].length)) ? `${otA} － ${otB}` : '－'),
      h('div', { class: 'ot-label' }, '（延長）')),
    h('div', { class: 'ms-score-team' }, h('div', {}, 'チームB'), h('div', { class: 'ms-final' }, final ? s[B] : '')));
}

function miniSheet(game, S) {
  const info = game.info || {};
  const umpires = [info.umpire1, info.umpire2].filter(Boolean).join('・');
  const off = (label, value = '') => h('div', { class: 'ms-off' }, h('div', { class: 'ms-off-label' }, label), h('div', { class: 'ms-off-val' }, value));
  return h('div', { class: 'os-sheet ms-sheet' },
    h('div', { class: 'os-title' }, h('span', {}, 'MINI-BASKETBALL  SCORESHEET'), h('small', {}, '振り返り用（公式記録ではありません）')),
    h('table', { class: 'ms-head' }, h('tbody', {},
      h('tr', {},
        h('th', { rowspan: 2, class: 'w-label' }, '大会名'), h('td', { rowspan: 2, class: 'val big' }, game.tournament || ''),
        h('th', { class: 'w-label' }, '日付'), h('td', { class: 'val' }, game.date || ''),
        h('th', { class: 'w-label' }, '時間'), h('td', { class: 'val' }, info.startTime || '')),
      h('tr', {},
        h('th', {}, '会場'), h('td', { class: 'val' }, game.venue || ''),
        h('th', {}, 'Game', h('br'), 'No.'), h('td', { class: 'val' }, info.gameNo || '')))),
    h('div', { class: 'ms-band' },
      miniScoreBox(game, S),
      h('div', { class: 'ms-offs' },
        off('クルーチーフ', info.crewChief), off('アンパイア', umpires),
        off('スコアラー'), off('タイマー'),
        off('A・スコアラー'), off('ショットクロックオペレーター'))),
    h('div', { class: 'ms-body' },
      h('div', { class: 'ms-left' },
        h('div', { class: 'ms-teamrow' }, miniTeam(game, S.A, 'A'), miniTeamFouls(game, S.A.team)),
        h('div', { class: 'ms-teamrow' }, miniTeam(game, S.B, 'B'), miniTeamFouls(game, S.B.team))),
      h('div', { class: 'ms-right' },
        runningBlock(game, S, 3),
        h('table', { class: 'ms-result' }, h('tbody', {},
          h('tr', {}, h('th', {}, '勝利チーム'), h('td', {}, winnerOf(game, S))),
          h('tr', {}, h('th', {}, '試合終了時間'), h('td', {}, info.endTime || '')))))),
    h('div', { class: 'os-foot' },
      '書き方（U12 TOマニュアルに準拠）：第1・3Qは赤、第2・4Qと延長は黒。出場時限はQの最初から出た選手に／、途中から出た選手に＼。' +
      'ファウルの右下の数字はフリースローの本数。タイムアウトは時計を記録しないため×で示します。相手チームの選手名は記録しません。'));
}

/* ---------------- 一般用 ---------------- */

function generalTeam(game, side, letter) {
  const team = side.team;
  const players = [...game.players[team]].sort(byNumber);
  const part = participation(game, team);
  const fouls = foulMarks(game, team);
  const to = timeoutEvents(game)[team];

  // タイムアウト：前半2つ、後半3つ、延長3つ。取った枠に×。使わなかった枠は2本の横線
  const toBoxes = (list, n, ended) => Array.from({ length: n }, (_, i) =>
    h('span', { class: 'box ' + (list[i] ? qcls(list[i].q) : ended ? 'unused-h' : ''), 'data-ev': list[i] ? list[i].id : null }, list[i] ? '×' : ''));
  const final = game.status === 'final';
  const toFirst = to.filter(e => e.q <= 2), toSecond = to.filter(e => e.q === 3 || e.q === 4), toOT = to.filter(e => e.q >= 5);

  // チームファウル：各Q 1〜4 の数字を×で消す。使わなかった枠には2本の横線
  const tf = q => {
    const n = teamFoulCount(game, team, q);
    return h('span', { class: 'tf-q' },
      h('span', { class: 'tf-label' }, circled[q - 1]),
      [1, 2, 3, 4].map(k => h('span', { class: 'box num ' + (k <= n ? 'x ' + qcls(q) : periodEnded(game, q) ? 'unused-h' : '') }, k)));
  };

  const rows = Array.from({ length: Math.max(18, players.length) }, (_, i) => {
    const p = players[i];
    const m = p ? part[p.id] : null;
    // スターターは×に赤い○、途中から出た選手はそのQの色で×
    const pin = !m ? '' : m.kind === 'starter' ? h('span', { class: 'starter' }, '×') : h('span', { class: qcls(m.q) }, '×');
    return h('tr', {},
      h('td', { class: 'idx' }, i + 1),
      h('td', { class: 'lic' }),
      h('td', { class: 'pname', 'data-pl': `${team}:${p ? p.id : ''}` }, p ? p.name || '' : ''),
      h('td', { class: 'pno', 'data-pl': `${team}:${p ? p.id : ''}` }, p ? p.number : ''),
      h('td', { class: 'pin', 'data-ev': m ? partEventId(game, team, p.id, m.q) : null }, pin),
      foulCells(game, p ? fouls[p.id] : [], !!p));
  });

  return h('section', { class: 'os-team' },
    h('div', { class: 'os-team-head' }, h('b', {}, `チーム${letter}`), h('small', {}, `Team ${letter}`), h('span', { class: 'os-team-name' }, side.name)),
    h('div', { class: 'os-team-top' },
      h('div', { class: 'os-to' },
        h('div', { class: 'lbl' }, 'タイムアウト', h('small', {}, ' Time-outs')),
        h('div', { class: 'to-row' }, toBoxes(toFirst, 2, periodEnded(game, 2))),
        h('div', { class: 'to-row' }, toBoxes(toSecond, 3, final)),
        h('div', { class: 'to-row ot' }, h('small', {}, 'OT'), toBoxes(toOT, 3, final))),
      h('div', { class: 'os-tf' },
        h('div', { class: 'lbl' }, 'チームファウル', h('small', {}, ' Team fouls')),
        h('div', {}, h('small', {}, 'クォーター '), tf(1), tf(2)),
        h('div', {}, h('small', {}, 'クォーター '), tf(3), tf(4)))),
    h('table', { class: 'os-players' },
      h('thead', {}, h('tr', {},
        h('th', { class: 'idx' }, 'No.'), h('th', { class: 'lic' }, 'Licence', h('br'), 'No.'), h('th', { class: 'pname' }, '選手氏名', h('small', {}, ' Players')),
        h('th', { class: 'pno' }, 'No.'), h('th', { class: 'pin' }, 'Player', h('br'), 'in'),
        h('th', { colspan: 5 }, 'ファウル', h('small', {}, ' Fouls'), h('div', { class: 'foul-nums' }, [1, 2, 3, 4, 5].map(n => h('span', {}, n)))))),
      h('tbody', {}, rows,
        h('tr', { class: 'coach' }, h('td', { colspan: 2 }, 'コーチ'), h('td', { colspan: 3, class: 'pname' }, side.coach || ''), coachFoulCells(game)),
        h('tr', { class: 'coach' }, h('td', { colspan: 2 }, 'A.コーチ'), h('td', { colspan: 3, class: 'pname' }, side.assistant || ''), coachFoulCells(game)))));
}

function generalScore(game, S) {
  const qs = quarterScores(game);
  const s = score(game);
  const A = S.A.team, B = S.B.team;
  const final = game.status === 'final';
  const v = (t, i) => (periodEnded(game, i + 1) ? qs[t][i] ?? '' : '');
  const qRow = (label, en, i) => h('tr', {},
    h('th', {}, label, h('br'), h('small', {}, en)),
    h('td', { class: 'ab' }, 'A'), h('td', { class: 'val ' + qcls(i + 1) }, v(A, i)),
    h('td', { class: 'ab' }, 'B'), h('td', { class: 'val ' + qcls(i + 1) }, v(B, i)));
  // 延長は何回でも合計。延長が無かったときは斜線
  const ot = t => (qs[t].length > 4 ? qs[t].slice(4).reduce((a, b) => a + b, 0) : final ? '／' : '');
  return h('div', { class: 'os-score' },
    h('table', {},
      h('tbody', {},
        h('tr', {}, h('th', { rowspan: 6, class: 'big' }, 'スコア', h('br'), h('small', {}, 'Score'))),
        qRow('第1クォーター', 'Quarter 1', 0), qRow('第2クォーター', 'Quarter 2', 1),
        qRow('第3クォーター', 'Quarter 3', 2), qRow('第4クォーター', 'Quarter 4', 3),
        h('tr', {}, h('th', {}, 'オーバータイム', h('br'), h('small', {}, 'Overtimes')),
          h('td', { class: 'ab' }, 'A'), h('td', { class: 'val' }, ot(A)), h('td', { class: 'ab' }, 'B'), h('td', { class: 'val' }, ot(B))),
        h('tr', { class: 'final' }, h('th', { colspan: 2 }, '最終スコア', h('br'), h('small', {}, 'Final Score')),
          h('td', { class: 'ab' }, 'A'), h('td', { class: 'val' }, final ? s[A] : ''), h('td', { class: 'ab' }, 'B'), h('td', { class: 'val' }, final ? s[B] : '')),
        h('tr', {}, h('th', { colspan: 2 }, '勝者チーム', h('br'), h('small', {}, 'Name of Winning Team')), h('td', { colspan: 4 }, winnerOf(game, S))),
        h('tr', {}, h('th', { colspan: 2 }, '試合終了時間', h('br'), h('small', {}, 'Game ended at (hh:mm)')), h('td', { colspan: 4 }, game.info?.endTime || '')))));
}

function generalSheet(game, S) {
  const info = game.info || {};
  const field = (label, en, value = '') => h('div', { class: 'hf' }, h('span', { class: 'hf-label' }, label, h('small', {}, en)), h('span', { class: 'hf-val' }, value));
  const line = (label, en, value = '') => h('div', { class: 'off-line' }, h('span', { class: 'off-label' }, label, h('small', {}, ' ' + en)), h('span', { class: 'off-val' }, value));
  return h('div', { class: 'os-sheet' },
    h('div', { class: 'os-title' }, h('span', {}, 'SCORESHEET'), h('small', {}, '振り返り用（公式記録ではありません）')),
    h('div', { class: 'os-teams' }, field('チームA：', 'Team A', S.A.name), field('チームB：', 'Team B', S.B.name)),
    h('div', { class: 'os-head' },
      field('大会名', 'Competition', game.tournament), field('日付', 'Date', game.date), field('時間', 'Time', info.startTime),
      field('クルーチーフ', 'Crew Chief', info.crewChief),
      field('Game No.', '', info.gameNo), field('場所', 'Place', game.venue),
      field('1st アンパイア', 'Umpire 1', info.umpire1), field('2nd アンパイア', 'Umpire 2', info.umpire2)),
    h('div', { class: 'os-body' },
      h('div', { class: 'os-left' },
        generalTeam(game, S.A, 'A'),
        generalTeam(game, S.B, 'B'),
        h('div', { class: 'os-officials' },
          line('スコアラー', 'Scorer'), line('A.スコアラー', 'A.Scorer'), line('タイマー', 'Timer'), line('ショットクロックオペレーター', 'S.C.Operator'),
          line('クルーチーフ', 'Crew Chief', info.crewChief), line('1st アンパイア', 'Umpire 1', info.umpire1), line('2nd アンパイア', 'Umpire 2', info.umpire2))),
      h('div', { class: 'os-right' }, runningBlock(game, S, 4), generalScore(game, S))),
    h('div', { class: 'os-foot' },
      '書き方（U15・U18 TOマニュアルに準拠）：第1・3Qは赤、第2・4Qと延長は黒。スターターは×に赤い○、途中から出た選手はそのQの色で×。' +
      'ファウルの右下の数字はフリースローの本数。タイムアウトは時計を記録しないため×で示します。相手チームの選手名は記録しません。'));
}

/* ---------------- 画面 ---------------- */

// ---- 試合中の修正（スコアシートの印か、右の「最近の記録」を押すと、その記録を直せる） ----
let selectedId = null; // 選んでいる記録の id（直したあと描き直しても選んだまま）
const RECENT = 20;

function editPanel(game) {
  const i = game.events.findIndex(e => e.id === selectedId);
  if (i < 0) return h('div', { class: 'ev-panel empty' }, 'スコアシートの印（得点・背番号・ファウル・タイムアウト・出場時限）か、下の記録を押すと、ここで直せます。選手の名前・背番号の欄を押すと、出場選手を直せます（空いている行で足せます）。',
    removeUnusedOppButton(game) ? h('div', { class: 'ev-actions' }, removeUnusedOppButton(game)) : null);
  const e = game.events[i];
  const close = () => { selectedId = null; render(); };
  const del = async () => {
    if (!(await ask(`「${describe(game, e)}」を削除しますか？`, { ok: '削除', danger: true }))) return;
    selectedId = null;
    setGame(removeEvent(state.game, e.id));
    toast('削除しました');
  };
  const addBefore = i > 0 ? h('button', { class: 'btn', onclick: () => addEventAfter(i - 1, `「${describe(game, e)}」の前に足す`) }, 'この前に記録を足す') : null;
  const head = h('div', { class: 'ev-title' }, h('b', {}, `${quarterLabel(e.q)}　${describe(game, e)}`), h('button', { class: 'btn small', onclick: close }, '閉じる'));
  if (e.type === 'QEND') {
    return h('div', { class: 'ev-panel' }, head,
      h('p', { class: 'muted small' }, 'Q終了は、ここでは直せません。直すときは、記録画面の「取り消し」を使ってください。'), h('div', { class: 'ev-actions' }, addBefore));
  }
  if (e.type === 'LINEUP') return h('div', { class: 'ev-panel' }, head, lineupEditor(game, e), h('div', { class: 'ev-actions' }, addBefore));
  if (e.type === 'SUB') {
    return h('div', { class: 'ev-panel' }, head, subEditor(game, e, i),
      h('div', { class: 'ev-actions' }, addBefore, h('button', { class: 'btn danger', onclick: del }, '削除')));
  }
  if (!PLAY_TYPES.includes(e.type)) {
    return h('div', { class: 'ev-panel' }, head,
      h('p', { class: 'muted small' }, e.type === 'PT' ? 'ペイントタッチは削除だけできます。' : 'タイムアウトは削除だけできます。'),
      h('div', { class: 'ev-actions' }, addBefore, h('button', { class: 'btn danger', onclick: del }, '削除')));
  }
  const players = [...game.players[e.team]].sort(byNumber);
  return h('div', { class: 'ev-panel' }, head,
    h('div', { class: 'ev-fields' },
      h('label', {}, '選手 ', h('select', { onchange: ev => setGame(replaceEvent(state.game, e.id, { playerId: ev.target.value })) },
        players.map(p => h('option', { value: p.id, selected: p.id === e.playerId }, `${e.team === 'own' ? '自' : '相'} #${p.number}${p.name ? ' ' + p.name : ''}`)))),
      h('label', {}, '種類 ', h('select', { onchange: ev => changeType(e, ev.target.value) },
        PLAY_TYPES.map(t => h('option', { value: t, selected: t === e.type }, PLAY_LABELS[t])))),
      e.type === 'PF' ? h('label', {}, 'ファウル ', h('select', { onchange: ev => setFoulType(e, ev.target.value) },
        FOUL_TYPES.map(([v, label]) => h('option', { value: v, selected: v === (e.foulType || 'P') }, label)))) : null,
      SHOT_TYPES.includes(e.type)
        ? h('button', { class: 'btn small spot-btn' + (e.zone ? '' : ' empty'), onclick: () => editSpot(e) }, '位置：' + (e.zone ? ZONE_LABELS[e.zone] : 'なし')) : null),
    h('div', { class: 'ev-actions' }, addBefore, h('button', { class: 'btn danger', onclick: del }, '削除')));
}

// ---- 出場選手を直す（名前・背番号の欄を押す。空いている行を押すと出場選手を足す） ----
// 自チームは選手の名簿から選ぶ（選び間違い・選び忘れ）。相手チームは背番号だけ
let selectedPlayer = null; // { team, id }（id が空なら足す）

// 名簿の選手の、この試合での番号（ビブスで出ている試合はビブス番号）
function rosterCandidates(game) {
  const roster = state.store.getRoster();
  const bibMode = game.players.own.some(p => {
    const r = roster.find(x => x.id === p.id);
    return r && r.bib != null && r.bib !== r.number && p.number === r.bib;
  });
  const inGame = new Set(game.players.own.map(p => p.id));
  return roster.filter(r => !inGame.has(r.id))
    .map(r => ({ id: r.id, name: r.name || '', number: bibMode && r.bib != null ? r.bib : r.number }))
    .sort(byNumber);
}

const plLabel = p => `#${p.number}${p.name ? ' ' + p.name : ''}`;

// 出場時限の入れ替え（そのQだけ、この選手とほかの選手の出場を入れ替える）
let courtQ = null; // 選んでいるQ
const PART_TEXT = { start: '最初から出場（／）', in: '途中から出場（＼）' };
function courtSwapBox(game, team, p) {
  const qs = [...new Set(game.events.filter(e => e.team === team && e.type === 'LINEUP').map(e => e.q))].sort((a, b) => a - b);
  if (!qs.length) return h('p', { class: 'muted small' }, 'まだメンバー決定の前です。');
  const part = quarterParticipation(game, team);
  if (!qs.includes(courtQ)) courtQ = qs.filter(q => part[p.id]?.[q]).at(-1) ?? qs.at(-1);
  const q = courtQ;
  const status = id => PART_TEXT[part[id]?.[q]] || '出場なし';
  const others = [...game.players[team]].filter(x => x.id !== p.id).sort(byNumber);
  const swap = async o => {
    if (!(await ask(`${quarterLabel(q)}の出場を、${plLabel(p)} と ${plLabel(o)} で入れ替えますか？（得点・ファウルなどの記録はそのままです）`, { ok: '入れ替える' }))) return;
    selectedPlayer = null;
    afterCourtFix(swapCourtInQuarter(state.game, team, q, p.id, o.id), team, `${quarterLabel(q)}の ${plLabel(p)} と ${plLabel(o)} の出場を入れ替えました`);
  };
  return h('div', { class: 'court-swap' },
    h('div', { class: 'ev-sub-h' }, '出場時限を入れ替える'),
    h('div', { class: 'pl-cands' }, qs.map(x => h('button', { class: 'chip' + (x === q ? ' on' : ''), onclick: () => { courtQ = x; render(); } }, quarterLabel(x)))),
    h('p', { class: 'small' }, `${quarterLabel(q)}の ${plLabel(p)}：${status(p.id)}`),
    h('div', { class: 'muted small' }, '入れ替える相手を押してください'),
    h('div', { class: 'swap-list' }, others.map(o => {
      const same = (part[o.id]?.[q] || '') === (part[p.id]?.[q] || '');
      return h('button', { class: 'btn small swap-btn', disabled: same, onclick: () => swap(o) },
        h('b', {}, plLabel(o)), h('span', { class: 'muted' }, ' ' + status(o.id)));
    })));
}

function playerPanel(game, S) {
  const { team, id } = selectedPlayer;
  const p = id ? game.players[team].find(x => x.id === id) : null;
  const teamName = (S.A.team === team ? S.A : S.B).name;
  const close = () => { selectedPlayer = null; render(); };
  const done = (g, msg) => { selectedPlayer = null; setGame(g); toast(msg); };
  const errMsg = r => (r.error === 'number' ? '背番号は 0〜99 か 00 で入れてください'
    : r.error === 'dup' ? `#${r.other.number} は、もう出場選手にいます` : 'その選手は、もう出場選手にいます');

  // 名簿にいない選手を足す（相手チームは背番号だけ）
  const num = h('input', { type: 'text', inputmode: 'numeric', maxlength: 2, class: 'num-input' });
  const name = team === 'own' ? h('input', { type: 'text', class: 'pl-name', placeholder: '名前（なくてもよい）' }) : null;
  const saveManual = () => {
    const r = addPlayer(state.game, team, { number: num.value, name: name?.value });
    if (r.error) return toast(errMsg(r), 'error');
    done(r.game, `#${r.player.number} を出場選手に足しました`);
  };
  const manualForm = h('div', {},
    h('div', { class: 'ev-fields' }, h('label', {}, '背番号 ', num), name ? h('label', {}, '名前 ', name) : null),
    h('div', { class: 'ev-actions' }, h('button', { class: 'btn primary', onclick: saveManual }, '足す')));

  // 名簿から選ぶ（自チームだけ）
  const cands = team === 'own' ? rosterCandidates(game) : [];
  const pick = async c => {
    if (p) {
      if (!(await ask(`${plLabel(p)} を ${plLabel(c)} に替えますか？　${plLabel(p)} の記録（得点・ファウル・出場など）は、すべて ${plLabel(c)} に付け替わります。`, { ok: '替える' }))) return;
      const r = replacePlayer(state.game, team, p.id, c);
      if (r.error) return toast(errMsg(r), 'error');
      return done(r.game, `${plLabel(c)} に替えました`);
    }
    const r = addPlayer(state.game, team, c);
    if (r.error) return toast(errMsg(r), 'error');
    done(r.game, `${plLabel(c)} を出場選手に足しました`);
  };
  const candBox = team !== 'own' ? null
    : h('div', {},
      h('div', { class: 'muted small' }, p ? 'この選手の記録（得点・ファウル・出場）を、すべて名簿のほかの選手に付け替えます' : '名簿から選ぶ'),
      cands.length
        ? h('div', { class: 'pl-cands' }, cands.map(c => h('button', { class: 'chip', onclick: () => pick(c) }, plLabel(c))))
        : h('p', { class: 'muted small' }, '名簿の選手は、全員が出場選手になっています。'));

  const used = p && playerUsed(game, p.id);
  const del = async () => {
    if (!(await ask(`${plLabel(p)} を、この試合の出場選手から外しますか？`, { ok: '外す', danger: true }))) return;
    const r = removePlayer(state.game, team, p.id);
    if (r.error) return toast('記録に出てくる選手は外せません', 'error');
    done(r.game, '出場選手から外しました');
  };

  let body;
  if (team === 'own' && p) {
    body = [courtSwapBox(game, team, p),
      h('details', { class: 'pl-more' }, h('summary', {}, 'この試合の選手を、名簿のほかの選手に替える'), candBox)];
  } else if (team === 'own') {
    body = [candBox, h('details', { class: 'pl-more' }, h('summary', {}, '名簿にいない選手を足す'), manualForm)];
  } else if (p) {
    body = [courtSwapBox(game, team, p)];
  } else {
    body = [h('p', { class: 'muted small' }, '出場選手に足す背番号を入れてください。'), manualForm];
  }
  return h('div', { class: 'ev-panel' },
    h('div', { class: 'ev-title' }, h('b', {}, p ? `出場選手 ${plLabel(p)}（${teamName}）` : `出場選手を足す（${teamName}）`), h('button', { class: 'btn small', onclick: close }, '閉じる')),
    body,
    p ? h('div', { class: 'ev-actions' },
      h('button', { class: 'btn danger', disabled: used, onclick: del }, '出場選手から外す')) : null,
    used ? h('p', { class: 'muted small' }, (team === 'own' ? '記録に出てくる選手は外せません。' : '記録に出てくる選手は外せません（背番号は直せます）。')) : null);
}

// ユニホームの濃淡を入れ替える（スコアシートの上側と下側が入れ替わる）
async function swapColors(game, ownName) {
  const info = game.info || {};
  const toDark = info.uniform !== 'dark';
  if (!(await ask(`${ownName}を「${toDark ? '濃（下側・チームB）' : '淡（上側・チームA）'}」にします。スコアシートの上と下が入れ替わります。記録はそのままです。`, { ok: '入れ替える' }))) return;
  const color = await promptText('濃いほうのユニホームの色', {
    value: info.darkColor || '', ok: '決定', cancel: 'そのまま',
    note: `濃いほうは ${toDark ? ownName : game.opponent || '相手'} になります。色が変わるときは直してください。`,
  });
  setGame(swapUniform(state.game, color));
  toast('濃淡を入れ替えました');
}

// ---- コートに出た選手を直す（出場時限の印か、記録の「メンバー決定」「交代」を押す） ----
const plName = (game, id) => { const p = game.players.own.find(x => x.id === id) || game.players.opp.find(x => x.id === id); return p ? plLabel(p) : '?'; };

// 直したあと、コートにいない時間に記録が付いた選手がいれば知らせる
function afterCourtFix(g, team, msg) {
  const before = offCourtPlays(state.game, team).length;
  setGame(g);
  const bad = offCourtPlays(g, team);
  if (bad.length > before) {
    const x = bad[0];
    toast(`${msg}。ただし、コートにいない時間の記録が ${bad.length} 件あります（例：${quarterLabel(x.q)} ${describe(g, x)}）。交代の記録も確かめてください`, 'error');
  } else toast(msg);
}

let lineupDraft = null; // { id, sel:Set }（選んでいる途中のメンバー）
function lineupEditor(game, e) {
  if (!lineupDraft || lineupDraft.id !== e.id) lineupDraft = { id: e.id, sel: new Set(e.players) };
  const sel = lineupDraft.sel;
  const need = e.players.length;
  const players = [...game.players[e.team]].sort(byNumber);
  const changed = sel.size !== need || e.players.some(id => !sel.has(id));
  const save = () => {
    const r = changeLineup(state.game, e.id, players.filter(p => sel.has(p.id)).map(p => p.id));
    if (r.error) return toast(`${need}人を選んでください`, 'error');
    lineupDraft = null;
    afterCourtFix(r.game, e.team, `${quarterLabel(e.q)}の最初の${need}人を直しました`);
  };
  return h('div', {},
    h('p', { class: 'muted small' }, `${quarterLabel(e.q)}の最初にコートに出た${need}人です。違う選手を外して、正しい選手を選んでください（${sel.size} / ${need} 人）。`),
    h('div', { class: 'pl-cands' }, players.map(p => h('button', {
      class: 'chip' + (sel.has(p.id) ? ' on' : ''),
      onclick: () => {
        if (sel.has(p.id)) sel.delete(p.id);
        else if (sel.size >= need) return toast(`${need}人までです。先に誰かを外してください`, 'error');
        else sel.add(p.id);
        render();
      },
    }, plLabel(p)))),
    h('div', { class: 'ev-actions' },
      changed ? h('button', { class: 'btn', onclick: () => { lineupDraft = null; render(); } }, '元に戻す') : null,
      h('button', { class: 'btn primary', disabled: !changed || sel.size !== need, onclick: save }, `この${need}人に直す`)));
}

function subEditor(game, e, i) {
  const court = onCourt(game, e.team, i);
  const players = [...game.players[e.team]].sort(byNumber);
  const apply = patch => {
    const r = changeSub(state.game, e.id, { inId: e.inId, outId: e.outId, ...patch });
    if (r.error === 'inOnCourt') return toast('その選手は、そのときもうコートにいます', 'error');
    if (r.error === 'outNotOnCourt') return toast('その選手は、そのときコートにいません', 'error');
    if (r.error) return toast('入る選手と出る選手が同じです', 'error');
    afterCourtFix(r.game, e.team, '交代を直しました');
  };
  return h('div', {},
    h('div', { class: 'ev-fields' },
      h('label', {}, '入った選手 ', h('select', { onchange: ev => apply({ inId: ev.target.value }) },
        players.filter(p => !court.includes(p.id) || p.id === e.inId).map(p => h('option', { value: p.id, selected: p.id === e.inId }, plLabel(p))))),
      h('label', {}, '出た選手 ', h('select', { onchange: ev => apply({ outId: ev.target.value }) },
        players.filter(p => court.includes(p.id)).map(p => h('option', { value: p.id, selected: p.id === e.outId }, plLabel(p)))))),
    h('p', { class: 'muted small' }, `このときコートにいたのは ${court.map(id => plName(game, id)).join('、')} です。直すと、このQのあとの交代も合わせて直ります。`));
}

function liveSide(game, S) {
  const list = game.events.map((e, i) => ({ e, i })).slice(-RECENT).reverse();
  return h('aside', { class: 'ss-side no-print' },
    selectedPlayer ? playerPanel(game, S) : editPanel(game),
    h('div', { class: 'ev-recent' },
      h('div', { class: 'muted small ev-recent-h' }, `最近の記録（新しい順・${list.length}件）`),
      list.map(({ e }) => h('button', {
        class: 'ev-row' + (e.id === selectedId ? ' sel' : '') + (touched.id === e.id ? ' touched ' + touched.kind : '') + (e.type === 'LINEUP' || e.type === 'QEND' ? ' sys' : ''),
        onclick: () => { selectedId = e.id; selectedPlayer = null; render(); focusMark(); },
      }, h('span', { class: 'ev-q' }, quarterLabel(e.q)), describe(game, e)))));
}

// 選んだ記録の印を光らせ、見える位置まで動かす
function markSelected(root) {
  if (selectedPlayer) {
    const key = `${selectedPlayer.team}:${selectedPlayer.id || ''}`;
    const cells = [...root.querySelectorAll(`[data-pl="${CSS.escape(key)}"]`)];
    // 足すときは、空いている最初の行だけ光らせる
    (selectedPlayer.id ? cells : cells.slice(0, 2)).forEach(el => el.classList.add('ev-hit'));
    return;
  }
  if (!selectedId) return;
  root.querySelectorAll(`[data-ev="${CSS.escape(selectedId)}"]`).forEach(el => el.classList.add('ev-hit'));
}
function focusMark() {
  const el = document.querySelector('.ev-hit');
  if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
}

export function renderScoresheet(root, params = {}) {
  const game = state.game;
  if (!game) return showScreen('home');
  const settings = state.store.getSettings();
  const format = settings.sheetFormat === 'general' ? 'general' : 'mini';
  const S = sides(game, settings.teamName || '自チーム');
  const setFormat = f => {
    state.store.saveSettings({ ...state.store.getSettings(), sheetFormat: f });
    showScreen('scoresheet', params);
  };
  const fromGame = params.from === 'game';

  root.append(
    h('header', { class: 'topbar no-print' },
      fromGame
        ? h('button', { class: 'btn primary', onclick: () => { selectedId = null; selectedPlayer = null; showScreen('game'); } }, '← 試合の入力に戻る')
        : h('button', { class: 'btn', onclick: () => showScreen('review') }, '← 振り返りへ'),
      h('h1', {}, 'スコアシート'),
      h('div', { class: 'seg' },
        h('button', { class: 'btn' + (format === 'mini' ? ' primary' : ''), onclick: () => setFormat('mini') }, 'ミニバス'),
        h('button', { class: 'btn' + (format === 'general' ? ' primary' : ''), onclick: () => setFormat('general') }, '一般')),
      game.status === 'live' ? h('b', { class: 'ss-live' }, `試合中：${quarterLabel(currentQuarter(game))}の途中まで`) : null,
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => swapColors(game, S.A.team === 'own' ? S.A.name : S.B.name) }, '濃淡を入れ替え'),
      h('button', { class: 'btn primary', onclick: () => openExportMenu({
        title: 'スコアシートを PDF に', pdfName: `${game.date}_${safeName(game.opponent || '相手')}_スコアシート${format === 'mini' ? '' : '（一般）'}.pdf`,
        getEl: () => document.querySelector('.screen-scoresheet > .os-sheet, .ss-main > .os-sheet') }) }, 'PDF・ドライブ')));
  const sheet = format === 'mini' ? miniSheet(game, S) : generalSheet(game, S);
  if (game.status === 'live') {
    if (selectedId && !game.events.some(e => e.id === selectedId)) selectedId = null;
    if (selectedPlayer?.id && !game.players[selectedPlayer.team].some(p => p.id === selectedPlayer.id)) selectedPlayer = null;
    // スコアシートの印を押すと、その記録を選ぶ。名前・背番号の欄を押すと、その選手の登録を直す
    sheet.classList.add('editable');
    sheet.addEventListener('click', ev => {
      const pl = ev.target.closest('[data-pl]');
      if (pl) {
        const [team, id, q] = pl.dataset.pl.split(':');
        selectedPlayer = { team, id };
        if (q) courtQ = Number(q);
        selectedId = null;
        render();
        return;
      }
      const el = ev.target.closest('[data-ev]');
      if (!el) return;
      selectedId = el.dataset.ev;
      selectedPlayer = null;
      render();
    });
    markSelected(sheet);
    root.append(h('div', { class: 'ss-live-wrap' }, h('div', { class: 'ss-main' }, sheet), liveSide(game, S)));
  } else {
    selectedId = null;
    selectedPlayer = null;
    root.append(sheet);
  }
  drawEndLines(root);
  const copy = printCopy(sheet);
  if (copy) root.append(copy);
}
