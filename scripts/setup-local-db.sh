#!/bin/bash
# Local Oak Office DB setup: creates officeforge_dev, applies schema + seed.
# Extracts the SQL from app-v1/lib/schema.ts (canonical source, also used by
# demo-setup) so local and hosted stay identical. Workaround for the
# /home/hatch permission issue (postgres OS user cannot read workspace files):
# stage SQL in /tmp with world-readable perms.
set -e
cd /home/hatch/workspace/officeforge
python3 - <<'PYEOF'
import re
src = open('app-v1/lib/schema.ts').read()
for name, out in (('SCHEMA_SQL', '/tmp/officeforge-schema.sql'),
                  ('SEED_SQL', '/tmp/officeforge-seed.sql')):
    # (?<!\w) matters: BOARD_SEED_SQL (added O3) contains SEED_SQL, and a
    # bare search matched it first, silently seeding boards without the
    # companies/contacts/deals the board items reference. Anchor to a real
    # export name, not a substring of a longer one.
    m = re.search(r'(?<!\w)' + name + r'\s*=\s*`(.*?)`;', src, re.S)
    assert m, f'{name} not found'
    open(out, 'w').write(m.group(1))
# Ownership transfer (written by python so the $$ dollar-quote tag survives
# shell quoting intact — su -c would PID-expand $$ otherwise).
open('/tmp/officeforge-own.sql', 'w').write(
    "DO $$ DECLARE r record; BEGIN "
    "FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP "
    "EXECUTE 'ALTER TABLE ' || quote_ident(r.tablename) || ' OWNER TO officeforge_app'; "
    "END LOOP; END $$;\n")
PYEOF
chmod 644 /tmp/officeforge-schema.sql /tmp/officeforge-seed.sql /tmp/officeforge-own.sql
su postgres -c "psql -c 'DROP DATABASE IF EXISTS officeforge_dev;' -c 'CREATE DATABASE officeforge_dev;'" >/dev/null
su postgres -c "psql -d officeforge_dev -f /tmp/officeforge-schema.sql -f /tmp/officeforge-seed.sql" >/dev/null
# Fresh-VM role gap (fixed O5): on a fresh VM the officeforge_app role does
# not exist, so the GRANT step below failed with "role does not exist" and
# prior passes fell back to DATABASE_URL env overrides (28P01). Ensure the
# role exists and set its password from app-v1/.env.local's DATABASE_URL at
# runtime: the password travels through a pipe into psql only — it is never
# written to a file, never placed on a command line, and never printed.
# If .env.local has no password, the role is still created (LOGIN, no
# password change) and a warning is printed; the GRANT step then proceeds
# exactly as before, so the non-fresh-VM path is unchanged.
python3 - <<'PYEOF' | su postgres -c "psql -d officeforge_dev -v ON_ERROR_STOP=1" >/dev/null
import sys
from urllib.parse import urlparse, unquote
url = ''
try:
    for line in open('app-v1/.env.local'):
        if line.startswith('DATABASE_URL='):
            url = line.strip().split('=', 1)[1]
            break
except OSError:
    pass
# QA #3 (O5 fix round): urlparse().password does NOT percent-decode, so
# an encoded password (p%40ss) would set the literal encoded string as
# the role password while the pg driver decodes on connect — 28P01 for
# exactly the encoded-password case. unquote before ALTER ROLE. The
# password still travels through a pipe into psql only: never written
# to a file, never on a command line, never printed.
pw = unquote(urlparse(url).password) if url and urlparse(url).password else None
print("DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'officeforge_app') "
      "THEN CREATE ROLE officeforge_app LOGIN; END IF; END $$;")
if pw:
    print("ALTER ROLE officeforge_app WITH PASSWORD '" + pw.replace("'", "''") + "';")
else:
    print("WARNING: no password found in app-v1/.env.local DATABASE_URL; "
          "officeforge_app role created without a password change", file=sys.stderr)
PYEOF
# The recreate above wipes grants: the app connects as officeforge_app, so
# without this step the first API run fails with 42501 permission-denied.
# Restore table + sequence privileges (local dev only; never hosted config).
# Also grant CREATE on schema public: demo-setup runs SCHEMA_SQL (CREATE
# TABLE / CREATE INDEX) as officeforge_app, and on a fresh or upgraded DB
# those statements are real creates, not no-ops — without this, demo-setup
# itself 500s with 42501 even after the table grants are restored.
# And transfer table ownership to officeforge_app: CREATE INDEX requires
# table ownership (GRANT ALL is not enough), so the app user must own the
# tables for demo-setup's IF NOT EXISTS index step to succeed on upgrades.
su postgres -c "psql -d officeforge_dev -c 'GRANT USAGE, CREATE ON SCHEMA public TO officeforge_app;' -c 'GRANT ALL ON ALL TABLES IN SCHEMA public TO officeforge_app;' -c 'GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO officeforge_app;'" >/dev/null
su postgres -c "psql -d officeforge_dev -f /tmp/officeforge-own.sql" >/dev/null
echo "officeforge_dev ready"
su postgres -c "psql -d officeforge_dev -tc 'SELECT count(*) FROM companies; SELECT count(*) FROM contacts;'"
