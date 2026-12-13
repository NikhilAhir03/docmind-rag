#!/usr/bin/env sh
# One-time setup for apps/laravel: installs PHP dependencies and creates .env.
# Uses your local composer if you have one; otherwise runs composer in Docker,
# so PHP does not need to be installed on your machine.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP="$ROOT/apps/laravel"

if command -v composer >/dev/null 2>&1; then
  (cd "$APP" && composer install --no-interaction)
else
  docker run --rm -u "$(id -u):$(id -g)" -v "$APP":/app -w /app \
    -e COMPOSER_HOME=/tmp/composer composer:2 install --no-interaction --ignore-platform-reqs
fi

[ -f "$APP/.env" ] || cp "$APP/.env.example" "$APP/.env"
chmod +x "$APP/docker/entrypoint.sh"

echo "Done. Next: docker compose up --build"
