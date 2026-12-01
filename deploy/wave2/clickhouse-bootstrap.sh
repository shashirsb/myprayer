# Sourced by extended-checks.sh (and by server/test/harness.test.ts with a stand-in `docker`). Needs $chpw.
# `docker exec` forwards stdin only with -i. SQL read from a file therefore goes through chsql, never chq: without -i the client receives no
# SQL, exits 0, and the table silently never exists.
chq() { docker exec myp-ci-ch clickhouse-client --user ci --password "$chpw" "$@"; }
chsql() { docker exec -i myp-ci-ch clickhouse-client --user ci --password "$chpw" "$@"; }
mart_fail() { echo "ClickHouse bootstrap failed: $*" >&2; return 1; }
# Wait until the server answers, then create the mart table from the generated DDL and prove it exists with the columns the sink and reconciliation use.
apply_mart_ddl() {
  local file=$1 ready= i
  [ -s "$file" ] || { mart_fail "generated DDL is empty ($file)"; return 1; }
  grep -q 'CREATE TABLE IF NOT EXISTS myprayer_audit_events' "$file" || { mart_fail "generated DDL does not create myprayer_audit_events"; return 1; }
  for i in $(seq 1 "${MART_READY_TRIES:-60}"); do chq -q 'SELECT 1' >/dev/null 2>&1 && { ready=1; break; }; sleep "${MART_READY_SLEEP:-1}"; done
  [ -n "$ready" ] || { mart_fail "ClickHouse did not become ready"; return 1; }
  chsql --multiquery < "$file" || { mart_fail "DDL was rejected"; return 1; }
  [ "$(chq -q 'EXISTS TABLE myprayer_audit_events')" = 1 ] || { mart_fail "table myprayer_audit_events does not exist after the DDL ran"; return 1; }
  [ "$(chq -q "SELECT count() FROM system.columns WHERE database = currentDatabase() AND table = 'myprayer_audit_events' AND name IN ('event_id','seq','hash')")" = 3 ] || { mart_fail "table is missing event_id, seq or hash"; return 1; }
}
