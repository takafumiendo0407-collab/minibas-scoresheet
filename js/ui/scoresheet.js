// スコアシート（JBA の公式スコアシートと同じ並び・書き方。A4 縦1枚。振り返り用で公式記録ではない）
// 書き方：第1・3Q は黒、第2・4Q と延長は赤。2P は得点の数字に斜線、3P はさらに背番号を○で囲む、
// フリースローは得点の数字に●。クォーターの最後の得点は○で囲み、下に太線。
import { h } from './dom.js';
import { state, showScreen } from './app.js';
import { quarterLabel, currentQuarter } from '../model.js';
import { runningScore, quarterScores, score, teamFouls, participation, foulMarks, timeoutMarks } from '../stats.js';

const ROWS = 40;      // ランニングスコア1列の行数
const BLOCKS = 4;     // 1〜160
const PLAYER_ROWS = 18;

const red = q => q === 2 || q >= 4; // 第2・4Q と延長は赤
const qcls = q => (red(q) ? 'q-red' : 'q-dark');

function teamBlock(game, team, letter, teamName, coach, assistant) {
  const players = [...game.players[team]].sort((a, b) => a.number - b.number);
  const part = participation(game, team);
  const fouls = foulMarks(game, team);
  const to = timeoutMarks(game)[team];

  // タイムアウト：前半2つ、後半3つ、オーバータイム3つ。枠にはクォーターを書く
  const toBoxes = (list, n) => Array.from({ length: n }, (_, i) =>
    h('span', { class: 'box ' + (list[i] ? qcls(list[i]) : '') }, list[i] ? quarterLabelShort(list[i]) : ''));
  const toFirst = to.filter(q => q <= 2), toSecond = to.filter(q => q === 3 || q === 4), toOT = to.filter(q => q >= 5);

  // チームファウル：各クォーター 1〜4 の数字に×
  const tf = q => {
    const n = teamFouls(game, q)[team === 'own' ? 'own' : 'opp'];
    return h('span', { class: 'tf-q' },
      h('span', { class: 'tf-label' }, ['①', '②', '③', '④'][q - 1]),
      [1, 2, 3, 4].map(k => h('span', { class: 'box num ' + (k <= n ? 'x ' + qcls(q) : '') }, k)));
  };

  const foulCells = list => Array.from({ length: 5 }, (_, i) => {
    const f = list?.[i];
    return h('td', { class: 'foul ' + (f ? qcls(f.q) : '') }, f ? f.type : '');
  });

  const rows = Array.from({ length: PLAYER_ROWS }, (_, i) => {
    const p = players[i];
    const mark = p ? part[p.id] : null;
    return h('tr', {},
      h('td', { class: 'idx' }, i + 1),
      h('td', { class: 'lic' }),
      h('td', { class: 'pname' }, p ? p.name || '' : ''),
      h('td', { class: 'pno' }, p ? p.number : ''),
      h('td', { class: 'pin' }, mark === 'starter' ? h('span', { class: 'starter' }, '×') : mark === 'in' ? '×' : ''),
      p ? foulCells(fouls[p.id]) : Array.from({ length: 5 }, () => h('td', { class: 'foul' })));
  });

  return h('section', { class: 'os-team' },
    h('div', { class: 'os-team-head' }, h('b', {}, `チーム${letter}`), h('small', {}, `Team ${letter}`), h('span', { class: 'os-team-name' }, teamName)),
    h('div', { class: 'os-team-top' },
      h('div', { class: 'os-to' },
        h('div', { class: 'lbl' }, 'タイムアウト', h('small', {}, ' Time-outs')),
        h('div', { class: 'to-row' }, toBoxes(toFirst, 2)),
        h('div', { class: 'to-row' }, toBoxes(toSecond, 3)),
        h('div', { class: 'to-row ot' }, h('small', {}, 'OT'), toBoxes(toOT, 3))),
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
        h('tr', { class: 'coach' }, h('td', { colspan: 2 }, 'コーチ'), h('td', { colspan: 3, class: 'pname' }, coach || ''), Array.from({ length: 5 }, () => h('td', { class: 'foul' }))),
        h('tr', { class: 'coach' }, h('td', { colspan: 2 }, 'A.コーチ'), h('td', { colspan: 3, class: 'pname' }, assistant || ''), Array.from({ length: 5 }, () => h('td', { class: 'foul' }))))));
}

function quarterLabelShort(q) {
  return q <= 4 ? `${q}Q` : `OT${q - 4}`;
}

function runningBlock(game) {
  const rs = runningScore(game);
  const max = Math.max(ROWS * BLOCKS, ...rs.map(r => r.total));
  const blocks = Math.ceil(max / ROWS);
  const marks = { own: {}, opp: {} };
  const lastOfQ = { own: {}, opp: {} };
  for (const r of rs) {
    marks[r.team][r.total] = r;
    lastOfQ[r.team][r.q] = r.total;
  }
  const qEnds = { own: new Set(Object.values(lastOfQ.own)), opp: new Set(Object.values(lastOfQ.opp)) };
  // 試合中は、いま進んでいるクォーターの最後の得点にはまだ印を付けない
  if (game.status === 'live') {
    const q = currentQuarter(game);
    for (const t of ['own', 'opp']) if (lastOfQ[t][q] != null) qEnds[t].delete(lastOfQ[t][q]);
  }
  const scoreCell = (team, n) => {
    const m = marks[team][n];
    const cls = ['sc', m ? qcls(m.q) : '', m && m.points >= 2 ? 'fg' : '', m && m.points === 1 ? 'ft' : '', qEnds[team].has(n) ? 'qend' : ''].join(' ');
    return h('td', { class: cls }, h('span', {}, n));
  };
  const noCell = (team, n) => {
    const m = marks[team][n];
    // 3P は背番号を○で囲む。2点目・3点目の行は空ける
    const cls = ['pn', m ? qcls(m.q) : '', m && m.points === 3 ? 'three' : '', qEnds[team].has(n) ? 'qend' : ''].join(' ');
    return h('td', { class: cls }, m && m.number != null ? h('span', {}, m.number) : '');
  };
  return h('div', { class: 'os-running' },
    h('div', { class: 'lbl center' }, 'ランニング スコア', h('small', {}, ' RUNNING SCORE')),
    h('div', { class: 'rs-wrap' }, Array.from({ length: blocks }, (_, b) => h('table', { class: 'rs4' },
      h('thead', {}, h('tr', {}, h('th', { colspan: 2 }, 'A'), h('th', { colspan: 2 }, 'B'))),
      h('tbody', {}, Array.from({ length: ROWS }, (_, i) => {
        const n = b * ROWS + i + 1;
        return h('tr', {}, noCell('own', n), scoreCell('own', n), scoreCell('opp', n), noCell('opp', n));
      }))))));
}

function scoreBlock(game, teamA, teamB) {
  const qs = quarterScores(game);
  const s = score(game);
  const live = game.status === 'live';
  const qRow = (label, en, i) => h('tr', {},
    h('th', {}, label, h('br'), h('small', {}, en)),
    h('td', { class: 'ab' }, 'A'), h('td', { class: 'val' }, qs.own[i] ?? ''),
    h('td', { class: 'ab' }, 'B'), h('td', { class: 'val' }, qs.opp[i] ?? ''));
  const ot = t => (qs[t].length > 4 ? qs[t].slice(4).reduce((a, b) => a + b, 0) : '');
  const winner = live || s.own === s.opp ? '' : s.own > s.opp ? teamA : teamB;
  return h('div', { class: 'os-score' },
    h('table', {},
      h('tbody', {},
        h('tr', {}, h('th', { rowspan: 6, class: 'big' }, 'スコア', h('br'), h('small', {}, 'Score'))),
        qRow('第1クォーター', 'Quarter 1', 0), qRow('第2クォーター', 'Quarter 2', 1),
        qRow('第3クォーター', 'Quarter 3', 2), qRow('第4クォーター', 'Quarter 4', 3),
        h('tr', {}, h('th', {}, 'オーバータイム', h('br'), h('small', {}, 'Overtimes')),
          h('td', { class: 'ab' }, 'A'), h('td', { class: 'val' }, ot('own')), h('td', { class: 'ab' }, 'B'), h('td', { class: 'val' }, ot('opp'))),
        h('tr', { class: 'final' }, h('th', { colspan: 2 }, '最終スコア', h('br'), h('small', {}, 'Final Score')),
          h('td', { class: 'ab' }, 'A'), h('td', { class: 'val' }, live ? '' : s.own), h('td', { class: 'ab' }, 'B'), h('td', { class: 'val' }, live ? '' : s.opp)),
        h('tr', {}, h('th', { colspan: 2 }, '勝者チーム', h('br'), h('small', {}, 'Name of Winning Team')), h('td', { colspan: 4 }, winner)),
        h('tr', {}, h('th', { colspan: 2 }, '試合終了時間', h('br'), h('small', {}, 'Game ended at (hh:mm)')), h('td', { colspan: 4 })))));
}

function officialsBlock(info) {
  const line = (label, en, value = '') => h('div', { class: 'off-line' }, h('span', { class: 'off-label' }, label, h('small', {}, ' ' + en)), h('span', { class: 'off-val' }, value));
  return h('div', { class: 'os-officials' },
    line('スコアラー', 'Scorer'), line('A.スコアラー', 'A.Scorer'), line('タイマー', 'Timer'), line('ショットクロックオペレーター', 'S.C.Operator'),
    line('クルーチーフ', 'Crew Chief', info.crewChief), line('1st アンパイア', 'Umpire 1', info.umpire1), line('2nd アンパイア', 'Umpire 2', info.umpire2));
}

export function renderScoresheet(root, params = {}) {
  const game = state.game;
  if (!game) return showScreen('home');
  const fromGame = params.from === 'game';
  const info = game.info || {};
  const teamA = state.store.getSettings().teamName || '自チーム';
  const teamB = game.opponent || '相手';
  const field = (label, en, value = '') => h('div', { class: 'hf' }, h('span', { class: 'hf-label' }, label, h('small', {}, en)), h('span', { class: 'hf-val' }, value));

  root.append(
    h('header', { class: 'topbar no-print' },
      fromGame
        ? h('button', { class: 'btn primary', onclick: () => showScreen('game') }, '← 試合の入力に戻る')
        : h('button', { class: 'btn', onclick: () => showScreen('review') }, '← 振り返りへ'),
      h('h1', {}, 'スコアシート'),
      game.status === 'live' ? h('b', { class: 'ss-live' }, `試合中：${quarterLabel(currentQuarter(game))}の途中まで`) : null,
      h('div', { class: 'spacer' }),
      h('span', { class: 'muted' }, '印刷画面の共有ボタンから PDF にできます'),
      h('button', { class: 'btn primary', onclick: () => window.print() }, '印刷 / PDF')),
    h('div', { class: 'os-sheet' },
      h('div', { class: 'os-title' }, h('span', {}, 'SCORESHEET'), h('small', {}, '振り返り用（公式記録ではありません）')),
      h('div', { class: 'os-teams' }, field('チームA：', 'Team A', teamA), field('チームB：', 'Team B', teamB)),
      h('div', { class: 'os-head' },
        field('大会名', 'Competition', game.tournament), field('日付', 'Date', game.date), field('時間', 'Time', info.startTime),
        field('クルーチーフ', 'Crew Chief', info.crewChief),
        field('Game No.', '', info.gameNo), field('場所', 'Place', game.venue),
        field('1st アンパイア', 'Umpire 1', info.umpire1), field('2nd アンパイア', 'Umpire 2', info.umpire2)),
      h('div', { class: 'os-body' },
        h('div', { class: 'os-left' },
          teamBlock(game, 'own', 'A', teamA, info.ownCoach, info.ownAssistant),
          teamBlock(game, 'opp', 'B', teamB, info.oppCoach, info.oppAssistant),
          officialsBlock(info)),
        h('div', { class: 'os-right' }, runningBlock(game), scoreBlock(game, teamA, teamB))),
      h('div', { class: 'os-foot' }, '書き方：第1・3Qは黒、第2・4Qと延長は赤。2Pは斜線、3Pは背番号を○、フリースローは●、クォーターの最後の得点は○と太線。スターターは ⓧ。相手チームの選手名は記録しません。')));
}
