#!/bin/sh
# Starts the Laravel container as the API server, the queue worker or the scheduler.
# CONTAINER_ROLE=app (default) | queue | scheduler
set -e

cd /app

if [ ! -d vendor ]; then
  composer install --no-interaction --prefer-dist
fi

if [ ! -f .env ]; then
  cp .env.example .env
fi

if [ -z "${APP_KEY:-}" ] && ! grep -q "^APP_KEY=base64:" .env; then
  php artisan key:generate --force
fi

echo "Waiting for Postgres at ${DB_HOST}:${DB_PORT}..."
until pg_isready -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USERNAME}" >/dev/null 2>&1; do
  sleep 1
done

case "${CONTAINER_ROLE:-app}" in
  queue)
    exec php artisan queue:work --tries=3 --sleep=1 --max-time=3600
    ;;
  scheduler)
    exec php artisan schedule:work
    ;;
  *)
    php artisan migrate --force
    # Several workers so a long streamed answer doesn't block other requests.
    export PHP_CLI_SERVER_WORKERS=4
    exec php artisan serve --host=0.0.0.0 --port=8000
    ;;
esac
