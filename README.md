# CBT Smart Exam · Demo Edition

Simulasi Computer Based Test untuk sekolah. **Demo klien saja** — bukan sistem ujian produksi.

## Akun demo

| Field | Nilai |
|-------|--------|
| NISN | `123456789` |
| Password | `1234` |

Tombol **Isi otomatis akun demo** di halaman login mengisi field tersebut.

## Cara menjalankan

```bash
cd cbt-demo
python -m http.server 8080
# atau: npx serve .
```

Buka `http://localhost:8080`.

Aplikasi memeriksa User-Agent (string khusus perangkat lab). Untuk uji di browser biasa, set UA kustom lewat DevTools → Network conditions.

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
- User-Agent mudah dipalsukan
- Ujian demo bisa diulang

Untuk ujian sungguhan: kunci & skor di **server**, soal tanpa jawaban, token sesi, dan idealnya kiosk (Safe Exam Browser / Electron lockdown).
