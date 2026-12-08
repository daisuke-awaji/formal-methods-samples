#!/usr/bin/env bash
# SPEC A: TLA+ / TLC verification (formal part).
# Then: conformance (impl traces replayed against Inventory!Next by TLC).
set -u
source "${FMTOOLS:-/tmp/fmtools}/env.sh"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FORMAL="$HERE/formal"
EVID="$HERE/evidence"
META="${TMPDIR:-/tmp}/tlc-meta-a-$$"
mkdir -p "$EVID"

FAILURES=0
VERIFY_SECONDS=0
VERIFY_STATES=""
MUTANTS_TOTAL=0
MUTANTS_DETECTED=0
CONFORMANCE_TESTS=0
CONFORMANCE_PASSED=0

# Mutant name -> property (ERE) that must be reported as violated.
MUTANTS=(
  "NaiveWrite:(R1_NoOversell|R2_Conservation)"
  "ReleaseFromSold:R4_Transitions"
  "DoubleRelease:R2_Conservation"
  "NoRetryFairness:R8_Progress"
)

fail() { echo "FAIL: $*"; FAILURES=$((FAILURES + 1)); }

# run_tlc <dir> <module> <logfile> [workers]; prints elapsed seconds
run_tlc() {
  local dir="$1" mod="$2" log="$3" workers="${4:-auto}" t0 t1
  t0=$(date +%s.%N)
  (cd "$dir" && java -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC \
      -workers "$workers" -noGenerateSpecTE -metadir "$META/$mod" -config "$mod.cfg" "$mod.tla") \
      > "$log" 2>&1
  t1=$(date +%s.%N)
  awk -v a="$t0" -v b="$t1" 'BEGIN { printf "%.2f", b - a }'
}

# Correct models: module name -> constants (for reporting).
MODELS=(
  "MCInventory:Stock=2, Qty=<<1,1,2>>"
  "MCInventory3:Stock=3, Qty=<<1,2,2>>"
)

# Decide by TLC output text, not by java's exit code.
verify_correct_spec() {
  local entry mod desc log secs states
  for entry in "${MODELS[@]}"; do
    mod="${entry%%:*}"; desc="${entry#*:}"
    log="$EVID/tlc-$mod.log"
    secs=$(run_tlc "$FORMAL" "$mod" "$log")
    states=$(grep -Eo '[0-9,]+ distinct states found' "$log" | tail -1 | tr -d , | cut -d' ' -f1)
    VERIFY_SECONDS=$(awk -v a="$VERIFY_SECONDS" -v b="$secs" 'BEGIN { printf "%.2f", a + b }')
    VERIFY_STATES="${VERIFY_STATES:+$VERIFY_STATES; }$mod: ${states:-?} distinct states ($desc)"
    if grep -q 'No error has been found' "$log" \
       && ! grep -q 'Error:' "$log" && ! grep -Eq '(is|was) violated' "$log"; then
      echo "PASS: correct spec $mod ($desc): ${states} distinct states, ${secs}s"
    else
      fail "correct spec $mod did not pass (see $log)"
      grep -E 'Error:|violated' "$log" | head -5
    fi
  done
}

verify_mutants() {
  local entry mod prop log secs viol
  : > "$EVID/mutants-summary.txt"
  for entry in "${MUTANTS[@]}"; do
    mod="${entry%%:*}"; prop="${entry#*:}"
    log="$EVID/tlc-buggy-$mod.log"
    MUTANTS_TOTAL=$((MUTANTS_TOTAL + 1))
    secs=$(run_tlc "$FORMAL/buggy" "$mod" "$log" 1)
    viol=$(grep -E '(is|was) violated' "$log" | head -1)
    if grep -q 'Error:' "$log" && grep -Eq "$prop (is|was) violated" "$log" \
       && ! grep -q 'No error has been found' "$log"; then
      MUTANTS_DETECTED=$((MUTANTS_DETECTED + 1))
      echo "PASS: mutant $mod -> counterexample ($viol) ${secs}s"
      echo "$mod: $viol (trace states: $(grep -cE '^State [0-9]+:' "$log"))" >> "$EVID/mutants-summary.txt"
    else
      fail "mutant $mod: expected '$prop' violation, got: ${viol:-none} (see $log)"
      echo "$mod: NOT DETECTED (${viol:-none})" >> "$EVID/mutants-summary.txt"
    fi
  done
}

# Conformance: node:test suite (trace validation with TLC + unit tests).
run_conformance() {
  local log="$EVID/conformance.log" summary="$EVID/conformance-summary.txt"
  if ! (cd "$HERE" && node --test --test-reporter=spec test/conformance.test.js) > "$log" 2>&1; then
    fail "conformance tests failed (see $log)"
  fi
  CONFORMANCE_TESTS=$(grep -Eo '^ℹ tests [0-9]+' "$log" | grep -Eo '[0-9]+$')
  CONFORMANCE_PASSED=$(grep -Eo '^ℹ pass [0-9]+' "$log" | grep -Eo '[0-9]+$')
  CONFORMANCE_TESTS=${CONFORMANCE_TESTS:-0}; CONFORMANCE_PASSED=${CONFORMANCE_PASSED:-0}
  { grep -E '^# ' "$log"; grep -E '^(✔|✖) ' "$log"; } > "$summary"
  if [ "$CONFORMANCE_TESTS" -eq 0 ] || [ "$CONFORMANCE_PASSED" -ne "$CONFORMANCE_TESTS" ]; then
    fail "conformance: $CONFORMANCE_PASSED/$CONFORMANCE_TESTS passed"
  else
    echo "PASS: conformance $CONFORMANCE_PASSED/$CONFORMANCE_TESTS tests"
  fi
  grep -E '^# ' "$log" | sed 's/^# /  /'
}

loc() { cat "$@" 2>/dev/null | grep -cvE '^\s*$' || true; }

write_metrics() {
  local tlcver
  tlcver=$(grep -m1 -Eo 'TLC2 Version [^ ]+' "$EVID/tlc-MCInventory.log" | sed 's/TLC2 Version /TLC /')
  cat > "$EVID/metrics.json" <<EOF
{
  "sample": "a-tlaplus-inventory",
  "tool": "${tlcver:-TLC}",
  "verify_seconds": ${VERIFY_SECONDS:-0},
  "verify_size": "${VERIFY_STATES:-unknown}",
  "mutants_total": $MUTANTS_TOTAL,
  "mutants_detected": $MUTANTS_DETECTED,
  "conformance_tests": $CONFORMANCE_TESTS,
  "conformance_passed": $CONFORMANCE_PASSED,
  "loc_spec": $(loc "$HERE/SPEC.md"),
  "loc_formal": $(loc "$FORMAL"/*.tla "$FORMAL"/*.cfg),
  "loc_impl": $(loc "$HERE"/impl/*.js),
  "loc_test": $(loc "$HERE"/test/*.js)
}
EOF
}

main() {
  verify_correct_spec
  verify_mutants
  run_conformance
  write_metrics
  rm -rf "$META"
  echo "mutants detected: $MUTANTS_DETECTED/$MUTANTS_TOTAL"
  if [ "$FAILURES" -ne 0 ]; then echo "RESULT: FAIL ($FAILURES)"; exit 1; fi
  echo "RESULT: OK"
}

main "$@"
