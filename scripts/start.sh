#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PORT="${PORT:-8787}"
if [[ -f .env ]]; then
  PORT="$(grep -E '^PORT=' .env | tail -n1 | cut -d= -f2- || true)"
  PORT="${PORT:-8787}"
fi
if ! curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
  [[ -f web/dist/index.html ]] || npm run build:web
  npm start >data/localfield.log 2>&1 &
  for _ in $(seq 1 40); do
    curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1 && break
    sleep 0.4
  done
fi
if command -v xdg-open >/dev/null; then
  xdg-open "http://localhost:${PORT}/admin"
elif command -v open >/dev/null; then
  open "http://localhost:${PORT}/admin"
else
  echo "Dashboard: http://localhost:${PORT}/admin"
fi
