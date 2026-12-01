#!/bin/bash
# shop.sh <state> <port> <erp-port>: chạy website trên cùng DB
cd /home/user/wt-giao-dich
cp .dev.vars dist-shop/huu_manh_shop/.dev.vars
printf '\nAPP_ENV=dev\nSHOP_BASE_URL=http://localhost:%s\n' $2 >> dist-shop/huu_manh_shop/.dev.vars
nohup npx wrangler dev -c dist-shop/huu_manh_shop/wrangler.json --port $2 --inspector-port $(($2+1000)) --persist-to $1 > $1.shop.log 2>&1 &
for i in $(seq 1 60); do curl -s "localhost:$2/api/health" >/dev/null 2>&1 && break; sleep 1; done
