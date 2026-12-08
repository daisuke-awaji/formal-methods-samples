"""R1-R6 conformance: every Z3-generated boundary/witness case must match the implementation."""
import json
import os

import pytest

from procurement import decide

CASES_PATH = os.path.join(os.path.dirname(__file__), "generated_cases.json")
with open(CASES_PATH, encoding="utf-8") as f:
    CASES = json.load(f)["cases"]


def _id(c):
    return f"{c['origin']}-{c['category']}-{c['amount']}-u{int(c['urgent'])}s{int(c['sole_source'])}"


def test_cases_cover_every_rule_and_constant():
    origins = {c["origin"] for c in CASES}
    for rule in ("T1", "T2", "T3", "T4", "T5", "T6", "T7"):
        assert f"witness:{rule}" in origins
    for label in ("S(Goods)", "S(Service)", "S(Construction)", "Q(Goods)", "Q(Service)", "Q(Construction)", "E", "D"):
        for tag in ("-1", "", "+1"):
            assert f"boundary:{label}{tag}" in origins, label + tag


@pytest.mark.parametrize("case", CASES, ids=[_id(c) for c in CASES])
def test_generated_case(case):
    got = decide(case["category"], case["amount"], case["urgent"], case["sole_source"])
    assert got.value == case["expected"]
