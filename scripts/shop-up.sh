#!/bin/bash
# Dựng ERP + website cùng DB mới để chạy E2E website. Dùng: bash scripts/shop-up.sh .wrangler/w1 9721
# Cần: npm run build && npm run build:shop. Cổng ERP = $2, website = $2+1.
set -e
S=$1; P=$2
SHOP_BASE_URL=http://localhost:$((P+1)) AI_MOCK=1 bash scripts/e2e-db.sh "$S" "$P" | tail -1
cp .dev.vars dist-shop/huu_manh_shop/.dev.vars
echo "APP_ENV=dev" >> dist-shop/huu_manh_shop/.dev.vars
nohup npx wrangler dev -c dist-shop/huu_manh_shop/wrangler.json --port $((P+1)) --inspector-port $((P+1001)) --persist-to "$S" > "$S-shop.log" 2>&1 &
for i in $(seq 1 60); do curl -s "localhost:$((P+1))/api/home" >/dev/null 2>&1 && break; sleep 1; done
echo "ERP http://localhost:$P  SHOP http://localhost:$((P+1))"
