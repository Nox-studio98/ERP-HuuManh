#!/bin/bash
# Sau mỗi lần build:shop: chép .dev.vars và chạy lại website trên cổng $2+1 (cùng DB $1 với ERP).
S=$1; P=$2
pkill -f "port $((P+1)) " 2>/dev/null; sleep 1
cp .dev.vars dist-shop/huu_manh_shop/.dev.vars; echo "APP_ENV=dev" >> dist-shop/huu_manh_shop/.dev.vars
nohup npx wrangler dev -c dist-shop/huu_manh_shop/wrangler.json --port $((P+1)) --inspector-port $((P+1001)) --persist-to "$S" > "$S-shop.log" 2>&1 &
for i in $(seq 1 60); do curl -s "localhost:$((P+1))/api/home" >/dev/null 2>&1 && break; sleep 1; done
