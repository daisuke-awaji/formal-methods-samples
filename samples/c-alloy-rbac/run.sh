#!/usr/bin/env bash
# C：問い合わせチケットの権限モデル（Alloy 6）— 検証・変異・照合テストを 1 コマンドで実行する
set -uo pipefail
cd "$(dirname "$0")"
source "${FMTOOLS:-/tmp/fmtools}/env.sh"

HERE=$(pwd)
EV="$HERE/evidence"
TMP="$EV/tmp"
ENUM_CMD="${ENUM_CMD:-Enumerate}"     # Enumerate=Ticket 3 以下 / Enumerate2=2 以下 / Enumerate1=ちょうど 1
TRACE_N="${TRACE_N:-400}"
mkdir -p "$EV" "$TMP"
for d in verify mut enum traces cex; do
  [ -d "$TMP/$d" ] && find "$TMP/$d" -mindepth 1 -delete
  mkdir -p "$TMP/$d"
done
mkdir -p "$EV/counterexamples"
find "$EV/counterexamples" -mindepth 1 -delete
FAIL=0
fail() { echo "FAIL: $*" | tee -a "$EV/summary.txt"; FAIL=1; }
: > "$EV/summary.txt"
alloy() { java -jar "$ALLOY_JAR" exec "$@" 2>&1 | grep -v 'findPlatform unknown' | tr -d '\b'; }
now() { date +%s.%N; }

STATIC_CHECKS="R1_CustomerOnlyOwn R2_ClosedOnlyViewReopenDelete R3_AgentOnlyOwnTeam R4_DeleteReopenAdminOnly R5_AssignTargetInTeam R6_SomeoneCanClose R7_EditorIsOwnerAssigneeOrAdmin"
DYN_CHECKS="R8_D1Preserved R9_OnlyAdminReopens R2_Reachable R3_Reachable R5_Reachable"

# 出力の 1 行（"NN. check NAME ... UNSAT|SAT"）から結果を取り出す
result_of() { grep -E "^[0-9]+\. (check|run) +$2 " "$1" | awk '{print $NF}'; }

# ---------- 1. 正しい形式仕様 ----------
echo "== 1. verify formal/ (correct spec)" | tee -a "$EV/summary.txt"
T0=$(now)
for f in static dynamic; do
  alloy -f -t text -o "$TMP/verify/$f" "formal/$f.als" > "$EV/verify-$f.txt"
done
T1=$(now)
VERIFY_SECONDS=$(python3 -c "print(round($T1 - $T0, 2))")
for c in $STATIC_CHECKS; do
  r=$(result_of "$EV/verify-static.txt" "$c"); echo "  static  $c: ${r:-MISSING}" | tee -a "$EV/summary.txt"
  [ "$r" = "UNSAT" ] || fail "correct spec: $c expected UNSAT (no counterexample), got '${r:-MISSING}'"
done
for c in $DYN_CHECKS; do
  r=$(result_of "$EV/verify-dynamic.txt" "$c"); echo "  dynamic $c: ${r:-MISSING}" | tee -a "$EV/summary.txt"
  [ "$r" = "UNSAT" ] || fail "correct spec: $c expected UNSAT, got '${r:-MISSING}'"
done
for c in Sanity; do
  r=$(result_of "$EV/verify-static.txt" "$c"); [ "$r" = "SAT" ] || fail "run $c expected SAT, got '${r:-MISSING}'"
done
for c in Lifecycle SampleTraces; do
  r=$(result_of "$EV/verify-dynamic.txt" "$c"); [ "$r" = "SAT" ] || fail "run $c expected SAT, got '${r:-MISSING}'"
done
echo "  runs Sanity/Lifecycle/SampleTraces: SAT (non-vacuous)" | tee -a "$EV/summary.txt"

# ---------- 2. 変異 ----------
echo "== 2. mutants (formal/buggy/*.als replaces rules.als)" | tee -a "$EV/summary.txt"
declare -A TARGET=(
  [M1_agent_edit_closed]="R2_ClosedOnlyViewReopenDelete"
  [M2_assign_no_team_check]="R5_AssignTargetInTeam R8_D1Preserved"
  [M3_view_assignee_cross_team]="R3_Reachable"
  [M4_customer_no_close]="R6_SomeoneCanClose"
  [M5_assignee_reopen]="R4_DeleteReopenAdminOnly R9_OnlyAdminReopens"
)
MUT_TOTAL=0; MUT_DET=0
: > "$EV/mutants.txt"
for mf in formal/buggy/*.als; do
  m=$(basename "$mf" .als)
  MUT_TOTAL=$((MUT_TOTAL+1))
  src="$TMP/mut/$m/src"; mkdir -p "$src"
  cp formal/world.als formal/static.als formal/dynamic.als "$src/"
  cp "$mf" "$src/rules.als"
  alloy -f -t text -o "$TMP/mut/$m/static" "$src/static.als" > "$TMP/mut/$m/static.log"
  alloy -f -t text -o "$TMP/mut/$m/dynamic" "$src/dynamic.als" > "$TMP/mut/$m/dynamic.log"
  {
    echo "### $m  (target: ${TARGET[$m]:-?})"
    for d in static dynamic; do grep -E '^[0-9]+\. check' "$TMP/mut/$m/$d.log" | sed "s|^|$d: |"; done
  } >> "$EV/mutants.txt"
  ok=1
  if [ -z "${TARGET[$m]:-}" ]; then ok=0; fail "$m: no target assert registered in run.sh"; fi
  for c in ${TARGET[$m]:-}; do
    r=$(result_of "$TMP/mut/$m/static.log" "$c"); [ -n "$r" ] || r=$(result_of "$TMP/mut/$m/dynamic.log" "$c")
    if [ "$r" = "SAT" ]; then echo "  $m: $c -> counterexample (SAT)" | tee -a "$EV/summary.txt"
    else ok=0; fail "$m: target $c expected counterexample (SAT), got '${r:-MISSING}'"; fi
  done
  [ $ok = 1 ] && MUT_DET=$((MUT_DET+1))
  for c in $STATIC_CHECKS $DYN_CHECKS; do
    for d in static dynamic; do
      s="$TMP/mut/$m/$d/$c-solution-0.txt"
      [ -f "$s" ] && cp "$s" "$EV/counterexamples/${m}__${c}.txt"
    done
  done
done

# ---------- 3. 照合テスト ----------
echo "== 3. conformance tests" | tee -a "$EV/summary.txt"
T2=$(now)
alloy -f -q -r 0 -t text -c "$ENUM_CMD" -o "$TMP/enum" formal/enum.als > "$EV/enum.log"
T3=$(now)
ENUM_SECONDS=$(python3 -c "print(round($T3 - $T2, 2))")
node test/lib/build-oracle.js "$TMP/enum" "$ENUM_CMD" "$TMP/oracle.jsonl" | tee "$EV/enum-count.json" || fail "build-oracle failed"
alloy -f -q -r "$TRACE_N" -t text -c SampleTraces -o "$TMP/traces" formal/dynamic.als > "$EV/traces.log"
ORACLE="$TMP/oracle.jsonl" CONF_SUMMARY="$EV/conformance-summary.json" \
TRACES="$TMP/traces" TRACE_SUMMARY="$EV/traces-summary.json" \
CEX="$EV/counterexamples" \
  node --test --test-reporter=tap test/*.test.js > "$EV/test-results.tap" 2>&1
TEST_RC=$?
grep -E '^# (tests|pass|fail)' "$EV/test-results.tap" | tee -a "$EV/summary.txt"
[ $TEST_RC = 0 ] || fail "node --test exited $TEST_RC (see evidence/test-results.tap)"
TESTS=$(awk '/^# tests/{print $3}' "$EV/test-results.tap")
PASSED=$(awk '/^# pass/{print $3}' "$EV/test-results.tap")

# ---------- 4. metrics.json ----------
loc() { cat "$@" | grep -cvE '^[[:space:]]*$'; }
DEC=$(node -e "const s=require('$EV/conformance-summary.json');console.log(s.decisions)" 2>/dev/null || echo 0)
INST=$(node -e "const s=require('$EV/conformance-summary.json');console.log(s.instances)" 2>/dev/null || echo 0)
STEPS=$(node -e "const s=require('$EV/traces-summary.json');console.log(s.traces+' traces / '+s.events+' events')" 2>/dev/null || echo "?")
ALLOY_VER=$(python3 -c "import zipfile,sys;m=zipfile.ZipFile(sys.argv[1]).read('META-INF/MANIFEST.MF').decode();print(next((l.split(': ',1)[1].strip() for l in m.splitlines() if l.startswith('Bundle-Version')),'6'))" "$ALLOY_JAR" 2>/dev/null)
cat > "$EV/metrics.json" <<EOF
{
  "sample": "c-alloy-rbac",
  "tool": "Alloy ${ALLOY_VER:-6} (SAT4J)",
  "verify_seconds": $VERIFY_SECONDS,
  "verify_size": "12 checks (7 static R1-R7 + 5 temporal R8,R9,R2/R3/R5 reachable) for 4 User, 2 Team, 3 Ticket (temporal 1..8 steps), all UNSAT; enumeration $ENUM_CMD: $INST instances in ${ENUM_SECONDS}s -> $DEC can() decisions compared; apply replay: $STEPS",
  "mutants_total": $MUT_TOTAL,
  "mutants_detected": $MUT_DET,
  "conformance_tests": ${TESTS:-0},
  "conformance_passed": ${PASSED:-0},
  "loc_spec": $(loc SPEC.md),
  "loc_formal": $(loc formal/*.als),
  "loc_impl": $(loc impl/*.js),
  "loc_test": $(loc test/*.js test/lib/*.js)
}
EOF
cat "$EV/metrics.json"

if [ $FAIL = 0 ]; then echo "ALL OK" | tee -a "$EV/summary.txt"; exit 0; fi
echo "FAILED" | tee -a "$EV/summary.txt"; exit 1
