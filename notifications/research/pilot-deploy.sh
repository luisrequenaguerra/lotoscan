#!/usr/bin/env bash
set -euo pipefail
test "${WORKERS_CI_BRANCH:-}" = "despliegue/latencia-pilot"
test "$(grep -c '^database_id =' wrangler.toml)" = 1
grep -Fx 'name = "lotoscan-compact-pilot"' wrangler.toml
grep -Fx 'binding = "PILOT_DB"' wrangler.toml
grep -Fx 'database_id = "cb904d74-4832-4439-b32b-5506a0dfd385"' wrangler.toml
grep -Fx 'migrations_dir = "pilot-migrations"' wrangler.toml
# Apply only pending migrations. No DROP, reset or production access.
npx --yes wrangler@4.173.1 d1 migrations apply PILOT_DB --remote --config wrangler.toml
npx --yes wrangler@4.173.1 deploy --config wrangler.toml

# Operator confirmed migration deploy command in Workers Builds.

# 31/12: operador confirma la rama del Worker piloto; activar compilación cerrada.
