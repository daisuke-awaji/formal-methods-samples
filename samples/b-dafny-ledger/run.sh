#!/usr/bin/env bash
# Sample B (Dafny ledger): verify, check mutants, regenerate JS, run conformance tests.
set -euo pipefail
source "${FMTOOLS:-/tmp/fmtools}/env.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"
EV="$HERE/evidence"
TMP="$EV/tmp"
rm -rf "$TMP"
mkdir -p "$EV" "$TMP"
fail() { echo "FAIL: $*" >&2; exit 1; }

DAFNY_VER="$(dafny --version | cut -d+ -f1)"

echo "== 0. forbidden constructs (assume / {:verify false} / {:axiom})"
if grep -nE '\bassume\b|\{:[[:space:]]*verify[[:space:]]+false|\{:[[:space:]]*axiom' formal/Ledger.dfy formal/buggy/*.dfy > "$EV/forbidden.txt"; then
  cat "$EV/forbidden.txt"; fail "forbidden construct found"
fi
echo "none found" | tee "$EV/forbidden.txt"

echo "== 1. verify formal/Ledger.dfy"
t0=$(date +%s.%N)
if ! dafny verify formal/Ledger.dfy > "$EV/verify.log" 2>&1; then
  cat "$EV/verify.log"; fail "correct spec did not verify"
fi
t1=$(date +%s.%N)
cat "$EV/verify.log"
VERIFIED="$(grep -oE 'finished with [0-9]+ verified, 0 errors' "$EV/verify.log" | grep -oE '[0-9]+' | head -1)"
[ -n "$VERIFIED" ] || fail "could not parse verifier summary"
VERIFY_SECONDS="$(python3 -c "print(round($t1-$t0,2))")"
dafny verify --isolate-assertions formal/Ledger.dfy > "$EV/verify-isolated.log" 2>&1 || fail "isolated verification failed"
OBLIGATIONS="$(grep -oE 'finished with [0-9]+ verified, 0 errors' "$EV/verify-isolated.log" | grep -oE '[0-9]+' | head -1)"
echo "isolated assertions: $OBLIGATIONS verified, 0 errors"

echo "== 2. mutants must fail verification, on the requirement they target"
# mutant name -> regex the reported failing clause must match
declare -A EXPECT=(
  [M1_no_same_account_check]='r == SameAccount|Sum\(bal\) == Sum\(old\(bal\)\)|from != to'
  [M2_bsearch_hi_mid_minus_1]='seqNo >= s|seqNo < s|0 <= lo <= hi|decreases'
  [M3_withdraw_strict_gt]='old\(bal\)\[id\] >= amount\) ==> r == Ok|old\(bal\)\[id\] >= amount ==> r == Ok'
  [M4_failure_appends_history]='r != Ok ==> bal == old\(bal\) && hist == old\(hist\)|Replay\(hist, i\)'
)
: > "$EV/mutants.txt"
total=0; detected=0
for m in formal/buggy/*.dfy; do
  name="$(basename "$m" .dfy)"
  total=$((total+1))
  log="$EV/mutant-$name.log"
  if dafny verify "$m" > "$log" 2>&1; then
    echo "$name: NOT DETECTED (verified)" | tee -a "$EV/mutants.txt"
  elif [ -z "${EXPECT[$name]:-}" ]; then
    echo "$name: no expected-failure pattern registered in run.sh" | tee -a "$EV/mutants.txt"
  elif grep -qE 'could not be proved|might not|cannot prove|decreases' "$log" \
       && grep -qE 'finished with [0-9]+ verified, [1-9][0-9]* errors?' "$log" \
       && grep -E '^ *[0-9]+ \|' "$log" | grep -qE "${EXPECT[$name]}"; then
    detected=$((detected+1))
    errs="$(grep -oE 'finished with [0-9]+ verified, [0-9]+ errors?' "$log")"
    echo "$name: DETECTED ($errs)" | tee -a "$EV/mutants.txt"
    grep -E 'Error:|Related location|^ *[0-9]+ \|' "$log" | sed 's/^/    /' | tee -a "$EV/mutants.txt"
  else
    echo "$name: FAILED BUT NOT ON THE TARGETED REQUIREMENT (or parse/resolution error)" | tee -a "$EV/mutants.txt"
    cat "$log"
  fi
done
[ "$total" -ge 2 ] || fail "need at least 2 mutants"
[ "$detected" -eq "$total" ] || fail "only $detected/$total mutants detected"

echo "== 3. regenerate JavaScript and compare with committed impl/generated/Ledger.js"
dafny translate js formal/Ledger.dfy --include-runtime --no-verify --output "$TMP/Ledger" > "$EV/translate.log" 2>&1 \
  || { cat "$EV/translate.log"; fail "translation failed"; }
if ! diff -u impl/generated/Ledger.js "$TMP/Ledger.js" > "$EV/generated.diff"; then
  head -50 "$EV/generated.diff"; fail "impl/generated/Ledger.js is stale; regenerate with: dafny translate js formal/Ledger.dfy --include-runtime --output impl/generated/Ledger"
fi
echo "generated code is up to date" | tee -a "$EV/translate.log"

echo "== 4. conformance tests (node:test, no external packages: NODE_PATH unset)"
set +e
env -u NODE_PATH node --test --test-reporter=tap test/requirements.test.js test/conformance.test.js > "$EV/tests.tap" 2>&1
rc=$?
set -e
grep -E '^# (tests|pass|fail|differential-stats)' "$EV/tests.tap" || true
[ "$rc" -eq 0 ] || { grep -E '^not ok|error:' -A5 "$EV/tests.tap" | head -60; fail "tests failed"; }
TESTS="$(grep -E '^# tests ' "$EV/tests.tap" | awk '{print $3}')"
PASSED="$(grep -E '^# pass ' "$EV/tests.tap" | awk '{print $3}')"
STATS="$(grep -oE '# differential-stats .*' "$EV/tests.tap" | sed 's/# differential-stats //')"
[ -n "$STATS" ] || fail "differential stats missing"

echo "== 5. metrics"
loc() { cat "$@" | grep -cvE '^[[:space:]]*$' ; }
python3 - "$EV/metrics.json" <<PY
import json, sys
stats = json.loads('''$STATS''')
m = {
  "sample": "b-dafny-ledger",
  "tool": "Dafny $DAFNY_VER (Z3 $(z3 --version | awk '{print $3}'))",
  "verify_seconds": $VERIFY_SECONDS,
  "verify_size": "$VERIFIED verification tasks / $OBLIGATIONS isolated assertions (proof obligations), 0 errors",
  "mutants_total": $total,
  "mutants_detected": $detected,
  "conformance_tests": $TESTS,
  "conformance_passed": $PASSED,
  "random_sequences": stats["sequences"],
  "random_operations": stats["ops"],
  "loc_spec": $(loc SPEC.md),
  "loc_formal": $(loc formal/Ledger.dfy),
  "loc_impl": $(loc impl/ledger.js impl/bignumber-shim.js),
  "loc_test": $(loc test/*.js),
}
json.dump(m, open(sys.argv[1], "w"), indent=2, ensure_ascii=False)
open(sys.argv[1], "a").write("\n")
print(json.dumps(m, indent=2, ensure_ascii=False))
PY
rm -rf "$TMP"
echo "OK: b-dafny-ledger (verified $VERIFIED, mutants $detected/$total, tests $PASSED/$TESTS)"
