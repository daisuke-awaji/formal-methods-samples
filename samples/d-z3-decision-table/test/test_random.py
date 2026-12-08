"""Random differential test: implementation vs. decision-table evaluator (table_v1.json)."""
import os

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from dtable import CATEGORIES, Table
from procurement import AMOUNT_MAX, decide

TABLE = Table.load(os.path.join(os.path.dirname(__file__), "..", "formal", "table_v1.json"))
POINTS = sorted({x for v in TABLE.constants.values() for x in (v.values() if isinstance(v, dict) else [v])}
                | {0, AMOUNT_MAX})
EXAMPLES = int(os.environ.get("HYPOTHESIS_EXAMPLES", "3000"))

near_boundary = st.builds(lambda p, d: min(max(p + d, 0), AMOUNT_MAX), st.sampled_from(POINTS), st.integers(-3, 3))
amounts = st.one_of(st.integers(0, AMOUNT_MAX), st.integers(0, 200_000_000), near_boundary)


@settings(max_examples=EXAMPLES, derandomize=True, database=None, deadline=None, suppress_health_check=list(HealthCheck))
@given(st.sampled_from(CATEGORIES), amounts, st.booleans(), st.booleans())
def test_impl_matches_table(category, amount, urgent, sole_source):
    assert decide(category, amount, urgent, sole_source).value == TABLE.evaluate(category, amount, urgent, sole_source)
