/**
 * CBT Smart Exam — Advanced Browser Proctoring
 * Browser-level detection only. Not OS-level lockdown.
 */
let active = false;
let warnCallback = null;
let logCallback = null;
let violationCount = 0;
let lastEventAt = new Map();
let audioContext = null;

const COOLDOWN_MS = 1200;

const EVENT_CONFIG = {
  tab_hidden: { label: 'Peserta meninggalkan halaman ujian', severity: 'medium' },
  focus_lost: { label: 'Jendela ujian kehilangan fokus', severity: 'low' },
  fullscreen_exit: { label: 'Peserta keluar dari fullscreen', severity: 'medium' },
  copy_question: { label: 'Percobaan menyalin konten soal', severity: 'high' },
  paste_answer: { label: 'Percobaan menempelkan teks', severity: 'high' },
  cut_question: { label: 'Percobaan memotong konten soal', severity: 'high' },
  contextmenu: { label: 'Menu konteks dibuka', severity: 'low' },
  print_attempt: { label: 'Percobaan membuka fungsi print', severity: 'medium' }
};

function getQuestionContext() {
  const number = document.querySelector('#q-number');
  return {
    questionLabel: number?.textContent?.trim() || null,
    questionId: document.documentElement.dataset.currentQuestionId || null
  };
}

function emitLog(event, detail = '') {
  const config = EVENT_CONFIG[event];
  const entry = {
    event,
    detail,
    severity: config?.severity || 'info',
    question: getQuestionContext(),
    timestamp: Date.now(),
    count: violationCount
  };
  console.warn('[CBT Proctor]', entry);
  logCallback?.(entry);
}

function emitViolation(event, detail = '') {
  if (!active) return;
  const now = Date.now();
  const last = lastEventAt.get(event) || 0;
  if (now - last < COOLDOWN_MS) return;
  lastEventAt.set(event, now);
  violationCount++;
  const config = EVENT_CONFIG[event];
  emitLog(event, detail);
  warnCallback?.({
    type: event,
    message: config?.label || event,
    detail,
    count: violationCount,
    severity: config?.severity || 'medium'
  });
}

/* ---------- AUDIO ---------- */
export async function primeAudio() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === 'suspended') await audioContext.resume();
    return true;
  } catch (error) {
    console.warn('[Audio]', error);
    return false;
  }
}

export async function playWarningSound() {
  try {
    if (!audioContext) return;
    if (audioContext.state !== 'running') await audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, audioContext.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.35);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.36);
  } catch (error) {
    console.warn('[Audio Warning]', error);
  }
}

/* ---------- CALLBACKS ---------- */
export function setWarnCallback(fn) {
  warnCallback = fn;
}
export function setLogCallback(fn) {
  logCallback = fn;
}
export function getViolationCount() {
  return violationCount;
}
export function setViolationCount(value) {
  violationCount = Math.max(0, Number(value) || 0);
}
export function resetViolations() {
  violationCount = 0;
  lastEventAt.clear();
}
export function setProctorActive(value) {
  active = Boolean(value);
  if (active) resetViolations();
}
export function isProctorActive() {
  return active;
}

/* ---------- PAGE ACTIVITY ---------- */
function onVisibilityChange() {
  if (!active) return;
  if (document.hidden) {
    emitViolation('tab_hidden');
  } else {
    playWarningSound();
  }
}

function onWindowBlur() {
  if (!active) return;
  if (document.hidden) return;
  emitViolation('focus_lost');
}

function onFullscreenChange() {
  if (!active) return;
  if (!document.fullscreenElement) {
    emitViolation('fullscreen_exit');
  }
}

/* ---------- CLIPBOARD ---------- */
function isQuestionContent(node) {
  if (!node) return false;
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return Boolean(element?.closest('#question-body, #options-list'));
}

function onCopy(event) {
  if (!active) return;
  if (isQuestionContent(event.target)) {
    event.preventDefault();
    emitViolation('copy_question');
  }
}

function onCut(event) {
  if (!active) return;
  if (isQuestionContent(event.target)) {
    event.preventDefault();
    emitViolation('cut_question');
  }
}

function onPaste(event) {
  if (!active) return;
  const target = event.target;
  const isAnswerField = target?.matches?.('input, textarea, [contenteditable="true"]');
  if (isAnswerField) {
    event.preventDefault();
    emitViolation('paste_answer');
  }
}

function onKeyDown(event) {
  if (!active) return;
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && ['p', 's'].includes(key)) {
    event.preventDefault();
    if (key === 'p') emitViolation('print_attempt');
  }
}

function onContextMenu(event) {
  if (!active) return;
  if (isQuestionContent(event.target)) {
    event.preventDefault();
    emitViolation('contextmenu');
  }
}

let initialized = false;
export function enableProctoring() {
  if (initialized) return;
  initialized = true;
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('cut', onCut, true);
  document.addEventListener('paste', onPaste, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('contextmenu', onContextMenu, true);
}

export async function requestFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    return true;
  } catch (error) {
    emitLog('fullscreen_failed', error.message || String(error));
    return false;
  }
}

export function exitFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}
