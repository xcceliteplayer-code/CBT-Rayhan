# CBT Smart Exam · Demo Edition

Simulasi Computer Based Test untuk sekolah. **Demo klien saja** — bukan sistem ujian produksi.

## Akun demo

| Field | Nilai |
|-------|--------|
| Role | NISN | Password |
|------|------|----------|
| Peserta | `123456789` | `1234` |
| Admin | `0124271702` | `R702` |

Tombol **Isi otomatis akun demo** mengisi akun peserta.

Admin memantau sesi lewat IndexedDB di browser yang sama (tab lain). Untuk pantau HP dari PC dibutuhkan server.

## Cara menjalankan

```bash
cd cbt-demo
python -m http.server 8080
# atau: npx serve .
```

Buka `http://localhost:8080`.

## Yang sudah ada

- Login, konfirmasi, multi mapel, dashboard soal, timer deadline, ragu-ragu, kumpul berlapis
- Proctoring tingkat browser (fullscreen, tab, shortcut) — **deterrence**, bukan lockdown absolut
- Dark mode, ukuran font, shortcut keyboard A–E / panah / F
- Font Inter di-self-host (`public/fonts/`)

## Batas keamanan (jujur)

Ini **bukan** klaim “aman”. Validasi di browser dapat dilewati:

- Kunci jawaban ada di klien (`seed.js`)
- `sessionStorage` / IndexedDB dapat diedit
- Proctor dapat dimatikan dari console
- Ujian demo bisa diulang

Untuk ujian sungguhan: kunci & skor di **server**, soal tanpa jawaban, token sesi, dan idealnya kiosk (Safe Exam Browser / Electron lockdown).

## Firebase (Realtime Database)

Monitoring lintas perangkat memakai Firebase.

1. **Realtime Database** → Create database → salin URL ke `src/firebase/firebase.js` (`databaseURL`).
2. **Authentication** → Sign-in method → **Anonymous** → Enable.
3. **Rules** (contoh demo):

```json
{
  "rules": {
    "sessions": {
      ".indexOn": ["nisn"],
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "state": {
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "logs": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}
```

Admin di laptop dapat memantau peserta di HP. Force close ditandai server (`online: false` + log `disconnected`).


## User-Agent

Aplikasi memeriksa User-Agent mengandung `manaijazahnya` (demo lab).
Uji di browser biasa: DevTools → Network conditions → custom UA yang menyertakan string tersebut.

## Proctor lanjutan

- Tab/focus/fullscreen/clipboard (copy/cut/paste pada area soal)
- Bunyi peringatan saat kembali ke tab
- Risk score (bobot peristiwa) di RTDB; Cloud Function template di `functions/recordExamEvent.js`
- Fallback tanpa CF: log + riskScore ditulis langsung ke Realtime Database
