#!/bin/bash
set -e

echo "=== Killing old backend process on :4000 ==="
lsof -ti :4000 | xargs kill -9 2>/dev/null || true
sleep 1

echo "=== Restarting Chrome with remote debug port ==="
pkill -f "Google Chrome" 2>/dev/null || true
sleep 2
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --no-first-run \
  --no-default-browser-check \
  &>/dev/null &

echo "=== Waiting for Chrome to start ==="
for i in {1..10}; do
  sleep 1
  if curl -s http://localhost:9222/json/version &>/dev/null; then
    echo "✓ Chrome ready on port 9222"
    break
  fi
  echo "  waiting... ($i/10)"
done

echo "=== Starting backend ==="
cd "$(dirname "$0")"
npm run dev --prefix backend
