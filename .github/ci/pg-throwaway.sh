#!/usr/bin/env bash
# Throwaway Postgres for CI jobs, without Docker, so the same job runs on a
# GitHub-hosted Ubuntu runner, the Linux self-hosted runner and a macOS
# self-hosted runner.
#
#   bash .github/ci/pg-throwaway.sh start [dbname ...]
#   bash .github/ci/pg-throwaway.sh stop
#
# start: makes a fresh cluster in a unique mktemp dir under $RUNNER_TEMP,
#   listens on 127.0.0.1 only, on a random free port, with no unix socket.
#   Superuser "postgres" gets a random per-job password (scram-sha-256),
#   masked in the log. Creates any extra databases named on the command line.
#   Writes PGHOST, PGPORT, PGUSER, PGPASSWORD, PG_ADMIN_URL and PG_THROWAWAY_DIR
#   to $GITHUB_ENV for later steps. Never touches a server it did not start.
# stop: fast shutdown of that cluster, then deletes its directory.
#
# Runner prerequisite: Postgres 15+ server binaries (initdb, pg_ctl, psql).
#   Ubuntu runner images ship them under /usr/lib/postgresql/<ver>/bin.
#   Self-hosted Linux: apt install postgresql (the service may stay disabled).
#   macOS: brew install postgresql@17.
#   Or set PG_BIN to the bin directory.
set -euo pipefail

find_bin() {
  if [[ -n "${PG_BIN:-}" && -x "$PG_BIN/initdb" ]]; then echo "$PG_BIN"; return; fi
  if command -v initdb >/dev/null 2>&1; then dirname "$(command -v initdb)"; return; fi
  local d
  for d in $(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V -r) \
           $(ls -d /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin 2>/dev/null | sort -V -r) \
           /opt/homebrew/bin /usr/local/bin; do
    if [[ -x "$d/initdb" && -x "$d/pg_ctl" ]]; then echo "$d"; return; fi
  done
  echo "pg-throwaway: no initdb/pg_ctl found. Install Postgres server binaries on this runner or set PG_BIN (see header)." >&2
  exit 3
}

free_port() {
  node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"
}

case "${1:-}" in
  start)
    shift
    : "${RUNNER_TEMP:?RUNNER_TEMP is not set (run inside GitHub Actions)}"
    BIN="$(find_bin)"
    DIR="$(mktemp -d "$RUNNER_TEMP/pg-throwaway.XXXXXX")"
    PW="$(node -e "console.log(require('crypto').randomBytes(18).toString('hex'))")"
    echo "::add-mask::$PW"
    printf '%s\n' "$PW" > "$DIR/pw"
    chmod 600 "$DIR/pw"
    "$BIN/initdb" -D "$DIR/data" -U postgres --pwfile="$DIR/pw" \
      --auth-host=scram-sha-256 --auth-local=scram-sha-256 -E UTF8 --locale=C >"$DIR/initdb.log" 2>&1 \
      || { cat "$DIR/initdb.log" >&2; exit 1; }
    rm -f "$DIR/pw"
    PORT=""
    for _ in 1 2 3 4 5; do
      PORT="$(free_port)"
      if "$BIN/pg_ctl" -D "$DIR/data" -l "$DIR/server.log" -w -t 60 \
           -o "-c listen_addresses=127.0.0.1 -c port=$PORT -c unix_socket_directories= -c fsync=off" start >/dev/null; then
        break
      fi
      PORT=""
    done
    [[ -n "$PORT" ]] || { echo "pg-throwaway: server did not start" >&2; tail -n 50 "$DIR/server.log" >&2; exit 1; }
    export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres PGPASSWORD="$PW"
    for db in "$@"; do "$BIN/createdb" "$db"; done
    "$BIN/psql" -d postgres -Atc 'select version()'
    {
      echo "PGHOST=127.0.0.1"
      echo "PGPORT=$PORT"
      echo "PGUSER=postgres"
      echo "PGPASSWORD=$PW"
      echo "PG_ADMIN_URL=postgres://postgres:$PW@127.0.0.1:$PORT/postgres"
      echo "PG_THROWAWAY_DIR=$DIR"
      echo "PG_THROWAWAY_BIN=$BIN"
    } >> "${GITHUB_ENV:-/dev/null}"
    # psql for later steps when it is not already on PATH (no apt-get needed).
    if ! command -v psql >/dev/null 2>&1 && [[ -n "${GITHUB_PATH:-}" ]]; then echo "$BIN" >> "$GITHUB_PATH"; fi
    echo "pg-throwaway: up on 127.0.0.1:$PORT (data in RUNNER_TEMP)"
    ;;
  stop)
    DIR="${PG_THROWAWAY_DIR:-}"
    [[ -n "$DIR" && -d "$DIR" ]] || { echo "pg-throwaway: nothing to stop"; exit 0; }
    case "$DIR" in "$RUNNER_TEMP"/pg-throwaway.*) ;; *) echo "pg-throwaway: refusing to touch $DIR" >&2; exit 2;; esac
    BIN="${PG_THROWAWAY_BIN:-$(find_bin)}"
    "$BIN/pg_ctl" -D "$DIR/data" -m fast -w stop >/dev/null 2>&1 || true
    rm -rf "$DIR"
    echo "pg-throwaway: stopped and removed"
    ;;
  *) echo "usage: $0 start [db ...] | stop" >&2; exit 64;;
esac
