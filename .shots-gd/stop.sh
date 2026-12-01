#!/bin/bash
# dừng server theo cổng (PID của tiến trình wrangler ... --port $1), kèm workerd con
for pid in $(pgrep -f "wrangler.* --port $1( |$)"); do kill $pid 2>/dev/null; done
sleep 2
for pid in $(pgrep -f "wrangler.* --port $1( |$)"); do kill -9 $pid 2>/dev/null; done
