/**
 * Firebase Cloud Functions v2 — server-side violation logging + risk scoring
 *
 * Deploy:
 *   npm install firebase-functions firebase-admin
 *   firebase deploy --only functions:recordExamEvent
 *
 * Prasyarat produksi:
 * - examAccess/{uid}/{sessionId} dibuat backend saat sesi diterbitkan
 * - enforceAppCheck: true (aktifkan App Check di proyek)
 * - Jangan biarkan klien menulis examAccess
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

if (!admin.apps.length) admin.initializeApp();
const db = admin.database();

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

exports.recordExamEvent = onCall(
  {
    // enforceAppCheck: true  // aktifkan setelah App Check dikonfigurasi
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required');
    }

    const uid = request.auth.uid;
    const { sessionId, event, detail, questionId } = request.data || {};

    if (
      typeof sessionId !== 'string' ||
      sessionId.length > 128 ||
      !Object.prototype.hasOwnProperty.call(EVENT_WEIGHTS, event)
    ) {
      throw new HttpsError('invalid-argument', 'Invalid event payload');
    }

    // Produksi: wajib mapping kepemilikan
    // const accessSnapshot = await db.ref(`examAccess/${uid}/${sessionId}`).get();
    // const access = accessSnapshot.val();
    // if (!access || access.active !== true) {
    //   throw new HttpsError('permission-denied', 'Invalid exam session ownership');
    // }

    const sessionRef = db.ref(`sessions/${sessionId}`);
    const sessionSnapshot = await sessionRef.get();
    const session = sessionSnapshot.val();
    if (!session || session.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Exam session is not active');
    }

    const weight = EVENT_WEIGHTS[event];
    const logRef = db.ref(`logs/${sessionId}`).push();

    const riskResult = await db.ref(`sessions/${sessionId}/riskScore`).transaction((current) =>
      Math.min(100, (Number(current) || 0) + weight)
    );
    const riskScore = riskResult.snapshot.val() || 0;

    let riskLevel = 'normal';
    if (riskScore >= 60) riskLevel = 'high';
    else if (riskScore >= 25) riskLevel = 'medium';

    await logRef.set({
      event,
      detail: String(detail || '').slice(0, 200),
      questionId: typeof questionId === 'string' ? questionId.slice(0, 128) : null,
      weight,
      riskScore,
      receivedAt: admin.database.ServerValue.TIMESTAMP,
      source: 'browser_signal',
      uid
    });

    await sessionRef.update({
      riskScore,
      riskLevel,
      lastSecurityEventAt: admin.database.ServerValue.TIMESTAMP
    });

    return { accepted: true, riskScore, riskLevel };
  }
);

/**
 * Helper SEB Config Key (server only — jangan taruh secret di browser)
 *
 * const crypto = require('node:crypto');
 * function verifySEBConfigKey(request, requestedUrl, configKey) { ... }
 * Dokumentasi: SEB Config Key developer docs
 */
