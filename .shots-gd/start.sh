#!/bin/bash
# start.sh <state> <port> [dòng .dev.vars thêm]: chạy lại server ERP trên DB đã có
cd /home/user/wt-giao-dich
cp .dev.vars dist/huu_manh_erp/.dev.vars
printf '\nAPP_ENV=dev\nAI_MOCK=1\n' >> dist/huu_manh_erp/.dev.vars
[ -n "$3" ] && printf '%s\n' "$3" >> dist/huu_manh_erp/.dev.vars
node -e 'const f="dist/huu_manh_erp/wrangler.json",fs=require("fs");const c=JSON.parse(fs.readFileSync(f,"utf8"));delete c.ai;fs.writeFileSync(f,JSON.stringify(c))'
nohup npx wrangler dev -c dist/huu_manh_erp/wrangler.json --port $2 --inspector-port $(($2+1000)) --persist-to $1 > $1.log 2>&1 &
for i in $(seq 1 60); do curl -s "localhost:$2/api/auth/me" >/dev/null 2>&1 && break; sleep 1; done
