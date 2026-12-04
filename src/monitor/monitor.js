/**
 * Monitor module (Firebase) — heartbeat, presence, log, sesi belum selesai
 *
 * Struktur Realtime Database:
 *   sessions/{sessionId}  ringkasan sesi (dashboard admin)
 *   state/{sessionId}     answers, flags, violations
 *   logs/{sessionId}/{id} log kejadian
 */
import {
  db,
  fbReady,
  serverNow,
  ref,
  push,
  update,
  get,
  onValue,
  onDisconnect,
  serverTimestamp,
  query,
  orderByChild,
  equalTo
} from '../firebase/firebase.js';

export const HEARTBEAT_INTERVAL_MS = 5000;
export const HEARTBEAT_TIMEOUT_MS = 15000;

let hbTimer = null;
let activeSessionRef = null;
let exitListenersAttached = false;

let unsubConn = null;
let presenceSessionId = null;
let discLogRef = null;

/* ---------- LOG ---------- */

export async function logEvent(session, event, detail = '', clientTime = Date.now()) {
  if (!session) return;
  try {
    await fbReady;
    await push(ref(db, `logs/${session.id}`), {
      time: serverTimestamp(),
      clientTime,
      event,
      detail
    });
    if (event === 'submitted') await markFinished(session);
  } catch (err) {
    console.warn('[Monitor] Gagal mencatat log', err);
  }
}

/* ---------- SINKRON SESI ---------- */

export async function syncSession(session) {
  if (!session) return;
  try {
    await fbReady;
    const id = session.id;
    const answers = session.answers || {};
    const violations = session.violations || [];

    const summary = {
      nisn: session.nisn,
      name: session.name,
      examId: session.examId,
      subject: session.subject,
      totalQuestions: session.totalQuestions,
      durationMinutes: session.durationMinutes,
      startedAt: session.startedAt,
      deadline: session.deadline,
      currentIndex: session.currentIndex || 0,
      status: session.status || 'active',
      finishedAt: session.finishedAt ?? null,
      interruptions: session.interruptions || 0,
      lastResumeAt: session.lastResumeAt ?? null,
      answered: Object.keys(answers).length,
      violationCount: violations.length,
      heartbeatAt: serverTimestamp()
    };

    const updates = {};
    for (const [k, v] of Object.entries(summary)) {
      updates[`sessions/${id}/${k}`] = v ?? null;
    }
    updates[`state/${id}`] = JSON.parse(
      JSON.stringify({ answers, flags: session.flags || {}, violations })
    );

    await update(ref(db), updates);
  } catch (err) {
    console.warn('[Monitor] Gagal sinkron sesi', err);
  }
}

async function markFinished(session) {
  cancelPresenceHandlers();
  await syncSession(session);
  await update(ref(db, `sessions/${session.id}`), { online: false });
}

/* ---------- HEARTBEAT + PRESENCE ---------- */

async function beat() {
  const s = activeSessionRef;
  if (!s || s.status !== 'active') {
    stopHeartbeat();
    return;
  }
  await syncSession(s);
}

async function armPresence(session) {
  await fbReady;
  if (activeSessionRef !== session) return;

  let connectedBefore = false;
  unsubConn = onValue(ref(db, '.info/connected'), async (snap) => {
    if (snap.val() !== true) return;
    try {
      const sRef = ref(db, `sessions/${session.id}`);
      const newDisc = push(ref(db, `logs/${session.id}`));

      await onDisconnect(sRef).update({ online: false, disconnectedAt: serverTimestamp() });
      await onDisconnect(newDisc).set({
        time: serverTimestamp(),
        event: 'disconnected',
        detail: 'Koneksi peserta terputus (terdeteksi server: aplikasi ditutup paksa / internet mati)'
      });
      discLogRef = newDisc;
      presenceSessionId = session.id;

      await update(sRef, { online: true });
      if (connectedBefore) {
        logEvent(session, 'reconnected', 'Koneksi peserta tersambung kembali');
      }
      connectedBefore = true;
    } catch (err) {
      console.warn('[Monitor] Presence gagal', err);
    }
  });
}

function cancelPresenceHandlers() {
  try {
    if (presenceSessionId) onDisconnect(ref(db, `sessions/${presenceSessionId}`)).cancel();
    if (discLogRef) onDisconnect(discLogRef).cancel();
  } catch (_) {}
  presenceSessionId = null;
  discLogRef = null;
}

export function startHeartbeat(session) {
  stopHeartbeat();
  activeSessionRef = session;
  armPresence(session);
  beat();
  hbTimer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
}

export function stopHeartbeat() {
  if (hbTimer) clearInterval(hbTimer);
  hbTimer = null;
  activeSessionRef = null;
  if (unsubConn) unsubConn();
  unsubConn = null;
}

/* ---------- pagehide / visibility ---------- */

export function attachExitListeners(getActiveSession) {
  if (exitListenersAttached) return;
  exitListenersAttached = true;

  window.addEventListener('pagehide', () => {
    const s = getActiveSession();
    if (!s || s.status !== 'active') return;
    const now = Date.now();
    try {
      localStorage.setItem(
        'cbt_last_exit',
        JSON.stringify({ sessionId: s.id, nisn: s.nisn, time: now })
      );
    } catch (_) {}
    logEvent(s, 'page_hide', 'Halaman ditutup / aplikasi dihentikan (pagehide)', now);
  });

  document.addEventListener('visibilitychange', () => {
    const s = getActiveSession();
    if (!s || s.status !== 'active') return;
    if (!document.hidden) logEvent(s, 'tab_visible', 'Peserta kembali ke halaman ujian');
  });
}

/* ---------- SESI BELUM SELESAI ---------- */

const toArray = (v) => (Array.isArray(v) ? v : Object.values(v || {}));

export async function recoverUnfinishedSession(nisn) {
  try {
    await fbReady;
    const snap = await get(query(ref(db, 'sessions'), orderByChild('nisn'), equalTo(nisn)));

    const open = [];
    snap.forEach((child) => {
      const v = child.val();
      if (v && v.status === 'active') open.push({ ...v, id: child.key });
    });
    if (!open.length) return null;
    open.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));

    const [latest, ...older] = open;

    for (const s of older) {
      await update(ref(db, `sessions/${s.id}`), { status: 'interrupted' });
      await logEvent({ id: s.id }, 'unclean_exit', 'Sesi lama tidak pernah dikumpulkan; ditandai terputus');
    }

    const stSnap = await get(ref(db, `state/${latest.id}`));
    const st = stSnap.val() || {};

    const now = serverNow();
    const gapSec = Math.round((now - (latest.heartbeatAt || latest.startedAt || now)) / 1000);
    const stillOnline = latest.online === true && gapSec < HEARTBEAT_TIMEOUT_MS / 1000;

    let exitInfo = '';
    try {
      const m = JSON.parse(localStorage.getItem('cbt_last_exit') || 'null');
      if (m && m.sessionId === latest.id) {
        exitInfo = ' | pagehide terakhir: ' + new Date(m.time).toLocaleTimeString('id-ID');
        localStorage.removeItem('cbt_last_exit');
      }
    } catch (_) {}

    const session = {
      id: latest.id,
      nisn: latest.nisn,
      name: latest.name,
      examId: latest.examId,
      subject: latest.subject,
      totalQuestions: latest.totalQuestions,
      durationMinutes: latest.durationMinutes,
      startedAt: latest.startedAt,
      deadline: latest.deadline,
      currentIndex: latest.currentIndex || 0,
      answers: st.answers || {},
      flags: st.flags || {},
      violations: toArray(st.violations),
      status: 'active',
      finishedAt: null,
      interruptions: (latest.interruptions || 0) + 1,
      lastResumeAt: Date.now()
    };

    session.violations.push({
      time: Date.now(),
      message: 'Aplikasi ditutup paksa / keluar tidak wajar (sesi lama belum dikumpulkan)',
      count: session.violations.length + 1
    });

    await syncSession(session);
    await logEvent(
      session,
      'unclean_exit',
      (stillOnline
        ? 'Login ulang saat sesi lama masih online (kemungkinan login ganda / perangkat lain)'
        : `Login ulang: sesi masih "Berjalan" (heartbeat terakhir ${gapSec} dtk lalu)`) + exitInfo
    );
    return session;
  } catch (err) {
    console.warn('[Monitor] Gagal memeriksa sesi lama', err);
    return null;
  }
}

/** Kompatibilitas: log per sesi (admin Firebase pakai onValue langsung) */
export async function getAllLogs() {
  return [];
}

/* ---------- RISK / VIOLATION REPORT ---------- */

const EVENT_WEIGHTS = {
  tab_hidden: 12,
  focus_lost: 4,
  fullscreen_exit: 10,
  copy_question: 25,
  paste_answer: 25,
  cut_question: 20,
  contextmenu: 3,
  print_attempt: 10
};

/**
 * Kirim sinyal aktivitas.
 * Coba Cloud Function dulu; jika belum di-deploy, tulis langsung ke RTDB + riskScore klien (demo).
 * Tidak mengirim isi soal atau clipboard.
 */
export async function reportViolation(session, entry) {
  if (!session?.id || !entry?.event) return null;

  const payload = {
    sessionId: session.id,
    event: entry.event,
    detail: String(entry.detail || '').slice(0, 200),
    questionId: entry.question?.questionId || null,
    severity: entry.severity || null,
    questionLabel: entry.question?.questionLabel || null
  };

  // Path A: Cloud Functions (produksi)
  try {
    await fbReady;
    const { httpsCallable } = await import(
      'https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js'
    );
    const { functions } = await import('../firebase/firebase.js');
    const submitExamEvent = httpsCallable(functions, 'recordExamEvent');
    const response = await submitExamEvent(payload);
    return response.data;
  } catch (err) {
    // Path B: fallback demo — log + riskScore di RTDB
    console.warn('[Monitor] CF recordExamEvent tidak tersedia, fallback RTDB:', err?.code || err?.message || err);
  }

  try {
    await fbReady;
    const weight = EVENT_WEIGHTS[entry.event] || 5;
    await push(ref(db, `logs/${session.id}`), {
      time: serverTimestamp(),
      clientTime: Date.now(),
      event: entry.event,
      detail: payload.detail,
      questionId: payload.questionId,
      questionLabel: payload.questionLabel,
      weight,
      source: 'browser_signal'
    });

    // Baca riskScore saat ini lalu naikkan (best-effort, race possible — OK untuk demo)
    const sRef = ref(db, `sessions/${session.id}`);
    const snap = await get(sRef);
    const cur = snap.val() || {};
    const riskScore = Math.min(100, (Number(cur.riskScore) || 0) + weight);
    let riskLevel = 'normal';
    if (riskScore >= 60) riskLevel = 'high';
    else if (riskScore >= 25) riskLevel = 'medium';
    await update(sRef, {
      riskScore,
      riskLevel,
      lastSecurityEventAt: serverTimestamp(),
      violationCount: (Number(cur.violationCount) || 0) + 1
    });
    return { accepted: true, riskScore, riskLevel, fallback: true };
  } catch (err2) {
    console.warn('[Monitor] Fallback report gagal', err2);
    return null;
  }
}
