/**
 * Dashboard Admin (Firebase realtime)
 */
import {
  db,
  fbReady,
  serverNow,
  ref,
  remove,
  onValue,
  query,
  limitToLast
} from '../firebase/firebase.js';
import { HEARTBEAT_TIMEOUT_MS } from '../monitor/monitor.js';

const EVENT_LABELS = {
  page_hide: 'Keluar / aplikasi ditutup (pagehide)',
  tab_hidden: 'Pindah tab / layar dimatikan (visibilitychange)',
  tab_visible: 'Kembali ke halaman ujian',
  focus_lost: 'Fokus jendela hilang (blur)',
  blur: 'Fokus jendela hilang (blur)',
  fullscreen_exit: 'Keluar dari layar penuh',
  shortcut_copy: 'Mencoba copy',
  shortcut_paste: 'Mencoba paste',
  shortcut_cut: 'Mencoba cut',
  shortcut_select: 'Mencoba select-all',
  shortcut_print: 'Mencoba print',
  shortcut_save: 'Mencoba save',
  contextmenu: 'Klik kanan',
  new_window: 'Mencoba buka jendela/tab baru',
  fullscreen_failed: 'Fullscreen gagal',
  disconnected: 'Koneksi terputus (terdeteksi server)',
  reconnected: 'Koneksi tersambung kembali',
  unclean_exit: 'Login ulang: sesi sebelumnya belum dikumpulkan',
  resumed: 'Halaman dimuat ulang / sesi dilanjutkan',
  submitted: 'Peserta mengumpulkan jawaban'
};

const $ = (sel) => document.querySelector(sel);

let sessions = [];
let logs = [];
let selectedSessionId = null;
let unsubSessions = null;
let unsubLogs = null;
let tickId = null;
let initialLogSnapshot = true;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

export function computeStatus(s, now = serverNow()) {
  if (s.status === 'finished') return { key: 'finished', label: 'Selesai' };
  if (s.status === 'interrupted') return { key: 'interrupted', label: 'Keluar tidak wajar' };
  if (s.online === false) return { key: 'disconnected', label: 'Terputus' };
  const last = s.heartbeatAt || s.startedAt || 0;
  if (now - last > HEARTBEAT_TIMEOUT_MS) return { key: 'disconnected', label: 'Terputus' };
  return { key: 'active', label: 'Berjalan' };
}

function ago(ts, now) {
  if (!ts) return '-';
  const sec = Math.max(0, Math.round((now - ts) / 1000));
  if (sec < 60) return `${sec} dtk lalu`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} mnt lalu`;
  return `${Math.floor(min / 60)} jam lalu`;
}

const clock = (ts) => (ts ? new Date(ts).toLocaleTimeString('id-ID') : '-');

function render() {
  const now = serverNow();
  const counts = { active: 0, disconnected: 0, finished: 0, interrupted: 0, reopened: 0 };

  const rows = sessions.map((s) => {
    const st = computeStatus(s, now);
    counts[st.key] = (counts[st.key] || 0) + 1;
    if (s.interruptions > 0) counts.reopened += 1;
    const reopened =
      s.interruptions > 0
        ? `<span class="adm-pill adm-pill-warn">${s.interruptions}×</span>`
        : '—';
    return `
      <tr class="adm-row${s.id === selectedSessionId ? ' selected' : ''}" data-id="${esc(s.id)}">
        <td><strong>${esc(s.name)}</strong><br><span class="adm-sub">${esc(s.nisn)}</span></td>
        <td>${esc(s.subject)}</td>
        <td><span class="adm-pill adm-pill-${st.key}">${st.label}</span></td>
        <td>${st.key === 'finished' ? clock(s.finishedAt) : ago(s.heartbeatAt, now)}</td>
        <td>${s.answered || 0}/${s.totalQuestions || '?'}</td>
        <td>${s.violationCount || 0}</td>
        <td><strong>${Number(s.riskScore || 0)}</strong>/100
          ${s.riskLevel ? `<br><span class="adm-sub">${esc(s.riskLevel)}</span>` : ''}</td>
        <td>${reopened}</td>
      </tr>`;
  });

  const elA = $('#adm-count-active');
  const elD = $('#adm-count-disconnected');
  const elF = $('#adm-count-finished');
  const elR = $('#adm-count-reopened');
  const elU = $('#adm-updated');
  if (elA) elA.textContent = counts.active;
  if (elD) elD.textContent = counts.disconnected;
  if (elF) elF.textContent = counts.finished;
  if (elR) elR.textContent = counts.reopened;
  if (elU) elU.textContent = 'Diperbarui ' + clock(now);

  const tbody = $('#adm-tbody');
  if (tbody) {
    tbody.innerHTML = rows.length
      ? rows.join('')
      : '<tr><td colspan="8" class="adm-empty">Belum ada sesi ujian. Minta peserta login dan mulai ujian.</td></tr>';
  }

  renderLogs();
}

function renderLogs() {
  const box = $('#adm-log');
  const title = $('#adm-log-title');
  if (!box || !title) return;

  if (!selectedSessionId) {
    title.textContent = 'Log kejadian';
    box.innerHTML = '<p class="adm-empty">Klik salah satu baris untuk melihat log kejadiannya.</p>';
    return;
  }
  const s = sessions.find((x) => x.id === selectedSessionId);
  title.textContent = s ? `Log kejadian — ${s.name} (${s.subject})` : 'Log kejadian';
  box.innerHTML = logs.length
    ? logs
        .slice()
        .reverse()
        .map(
          (l) => `
        <div class="adm-log-item adm-log-${esc(l.event)}">
          <span class="adm-log-time">${clock(l.time)}</span>
          <span class="adm-log-text"><strong>${esc(EVENT_LABELS[l.event] || l.event)}</strong>
            ${l.detail ? `<br><span class="adm-sub">${esc(l.detail)}</span>` : ''}</span>
        </div>`
        )
        .join('')
    : '<p class="adm-empty">Belum ada kejadian tercatat.</p>';
}

function notifyAdmin(log) {
  if (!log) return;
  const labels = {
    copy_question: 'Percobaan menyalin soal',
    paste_answer: 'Percobaan menempel jawaban',
    tab_hidden: 'Peserta meninggalkan tab',
    fullscreen_exit: 'Peserta keluar fullscreen',
    cut_question: 'Percobaan memotong soal',
    print_attempt: 'Percobaan print'
  };
  const message = labels[log.event] || log.event;
  console.warn('[ADMIN ALERT]', message, log);
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('CBT Smart Exam Alert', {
        body: message,
        tag: String(log.id || log.event)
      });
    } catch (_) {}
  }
}

function selectSession(id) {
  selectedSessionId = id;
  if (unsubLogs) unsubLogs();
  unsubLogs = null;
  logs = [];
  if (id) {
    unsubLogs = onValue(query(ref(db, `logs/${id}`), limitToLast(200)), (snap) => {
      const list = [];
      snap.forEach((c) => {
        list.push({ id: c.key, ...c.val() });
      });
      logs = list.sort((a, b) => (a.time || 0) - (b.time || 0));
      renderLogs();
    });
  }
  render();
}

export async function startAdminDashboard(admin, { onLogout } = {}) {
  const nameEl = $('#adm-name');
  if (nameEl) nameEl.textContent = admin?.name || 'Administrator';
  selectedSessionId = null;
  sessions = [];
  logs = [];

  const tbody = $('#adm-tbody');
  if (tbody) {
    tbody.onclick = (e) => {
      const tr = e.target.closest('.adm-row');
      if (tr) selectSession(tr.dataset.id);
    };
  }

  const btnLogout = $('#adm-btn-logout');
  const btnReset = $('#adm-btn-reset');
  if (btnLogout) {
    btnLogout.onclick = () => {
      stopAdminDashboard();
      onLogout?.();
    };
  }
  if (btnReset) {
    btnReset.onclick = async () => {
      if (!confirm('Hapus semua data sesi & log monitoring di Firebase?')) return;
      await remove(ref(db, 'sessions'));
      await remove(ref(db, 'state'));
      await remove(ref(db, 'logs'));
      selectSession(null);
    };
  }

  if ('Notification' in window && Notification.permission === 'default') {
    try { Notification.requestPermission(); } catch (_) {}
  }

  render();
  await fbReady;

  if (unsubSessions) unsubSessions();
  unsubSessions = onValue(
    ref(db, 'sessions'),
    (snap) => {
      const list = [];
      snap.forEach((c) => {
        list.push({ id: c.key, ...c.val() });
      });
      sessions = list.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
      render();
    },
    (err) => {
      const tb = $('#adm-tbody');
      if (tb) {
        tb.innerHTML = `<tr><td colspan="8" class="adm-empty">Gagal membaca Firebase: ${esc(err.message)}. Cek Rules &amp; Anonymous Auth.</td></tr>`;
      }
    }
  );

  if (tickId) clearInterval(tickId);
  tickId = setInterval(render, 1000);
}

export function stopAdminDashboard() {
  if (unsubSessions) unsubSessions();
  if (unsubLogs) unsubLogs();
  unsubSessions = null;
  unsubLogs = null;
  if (tickId) clearInterval(tickId);
  tickId = null;
}
