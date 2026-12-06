#!/usr/bin/env bash
# Apply every migration once, in name order, and record each so a second `up` skips them.
set -euo pipefail
psql="psql -h db -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q"
$psql -c "create table if not exists public._unify_migrations (name text primary key, applied_at timestamptz not null default now())"
for file in $(ls /migrations/*.sql | sort); do
  name=$(basename "$file")
  done=$($psql -tA -c "select 1 from public._unify_migrations where name = '$name'")
  if [ "$done" = "1" ]; then echo "skip $name"; continue; fi
  echo "apply $name"
  $psql -1 -f "$file"
  $psql -c "insert into public._unify_migrations (name) values ('$name')"
done
echo "migrations done"
