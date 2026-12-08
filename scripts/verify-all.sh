#!/usr/bin/env bash
# Runs every samples/*/run.sh and prints a summary. Exit 0 only if all pass.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "${FMTOOLS:-/tmp/fmtools}/env.sh"
fail=0
for d in "$ROOT"/samples/*/; do
  name="$(basename "$d")"
  [ -x "$d/run.sh" ] || { echo "SKIP $name (no run.sh)"; continue; }
  start=$(date +%s)
  if (cd "$d" && ./run.sh); then status=PASS; else status=FAIL; fail=1; fi
  echo "$status $name ($(( $(date +%s) - start ))s)"
done
python3 "$ROOT/scripts/summarize.py" || fail=1
exit $fail
