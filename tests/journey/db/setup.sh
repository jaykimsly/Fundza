#!/usr/bin/env bash
# Start a throwaway LOCAL Postgres (Supabase image, bound to 127.0.0.1) and apply every migration.
# Used by the journey suite's database cases; never point this at a remote database.
set -euo pipefail
NAME="${JOURNEY_PG_CONTAINER:-journey-pg}"
IMAGE="${JOURNEY_PG_IMAGE:-public.ecr.aws/supabase/postgres:17.6.1.155}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55499:5432 "$IMAGE" >/dev/null
until docker exec "$NAME" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 1; done
sleep 2
for f in "$ROOT"/supabase/migrations/*.sql; do
  # The storage baseline needs Supabase Storage, which this image does not run; nothing here uses it.
  case "$f" in *remote_storage_baseline.sql) continue ;; esac
  docker exec -i -e PGOPTIONS=--client-min-messages=error "$NAME" psql -U postgres -h 127.0.0.1 -v ON_ERROR_STOP=1 -q < "$f" >/dev/null
done
echo "local Postgres $NAME ready with $(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ') migrations"
