#!/bin/sh
# Starts the Laravel container as either the API server or the queue worker.
# CONTAINER_ROLE=app (default) | queue
set -e

cd /app

if [ ! -f .env ]; then
  cp .env.example .env
fi

if ! grep -q '^APP_KEY=base64:' .env; then
  php artisan key:generate --force
fi

echo "Waiting for Postgres at ${DB_HOST}:${DB_PORT}..."
until pg_isready -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USERNAME}" >/dev/null 2>&1; do
  sleep 1
done

if [ "${CONTAINER_ROLE:-app}" = "queue" ]; then
  exec php artisan queue:work --tries=3 --sleep=1 --max-time=3600
fi

php artisan migrate --force
exec php artisan serve --host=0.0.0.0 --port=8000
