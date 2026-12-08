"""Out-of-range or ill-typed inputs raise ValueError (SPEC: 入力)."""
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from procurement import AMOUNT_MAX, decide


@pytest.mark.parametrize("amount", [-1, -10**12, AMOUNT_MAX + 1, 10**15, 1.0, 1.5, "100", None, True, False])
def test_bad_amount(amount):
    with pytest.raises(ValueError):
        decide("Goods", amount, False, False)


@pytest.mark.parametrize("category", ["goods", "Other", "", None, 0])
def test_bad_category(category):
    with pytest.raises(ValueError):
        decide(category, 100, False, False)


@pytest.mark.parametrize("flag", [0, 1, "true", None])
def test_bad_flags(flag):
    with pytest.raises(ValueError):
        decide("Goods", 100, flag, False)
    with pytest.raises(ValueError):
        decide("Goods", 100, False, flag)


@pytest.mark.parametrize("amount", [0, AMOUNT_MAX])
def test_range_ends_accepted(amount):
    decide("Service", amount, False, False)


@settings(max_examples=300, derandomize=True, database=None)
@given(st.one_of(st.integers(max_value=-1), st.integers(min_value=AMOUNT_MAX + 1)))
def test_any_out_of_range_amount(amount):
    with pytest.raises(ValueError):
        decide("Construction", amount, False, False)
