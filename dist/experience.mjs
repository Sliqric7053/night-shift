// The race owns physics, timing, controls, storage and all game transitions.
// Enhance the existing DOM contract without a second animation loop or a game.mjs patch.
import { GATES, LENGTH } from './race-core.mjs';
import { approach, centiseconds, ghostResult } from './experience-math.mjs';

const $ = id => document.getElementById(id);
const game = $('game'), race = $('race'), guide = $('guide'), boost = $('boost-label');
const top = document.querySelector('.hud-top');
const lanes = Array.from(guide.querySelectorAll('[data-lane]'));
const laneNames = ['Left lane', 'Center lane', 'Right lane', 'Left or right', 'Caution'];
const gateRange = Math.max(1, ...GATES.map((gate, i) => gate.d - (GATES[i-1]?.d || 0)));
let screen = 'loading', previous = '—', lastLane = -1, lastDistance = null;

$('route-length').textContent = LENGTH + ' m';
$('gate-total').textContent = GATES.length + ' gates';
$('first-lane').textContent = laneNames[GATES[0]?.lane] || 'Follow the road';

function enter(id) {
  $(id).focus({preventScroll:true});
}

function showResult() {
  const current = $('result-time').textContent;
  const isRecord = $('result-label').textContent === 'PERSONAL BEST';
  const summary = ghostResult(previous, current, isRecord);
  $('result-head').textContent = summary.heading;
  $('result-ghost').textContent = summary.line;
  $('comparison').hidden = !summary.compare;
  $('prior-time').textContent = previous;
  $('finish').classList.toggle('record', isRecord);
  if (!summary.compare) $('result-label').textContent = 'First delivery';
}

function showMenu() {
  const hasGhost = centiseconds($('menu-best').textContent) !== null;
  $('record-line').hidden = !hasGhost;
  $('start-text').textContent = hasGhost ? 'Race your ghost' : 'Start run';
  // This notice is supplied by the existing renderer only when it switches to 2D.
  const compat = document.querySelector('.compat-notice');
  if (compat) {
    compat.textContent = game.dataset.fallback === 'no-webgl2' ? '2D view · WebGL2 unavailable' : '2D view · 3D rendering interrupted';
    $('local-note').hidden = true;
    if (compat.parentElement !== $('local-note').parentElement) $('local-note').after(compat);
  }
}

function updateScreen() {
  const next = ['finish','paused','menu','countdown','race'].find(id => !$(id).hidden) || 'loading';
  if (next === screen) return;
  const old = screen;
  screen = game.dataset.screen = next;
  const modal = next === 'finish' || next === 'paused';
  top.inert = modal;
  race.inert = modal;
  const canvas = $('viewport');
  canvas.tabIndex = -1; // The compatibility renderer replaces the initial canvas.
  canvas.inert = modal;
  if (next === 'menu') {
    showMenu();
    if (old !== 'loading') enter('start');
  } else if (next === 'countdown') {
    // Capture the ghost the rider actually started against, before finish updates #best.
    previous = $('best').textContent;
    $('feedback').textContent = ''; // restart may occur while an old message is still visible.
    enter('viewport');
  } else if (next === 'race' && old === 'paused') {
    enter('viewport');
  } else if (next === 'paused') {
    enter('resume');
  } else if (next === 'finish') {
    showResult();
    enter('again');
  }
}

const screens = new MutationObserver(updateScreen);
for (const id of ['menu', 'race', 'countdown', 'paused', 'finish']) {
  screens.observe($(id), {attributes:true, attributeFilter:['hidden']});
}
updateScreen();

// A single callback per render batch. Observe only two text nodes already
// written by renderHud. Class .ready remains the sole authority for NOW.
function updateGuide() {
  const readyText = boost.textContent === 'PULSE READY' || boost.textContent === 'CRUISING';
  if (boost.hidden !== readyText) boost.hidden = readyText;
  if (guide.hidden) return;
  const gap = $('gate-distance').textContent;
  const lane = guide.dataset.fork==='true' && $('gate-kind').textContent==='CHOOSE A LINE' ?
    3 : Number(guide.dataset.lane ?? lanes.findIndex(el => el.classList.contains('target')));
  if (lane !== lastLane && lane >= 0) {
    $('target-lane').textContent = laneNames[lane];
    lastLane = lane;
  }
  if (gap === lastDistance) return;
  lastDistance = gap;
  guide.style.setProperty('--approach', approach(parseFloat(gap), gateRange).toFixed(3));
}
const hud = new MutationObserver(updateGuide);
hud.observe($('gate-distance'), {childList:true});
hud.observe(boost, {childList:true});

const feedback = $('feedback');
new MutationObserver(() => {
  const message = feedback.textContent;
  feedback.dataset.tone = /^(PERFECT|GOOD|EXPRESS)/.test(message) ? 'success' : 'advice';
}).observe(feedback, {childList:true});

// Keep keyboard focus in modal dialogs. Preserve native Enter/Space activation
// on focused buttons instead of letting the global racing shortcut swallow it.
const aliases = {left:'ArrowLeft',right:'ArrowRight',brake:'ArrowDown',pulse:'Space'};
let held = '';
function shortcut(type, code) {
  window.dispatchEvent(new KeyboardEvent(type, {code, cancelable:true}));
}
function release() {
  if (held) shortcut('keyup', held);
  held = '';
}
document.addEventListener('keydown', event => {
  if (event.code === 'Tab' && (screen === 'paused' || screen === 'finish')) {
    const buttons = Array.from($(screen).querySelectorAll('button:not(:disabled)')).filter(el=>el.getClientRects().length);
    const first = buttons[0], last = buttons[buttons.length-1];
    if (event.shiftKey ? event.target === first : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
    return;
  }
  if (!(event.target instanceof HTMLButtonElement) ||
      (event.code !== 'Enter' && event.code !== 'Space')) return;
  event.stopPropagation();
  const code = aliases[event.target.dataset.control];
  if (!code) return;
  event.preventDefault();
  if (!event.repeat && screen === 'race') {
    release();
    held = code;
    shortcut('keydown', code);
  }
});
document.addEventListener('keyup', event => {
  if (event.code === 'Enter' || event.code === 'Space') release();
});
window.addEventListener('blur',release);
document.addEventListener('focusout',release);

// A pointer click on Sound during a run must leave Space available for pulse.
$('sound').addEventListener('click', event => {
  if (event.detail && (screen === 'race' || screen === 'countdown')) enter('viewport');
});
