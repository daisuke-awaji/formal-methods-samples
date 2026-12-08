#!/usr/bin/env bash
# SPEC D: verify the decision table with Z3, confirm every mutant is refuted, run conformance tests.
set -euo pipefail
source "${FMTOOLS:-/tmp/fmtools}/env.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"
EV="$HERE/evidence"
mkdir -p "$EV" "$EV/tmp"
export PYTHONDONTWRITEBYTECODE=1 HYPOTHESIS_STORAGE_DIRECTORY="$EV/tmp/hypothesis"
fail=0

echo "== 1. verify formal/table_v1.json (R1..R6)"
start=$(date +%s.%N)
python3 formal/check.py formal/table_v1.json --gen-cases "$EV/tmp/generated_cases.json" \
  --report "$EV/tmp/report_v1.json" | tee "$EV/verify_v1.log"
end=$(date +%s.%N)
if ! cmp -s "$EV/tmp/generated_cases.json" test/generated_cases.json; then
  if [ -f test/generated_cases.json ]; then echo "NOTE: test/generated_cases.json was stale; regenerated"; fi
  cp "$EV/tmp/generated_cases.json" test/generated_cases.json
fi

echo "== 2. mutants must be refuted"
total=0; detected=0
: > "$EV/mutants.log"
for m in formal/buggy/*.json; do
  total=$((total + 1))
  name="$(basename "$m" .json)"
  set +e
  python3 formal/check.py "$m" --report "$EV/tmp/report_${name}.json" > "$EV/mutant_${name}.log" 2>&1
  rc=$?
  set -e
  expected_ok=0
  if [ "$rc" -eq 1 ]; then
    python3 -c 'import json,sys; m=json.load(open(sys.argv[1])); r=json.load(open(sys.argv[2]))
missing=[x for x in m["expect_violations"] if x not in r["violations"]]
sys.exit(1 if missing else 0)' "$m" "$EV/tmp/report_${name}.json" && expected_ok=1
  fi
  if [ "$expected_ok" -eq 1 ]; then
    detected=$((detected + 1))
    echo "DETECTED $name: $(tail -1 "$EV/mutant_${name}.log")" | tee -a "$EV/mutants.log"
    grep -A1 '^\[FAIL\]' "$EV/mutant_${name}.log" | sed 's/^/    /' | tee -a "$EV/mutants.log"
  else
    echo "MISSED   $name (exit $rc; expected violations not all reported)" | tee -a "$EV/mutants.log"; fail=1
  fi
done

echo "== 3. conformance tests (pytest + hypothesis)"
set +e
python3 -m pytest -q -p no:cacheprovider test --junitxml="$EV/tmp/junit.xml" 2>&1 | tee "$EV/tests.log"
trc=${PIPESTATUS[0]}
set -e
[ "$trc" -eq 0 ] || fail=1

echo "== 4. metrics"
python3 - "$EV" "$total" "$detected" "$start" "$end" <<'PY'
import json, sys, glob, xml.etree.ElementTree as ET
ev, total, detected, start, end = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
import z3
rep = json.load(open(f"{ev}/tmp/report_v1.json"))
suite = ET.parse(f"{ev}/tmp/junit.xml").getroot()
suite = suite if suite.tag == "testsuite" else suite.find("testsuite")
tests = int(suite.get("tests")); bad = int(suite.get("failures")) + int(suite.get("errors")) + int(suite.get("skipped"))
def loc(pattern):
    n = 0
    for p in glob.glob(pattern, recursive=True):
        n += sum(1 for line in open(p, encoding="utf-8") if line.strip())
    return n
cases = json.load(open(f"{ev}/tmp/generated_cases.json"))["count"]
m = {
    "sample": "d-z3-decision-table",
    "tool": f"Z3 {z3.get_version_string()} (z3-solver, Python)",
    "verify_seconds": round(end - start, 3),
    "verify_size": f"{rep['queries']} Z3 queries for R1-R6 on table_v1 (incl. parametric R5 over symbolic constants); 7 rules; {cases} boundary/witness cases generated",
    "mutants_total": total,
    "mutants_detected": detected,
    "conformance_tests": tests,
    "conformance_passed": tests - bad,
    "loc_spec": loc("SPEC.md"),
    "loc_formal": loc("formal/*.py") + loc("formal/table_v1.json"),
    "loc_impl": loc("impl/*.py"),
    "loc_test": loc("test/*.py"),
}
json.dump(m, open(f"{ev}/metrics.json", "w"), indent=2, ensure_ascii=False)
open(f"{ev}/metrics.json", "a").write("\n")
print(json.dumps(m, indent=2, ensure_ascii=False))
PY

if [ "$detected" -ne "$total" ] || [ "$total" -lt 4 ]; then fail=1; fi
if [ "$fail" -eq 0 ]; then echo "RESULT: PASS (mutants $detected/$total, tests ok)"; else echo "RESULT: FAIL"; fi
exit $fail
