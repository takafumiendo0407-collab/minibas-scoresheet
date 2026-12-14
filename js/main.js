// 入口：画面を登録して起動する
import { state, registerScreen, mount, render, showScreen, openGame } from './ui/app.js';
import { renderHome, renderRoster, renderSettings, renderNewGame } from './ui/setup.js';
import { renderLineup } from './ui/lineup.js';
import { renderGame } from './ui/game.js';
import { renderReview } from './ui/review.js';
import { renderScoresheet } from './ui/scoresheet.js';
import { renderShotFill } from './ui/shotfill.js';
import { renderAnalysis } from './ui/analysis.js';
import { renderSeason } from './ui/season.js';
import { renderHelp } from './ui/help.js';
import { renderHandoff } from './ui/handoff.js';

registerScreen('home', renderHome);
registerScreen('roster', renderRoster);
registerScreen('settings', renderSettings);
registerScreen('newGame', renderNewGame);
registerScreen('lineup', renderLineup);
registerScreen('game', renderGame);
registerScreen('review', renderReview);
registerScreen('scoresheet', renderScoresheet);
registerScreen('shotfill', renderShotFill);
registerScreen('analysis', renderAnalysis);
registerScreen('season', renderSeason);
registerScreen('help', renderHelp);
registerScreen('handoff', renderHandoff);

mount(document.getElementById('app'));

// 試合中に閉じた場合は、そのまま続きから開く
const current = state.store.getGame(state.store.getCurrentGameId());
if (current && current.status === 'live') {
  openGame(current.id);
  const { needsLineup } = await import('./model.js');
  showScreen(needsLineup(current) ? 'lineup' : 'game');
} else {
  render();
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}
// 端末の保存データを消されにくくする（対応していないブラウザでは何もしない）
navigator.storage?.persist?.().catch(() => {});
