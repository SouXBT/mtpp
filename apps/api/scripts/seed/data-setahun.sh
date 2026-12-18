#!/usr/bin/env bash
# Data contoh dari awal tahun sampai hari ini, rapi dan tuntas: semua invoice, tagihan principal, SO dan PO selesai
# dan lunas, semua stok >= stok minimum + 3, stempel waktu mengikuti tanggal transaksinya.
# Dibuat pada stack uji (-p mtpp-nav, :8081) dengan database baru, lalu disimpan sebagai berkas dump.
# Database utama (:8080) tidak disentuh; cara memulihkan database ada di README bagian "Cadangan dan pemulihan".
#
#   apps/api/scripts/seed/data-setahun.sh                 # 1 Jan tahun ini sampai hari ini
#   START=2026-01-01 END=2026-12-04 apps/api/scripts/seed/data-setahun.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"; cd "$ROOT"
SEED=apps/api/scripts/seed
END="${END:-$(TZ=Asia/Jakarta date +%Y-%m-%d)}"
START="${START:-${END:0:4}-01-01}"
read -r DAYS OPENING < <(node -e '
  const [s, e] = process.argv.slice(1).map((d) => Date.parse(d + "T00:00:00Z"));
  console.log((e - s) / 864e5 + 1, new Date(s - 864e5).toISOString().slice(0, 10));
' "$START" "$END")
OUT="${OUT:-$HOME/Downloads/mtpp-data-$START-sd-$END}"
API=http://localhost:8081/api
dc() { docker compose -p mtpp-nav -f docker-compose.yml -f infra/compose/test.yml "$@"; }
psqlx() { dc exec -T db psql -U mtpp -d mtpp -v ON_ERROR_STOP=1 "$@"; }

echo "Data contoh $START sampai $END ($DAYS hari), saldo awal $OPENING"
dc down -v >/dev/null 2>&1 || true
# waktu nyata UTC (Prisma menyimpan create_date dalam UTC), sebelum seed berjalan agar seed ikut digeser
MULAI="$(date -u '+%Y-%m-%d %H:%M:%S')"
dc up -d --build
until [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' $API/auth/login)" = 401 ]; do sleep 2; done

TANGGAL="$OPENING" KATALOG_SAJA=1 API=$API node $SEED/mock-data.mjs
END="$END" DAYS="$DAYS" API=$API node $SEED/mock-6-bulan.mjs
D="$END" API=$API node $SEED/mock-tuntas.mjs
psqlx -v mulai="'$MULAI'" < $SEED/geser-waktu.sql

mkdir -p "$OUT"
dc exec -T db pg_dump -U mtpp -d mtpp -Fc > "$OUT/mtpp.dump"
psqlx -Atc 'select store_fname from attachments' > "$OUT/lampiran.txt"
echo "Selesai: $OUT (database di stack uji :8081, lampiran di volume mtpp-nav_storage)"
