# Shared helpers for start.sh and reset.sh. Processes are identified by the pid files this tool wrote AND by their command line (they must
# name this tool's own data directory or script). Nothing is ever found or stopped by port number or by a loose name match.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
local_dir="$here/.local"; pids="$local_dir/pids"
mkdir -p "$pids" "$local_dir/mongo" "$local_dir/ch/data" "$local_dir/s3/data"
port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
# A pid file holds one pid per line (ClickHouse runs a watchdog and a server). A pid counts as ours only if it is alive AND its command
# line contains the given pattern (this tool's own data directory or script path).
pid_ok() { kill -0 "$1" 2>/dev/null && ps -p "$1" -o args= 2>/dev/null | grep -qF -- "$2"; }
owned() { local f="$pids/$1.pid" p; [ -s "$f" ] || return 1; while read -r p; do [ -n "$p" ] && pid_ok "$p" "$2" && return 0; done < "$f"; return 1; }
pid_of() { head -1 "$pids/$1.pid"; }
# stop_owned NAME PATTERN: stops only processes that pass pid_ok(); returns 0 when nothing of ours is left.
stop_owned() {
  local f="$pids/$1.pid" p left=0
  if [ -s "$f" ]; then
    while read -r p; do [ -n "$p" ] && pid_ok "$p" "$2" && kill "$p" 2>/dev/null; done < "$f"
    for _ in $(seq 1 30); do owned "$1" "$2" || break; sleep 1; done
    if owned "$1" "$2"; then echo "Process $1 did not stop; not forcing it." >&2; return 1; fi
  fi
  rm -f "$f"; return 0
}
# Each component: name, a string that must appear in its command line, and its port.
mongo_pat="$local_dir/mongo"; ch_pat="$local_dir/ch/data"; s3_pat="$local_dir/s3/data"; tls_pat="red-team/tls-proxy.mjs"; server_pat="dev/red-team/stack.ts"
