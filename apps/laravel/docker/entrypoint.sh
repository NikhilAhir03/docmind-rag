#!/bin/sh
# Starts the Laravel container as the API server, the queue worker or the scheduler.
# CONTAINER_ROLE=app (default) | queue | scheduler
set -e

cd /app

ROLE="${CONTAINER_ROLE:-app}"

if [ "$ROLE" = "app" ]; then
  # Only the app container installs dependencies and creates .env, so the
  # queue and scheduler containers never race it on the shared volume.
  if [ ! -f vendor/autoload.php ]; then
    composer install --no-interaction --prefer-dist
  fi
  if [ ! -f .env ]; then
    cp .env.example .env
  fi
  if [ -z "${APP_KEY:-}" ] && ! grep -q "^APP_KEY=base64:" .env; then
    php artisan key:generate --force
  fi
  touch storage/framework/.app-ready
else
  echo "Waiting for the app container to finish setup..."
  until [ -f vendor/autoload.php ] && [ -f storage/framework/.app-ready ]; do
    sleep 2
  done
fi

echo "Waiting for Postgres at ${DB_HOST}:${DB_PORT}..."
until pg_isready -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USERNAME}" >/dev/null 2>&1; do
  sleep 1
done

case "$ROLE" in
  queue)
    exec php artisan queue:work --tries=3 --sleep=1 --max-time=3600
    ;;
  scheduler)
    exec php artisan schedule:work
    ;;
  *)
    php artisan migrate --force
    php artisan storage:ensure-bucket
    # Several workers so a long streamed answer doesn't block other requests.
    export PHP_CLI_SERVER_WORKERS=4
    # --no-reload keeps the container environment. Without it, serve makes its
    # workers re-read .env, replacing Docker's DB_HOST/REDIS_HOST with 127.0.0.1.
    exec php artisan serve --host=0.0.0.0 --port=8000 --no-reload
    ;;
esac
