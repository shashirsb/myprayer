#!/usr/bin/env bash
# Judges a TAP report from `npm run test:tap` together with the test process's own exit status. Portable (Bash 3.2, BSD awk/grep).
#   tap-summary.sh <tap-file> <test-process-exit-status>
# Exit 0: process exited 0 and the counters show tests>0, no failures, no cancelled, no skipped assertions (TODOs are reported, never hidden).
# Exit 1: the run is not clean (the reason is printed). Exit 3: required counters are missing, i.e. the output is not TAP or the run did not finish.
file=${1:?tap file}; code=${2:?test process exit status}
count() { grep -E "^# $1 [0-9]+\$" "$file" 2>/dev/null | tail -n 1 | awk '{print $3}'; }
missing=""; for k in tests pass fail cancelled skipped todo; do v=$(count "$k"); [ -n "$v" ] || missing="$missing $k"; eval "n_$k=\${v:-}"; done
if [ -n "$missing" ]; then
  echo "TAP counters missing:$missing. The report is not TAP or the run did not finish (test process exit status $code). First lines of output:"
  head -n 5 "$file" 2>/dev/null | cut -c1-160; exit 3
fi
echo "counters: tests $n_tests pass $n_pass fail $n_fail cancelled $n_cancelled skipped $n_skipped todo $n_todo; test process exit status $code"
bad=0
[ "$code" = 0 ] || { echo "NOT CLEAN: the test process exited with status $code"; bad=1; }
[ "$n_tests" -gt 0 ] || { echo "NOT CLEAN: no tests ran"; bad=1; }
[ "$n_fail" = 0 ] || { echo "NOT CLEAN: $n_fail failing"; bad=1; }
[ "$n_cancelled" = 0 ] || { echo "NOT CLEAN: $n_cancelled cancelled"; bad=1; }
[ "$n_skipped" = 0 ] || { echo "NOT CLEAN: $n_skipped skipped (skipped assertions are not allowed)"; bad=1; }
exit "$bad"
