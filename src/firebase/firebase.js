/**
 * Inisialisasi Firebase (Realtime Database + Anonymous Auth)
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase,
  ref,
  set,
  update,
  push,
  get,
  remove,
  onValue,
  onDisconnect,
  serverTimestamp,
  query,
  orderByChild,
  equalTo,
  limitToLast
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const firebaseConfig = {
  apiKey: 'AIzaSyDJuKrjmOvY3GYXq1zgUCBj2TBwkstfmOc',
  authDomain: 'fir-4b292.firebaseapp.com',
  // GANTI jika region bukan US, contoh Singapore:
  // https://fir-4b292-default-rtdb.asia-southeast1.firebasedatabase.app
  databaseURL: 'https://fir-4b292-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'fir-4b292',
  storageBucket: 'fir-4b292.firebasestorage.app',
  messagingSenderId: '660577437761',
  appId: '1:660577437761:web:8eb33fdf01e251efafdec0'
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
export const db = getDatabase(app);

/** Selesai ketika login anonim berhasil */
export const fbReady = signInAnonymously(auth).catch((err) => {
  console.error('[Firebase] Login anonim gagal — aktifkan Anonymous di Authentication:', err);
});

/** Selisih jam klien dengan jam server Firebase */
let serverOffset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (snap) => {
  serverOffset = snap.val() || 0;
});

export function serverNow() {
  return Date.now() + serverOffset;
}

export {
  ref,
  set,
  update,
  push,
  get,
  remove,
  onValue,
  onDisconnect,
  serverTimestamp,
  query,
  orderByChild,
  equalTo,
  limitToLast
};
