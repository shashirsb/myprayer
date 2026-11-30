#!/usr/bin/env bash
# Measures the packaged verifier under constrained CPU/memory. Usage: benchmark.sh <image> [outfile]
# Workload: the model smoke check (loads all three models and runs one forward pass of each) = one cold per-request verification
# without a real face, so real latency with faces is higher and must be re-measured with consented test images before a host is chosen.
set -euo pipefail
image=${1:?image}; out=${2:-benchmark.json}
runs=${RUNS:-5}
configs=("1 1g" "1 2g" "2 2g" "2 4g")
echo '[' > "$out"; first=1
for cfg in "${configs[@]}"; do
  read -r cpus mem <<<"$cfg"
  for conc in 1 2; do
    times=(); peaks=()
    for _ in $(seq 1 "$runs"); do
      start=$(date +%s.%N)
      pids=(); tmp=$(mktemp -d)
      for j in $(seq 1 "$conc"); do
        ( docker run --rm --entrypoint sh --cpus "$cpus" --memory "$mem" --memory-swap "$mem" "$image" -c \
            '/opt/vision/bin/python photo-model/smoke.py >/dev/null && cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo 0' > "$tmp/$j" 2> "$tmp/$j.err"; echo $? > "$tmp/$j.rc" ) &
        pids+=($!)
      done
      wait "${pids[@]}"
      end=$(date +%s.%N)
      for j in $(seq 1 "$conc"); do [ "$(cat "$tmp/$j.rc")" = 0 ] || { echo "run failed (cpus=$cpus mem=$mem conc=$conc), possibly out of memory" >&2; failed=1; }; peaks+=("$(tail -1 "$tmp/$j")"); done
      times+=("$(echo "$end - $start" | bc -l)"); rm -rf "$tmp"
    done
    [ $first = 1 ] || echo ',' >> "$out"; first=0
    printf '{"cpus":%s,"memory":"%s","concurrency":%s,"runs":%s,"seconds":[%s],"peakBytes":[%s],"failures":%s}\n' \
      "$cpus" "$mem" "$conc" "$runs" "$(IFS=,; echo "${times[*]}")" "$(IFS=,; echo "${peaks[*]}")" "${failed:-0}" >> "$out"
    failed=0
  done
done
echo ']' >> "$out"; cat "$out"
