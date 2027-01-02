#!/bin/sh
set -eu
if [ "${WORKERS_CI_BRANCH:-}" != "investigacion/provisional-lnac-nino-2027" ]; then
  echo "Refusing deployment from a different branch" >&2
  exit 1
fi
# Supply only the new, dedicated pilot database UUID as a build variable.
# Keep the pilot disabled until source access and retention are approved.
# Cloudflare Builds may override the target worker name. Fail closed if mismatched.
if [ "${WRANGLER_CI_OVERRIDE_NAME:-lotoscan-lnac-pilot}" != "lotoscan-lnac-pilot" ]; then
  echo "Refusing deployment to a different Worker" >&2
  exit 1
fi
echo "LNAC pilot: testing isolated deployment (disabled)"
node --test worker.test.mjs
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const id = process.env.LNAC_PILOT_DB_ID ?? '';
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
  throw new Error('Missing or invalid dedicated LNAC_PILOT_DB_ID');
}
const template = readFileSync('wrangler.example.toml','utf8');
if (!template.includes('REPLACE_WITH_DEDICATED_D1_ID') ||
    !template.includes('name = "lotoscan-lnac-pilot"') ||
    !template.includes('PILOT_ENABLED = "0"') ||
    !template.includes('RETAIN_RAW = "0"')) {
  throw new Error('Unexpected or enabled pilot config');
}
writeFileSync('wrangler.toml',template.replace('REPLACE_WITH_DEDICATED_D1_ID',id));
JS
npx --yes wrangler@4.173.1 deploy --config wrangler.toml --name lotoscan-lnac-pilot
