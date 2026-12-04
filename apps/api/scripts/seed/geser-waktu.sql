-- Stempel waktu sistem (create_date, write_date, sent_at email, waktu lampiran, dll.) mengikuti tanggal simulasi.
-- x-mock-date hanya mengganti tanggal bisnis; kolom bawaan now() tetap berisi waktu nyata saat skrip data contoh
-- berjalan, sehingga dokumen Januari tampil "dibuat" hari ini. Skrip ini memetakan waktu nyata ke tanggal simulasi
-- lewat jurnal, pembayaran, dan SO (yang punya keduanya), dengan jam mulai 08:30 WIB dan urutan tetap terjaga.
-- Jalankan sekali setelah data contoh selesai, pada stack uji:
--   psql -v mulai="'YYYY-MM-DD HH:MI:SS'" -f geser-waktu.sql   (mulai = waktu UTC sebelum stack uji dinyalakan)
begin;
create temp table ref as
  select create_date ts, date d from journal_entries where create_date >= :mulai
  union all select create_date, date from payments where create_date >= :mulai
  union all select create_date, date_order::date from sales_orders where create_date >= :mulai;
create index on ref(ts);
create temp table dayfirst as select d, min(ts) t0 from ref group by d;
do $$ begin
  if not exists (select 1 from ref) then
    raise exception 'Tidak ada transaksi setelah waktu mulai; periksa :mulai (waktu UTC)';
  end if;
end $$;
create temp table batas as select :mulai::timestamp mulai, (select min(d) from ref) awal, (select min(ts) from ref) t_awal;
create or replace function pg_temp.geser(t timestamp) returns timestamp language sql stable as $$
  select case when t is null or t < (select mulai from batas) then t
    else coalesce(
      (select r.d::timestamp + interval '1 hour 30 minutes' + (t - f.t0)
         from ref r join dayfirst f on f.d = r.d where r.ts <= t order by r.ts desc limit 1),
      -- sebelum transaksi pertama (seed dan katalog): hari saldo awal
      (select awal::timestamp + interval '1 hour 30 minutes' + (t - t_awal) + interval '1 hour' from batas))
  end $$;
do $$ declare r record; m timestamp := (select mulai from batas); begin
for r in select table_name, column_name from information_schema.columns
  where table_schema = 'public' and data_type like 'timestamp%'
    and table_name <> '_prisma_migrations' and not (table_name = 'users' and column_name = 'login_date')
loop
  execute format('update %I set %I = pg_temp.geser(%I) where %I >= %L', r.table_name, r.column_name, r.column_name, r.column_name, m);
end loop; end $$;
commit;
