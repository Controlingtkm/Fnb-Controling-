# Panduan Deployment Gratis (100% Free Tier) & Pemulihan Backup

Aplikasi **F&B Inventory Control System** dirancang agar dapat berjalan tanpa biaya berlangganan menggunakan stack gratis:

## 1. Batas Layanan Gratis (Free Tier Limits)
- **Supabase Free Tier**:
  - Kapasitas database PostgreSQL: 500 MB (cukup untuk ratusan ribu baris stock ledger 1 outlet).
  - Bandwidth egress: 5 GB/bulan, Auth MAU: 50.000 pengguna/bulan (outlet ini < 50 pengguna).
  - *Catatan*: Project Supabase Free yang tidak aktif selama 7 hari berturut-turut akan di-pause sementara (bisa di-restore 1 klik dari dashboard Supabase). Gunakan export backup mingguan secara rutin.
- **Cloudflare Pages Free Tier**:
  - Unlimited bandwidth & requests untuk aset statis React/Vite.
  - 500 build per bulan, subdomain gratis `*.pages.dev` (tanpa biaya custom domain).
- **GitHub Free**:
  - Unlimited private/public repository untuk menyimpan source code & SQL migration.

## 2. Langkah Setup Supabase PostgreSQL Free
1. Buat project baru di [supabase.com](https://supabase.com) (pilih region terdekat: Singapore `ap-southeast-1`).
2. Buka **SQL Editor** dan jalankan secara berurutan:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_rpc.sql`
3. Di menu **Authentication > Settings**, **matikan "Enable email signups"** agar registrasi publik tertutup. Buat akun operator (< 50 user) langsung dari dashboard Supabase atau modul admin, lalu isi tabel `public.profiles` sesuai `role_code` masing-masing.
4. Salin `Project URL` (`VITE_SUPABASE_URL`) dan `anon public key` (`VITE_SUPABASE_ANON_KEY`). **Jangan pernah** menaruh `service_role` key di variabel `VITE_*` atau kode frontend.

## 3. Langkah Deploy Frontend ke Cloudflare Pages Free
1. Push repository ke GitHub Free.
2. Masuk ke **Cloudflare Dashboard > Workers & Pages > Create > Pages > Connect to Git**.
3. Konfigurasi build:
   - Framework preset: `Vite`
   - Build command: `npm run build`
   - Build output directory: `dist`
4. Tambahkan Environment Variables di Cloudflare Pages:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Deploy. Aplikasi otomatis mendapatkan subdomain gratis `https://<nama-app>.pages.dev`.

## 4. Prosedur Backup Mandiri & Pemulihan Data (Data Portability)
Karena Supabase Free tidak menyertakan automatic point-in-time recovery (PITR):
1. Buka menu **Laporan & Backup > Backup Mandiri** di aplikasi setiap minggu (atau akhir bulan).
2. Unduh paket backup lengkap (Master Data, Stock Ledger, Transaksi Penerimaan/Transfer/Waste, Hasil SO, dan Chicken Onhand) dalam format **XLSX** maupun **JSON**.
3. Simpan file backup di Google Drive / penyimpanan lokal outlet.
4. **Pemulihan Data**: Jika perlu memindahkan atau memulihkan database, buat project Supabase baru, jalankan `001_initial_schema.sql` dan `002_rls_and_rpc.sql`, lalu impor ulang Master Data melalui fitur Import Excel dan saldo awal (`OPENING`) sesuai nilai `inventory_balances` terakhir pada file backup.
