"""Contract-method decision (SPEC D), hand-written independently of the table JSON."""
from enum import Enum

AMOUNT_MAX = 1_000_000_000_000
EMERGENCY_LIMIT = 50_000_000
DESIGNATED_LIMIT = 100_000_000


class Category(str, Enum):
    GOODS = "Goods"
    SERVICE = "Service"
    CONSTRUCTION = "Construction"


class Method(str, Enum):
    SMALL_DIRECT = "SmallDirect"
    QUOTATION = "Quotation"
    DESIGNATED_TENDER = "DesignatedTender"
    GENERAL_TENDER = "GeneralTender"
    SOLE_DIRECT = "SoleDirect"
    EMERGENCY_DIRECT = "EmergencyDirect"


SMALL_LIMIT = {Category.GOODS: 500_000, Category.SERVICE: 1_000_000, Category.CONSTRUCTION: 2_000_000}
QUOTATION_LIMIT = {Category.GOODS: 5_000_000, Category.SERVICE: 10_000_000, Category.CONSTRUCTION: 20_000_000}


def _category(value):
    try:
        return Category(value)
    except ValueError:
        raise ValueError(f"unknown category: {value!r}") from None


def _amount(value):
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"amount must be an integer: {value!r}")
    if not 0 <= value <= AMOUNT_MAX:
        raise ValueError(f"amount out of range 0..{AMOUNT_MAX}: {value}")
    return value


def _flag(name, value):
    if not isinstance(value, bool):
        raise ValueError(f"{name} must be a bool: {value!r}")
    return value


def decide(category, amount, urgent, sole_source) -> Method:
    category = _category(category)
    amount = _amount(amount)
    urgent = _flag("urgent", urgent)
    sole_source = _flag("sole_source", sole_source)

    if amount <= SMALL_LIMIT[category]:
        return Method.SMALL_DIRECT
    if urgent and amount <= EMERGENCY_LIMIT:
        return Method.EMERGENCY_DIRECT
    if sole_source:
        return Method.SOLE_DIRECT
    if amount <= QUOTATION_LIMIT[category]:
        # urgent is False here: urgent with amount <= Q(c) < E returned EmergencyDirect above
        return Method.QUOTATION
    if category is Category.CONSTRUCTION and amount <= DESIGNATED_LIMIT:
        return Method.DESIGNATED_TENDER
    return Method.GENERAL_TENDER
