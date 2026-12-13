#!/usr/bin/env sh
# One-time setup: installs a fresh Laravel 12 skeleton *around* the DocMind
# files in apps/laravel (our files are never overwritten), then adds Sanctum
# and the S3 driver.
#
# Uses your local composer if you have one; otherwise runs composer in Docker,
# so PHP does not need to be installed on your machine.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP="$ROOT/apps/laravel"

if [ -f "$APP/artisan" ] && [ -d "$APP/vendor" ]; then
  echo "apps/laravel is already bootstrapped. Nothing to do."
  exit 0
fi

composer_in() {
  dir="$1"; shift
  if command -v composer >/dev/null 2>&1; then
    (cd "$dir" && composer "$@")
  else
    docker run --rm -u "$(id -u):$(id -g)" \
      -v "$dir":/app -w /app \
      -e COMPOSER_HOME=/tmp/composer \
      composer:2 "$@"
  fi
}

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

echo "==> Downloading the Laravel 12 skeleton"
composer_in "$TMP" create-project laravel/laravel:^12.0 skeleton \
  --no-install --no-scripts --no-interaction --prefer-dist

echo "==> Merging skeleton into apps/laravel (keeping DocMind files)"
# -n: never overwrite files that already exist (ours win)
cp -Rn "$TMP/skeleton/." "$APP/"

echo "==> Installing PHP dependencies + Sanctum + S3 driver"
composer_in "$APP" install --no-interaction --ignore-platform-reqs
composer_in "$APP" require --no-interaction --ignore-platform-reqs \
  laravel/sanctum:^4.0 league/flysystem-aws-s3-v3:^3.0

[ -f "$APP/.env" ] || cp "$APP/.env.example" "$APP/.env"
chmod +x "$APP/docker/entrypoint.sh"

echo
echo "Done. Next: docker compose up --build"
