# Sourced by run-full-suite.sh and by test-release.sh. Portable to macOS Bash 3.2 (no GNU timeout, no associative arrays).

# Run a command with a time limit. Returns the command's status, or 124 when it had to be killed.
bounded() { # seconds command...
  local secs=$1 pid watcher rc flag; shift
  flag=$(mktemp "${TMPDIR:-/tmp}/bounded.XXXXXX")
  "$@" & pid=$!
  ( sleep "$secs"; echo timeout > "$flag"; kill -TERM "$pid" 2>/dev/null; sleep 2; kill -KILL "$pid" 2>/dev/null ) >/dev/null 2>&1 & watcher=$!
  wait "$pid" 2>/dev/null; rc=$?
  kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null
  if [ -s "$flag" ]; then rc=124; fi
  rm -f "$flag"; return "$rc"
}

# Is a Docker SERVER answering? The probe is `docker version --format '{{.Server.Version}}'`: it asks the engine for its version and nothing else. The `info` family
# (plain, or with --format) also enumerates the CLI's plugins from the user's config, which took 33-104s on the owner's Mac while the engine answered the socket
# instantly; `docker version` and `info` with a clean config both answered in 0s. Ready only when the query exits 0 within the bound AND prints a non-empty numeric version.
# Sets DOCKER_VERSION on success and DOCKER_WHY on failure; DOCKER_LOG (optional) receives the raw output.
docker_ready() {
  DOCKER_VERSION=""; DOCKER_WHY=""
  local secs=${DOCKER_PROBE_SECONDS:-20} out rc ver
  command -v docker >/dev/null 2>&1 || { DOCKER_WHY="docker command not found"; return 1; }
  out=$(mktemp "${TMPDIR:-/tmp}/dockerprobe.XXXXXX")
  bounded "$secs" docker version --format '{{.Server.Version}}' >"$out" 2>&1; rc=$?
  [ -z "${DOCKER_LOG:-}" ] || cp "$out" "$DOCKER_LOG" 2>/dev/null
  ver=$(tr -d '[:space:]' < "$out"); rm -f "$out"
  if [ "$rc" = 124 ]; then DOCKER_WHY="docker server did not answer the version query within ${secs}s (Docker Desktop not responding)"; return 1; fi
  if [ "$rc" != 0 ]; then DOCKER_WHY="docker server not reachable (version query exit $rc)"; return 1; fi
  case "$ver" in [0-9]*) DOCKER_VERSION=$ver; return 0;; esac
  DOCKER_WHY="docker server returned no usable version (got: ${ver:-empty})"; return 1
}
