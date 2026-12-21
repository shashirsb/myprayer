#!/usr/bin/env bash
# Stops the Red Team stack without touching any data (a later start.sh is a restart). Only processes this tool started are stopped.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
rc=0
stop_owned server "$server_pat" || rc=1; stop_owned tls "$tls_pat" || rc=1
stop_owned s3 "$s3_pat" || rc=1; stop_owned clickhouse "$ch_pat" || rc=1; stop_owned mongo "$mongo_pat" || rc=1
[ $rc -eq 0 ] && echo "Red Team stack stopped. Data kept." ; exit $rc
