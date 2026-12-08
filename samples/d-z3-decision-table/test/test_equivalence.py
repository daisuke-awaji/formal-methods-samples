"""Optional: Z3 proof that the implementation's if-chain (hand-transcribed below) equals the table.

The transcription of impl/procurement.py into Z3 is MANUAL; if the two drift apart this proof says
nothing about the real code. The random and boundary tests guard against that drift.
"""
import os

import z3

import procurement as P
from dtable import CATEGORIES, Table, Z3Model

TABLE = Table.load(os.path.join(os.path.dirname(__file__), "..", "formal", "table_v1.json"))


def impl_as_z3(m):
    """Mirror of procurement.decide: returns a Z3 string-valued term."""
    cat = m.category
    quot = z3.If(cat == m.cat_const["Goods"], z3.IntVal(P.QUOTATION_LIMIT[P.Category.GOODS]),
                 z3.If(cat == m.cat_const["Service"], z3.IntVal(P.QUOTATION_LIMIT[P.Category.SERVICE]),
                       z3.IntVal(P.QUOTATION_LIMIT[P.Category.CONSTRUCTION])))
    small = z3.If(cat == m.cat_const["Goods"], z3.IntVal(P.SMALL_LIMIT[P.Category.GOODS]),
                  z3.If(cat == m.cat_const["Service"], z3.IntVal(P.SMALL_LIMIT[P.Category.SERVICE]),
                        z3.IntVal(P.SMALL_LIMIT[P.Category.CONSTRUCTION])))
    a, S = m.amount, z3.StringVal
    return z3.If(a <= small, S("SmallDirect"),
           z3.If(z3.And(m.urgent, a <= P.EMERGENCY_LIMIT), S("EmergencyDirect"),
           z3.If(m.sole_source, S("SoleDirect"),
           z3.If(a <= quot, S("Quotation"),
           z3.If(z3.And(cat == m.cat_const["Construction"], a <= P.DESIGNATED_LIMIT), S("DesignatedTender"),
                 S("GeneralTender"))))))


def table_as_z3(m):
    out = z3.StringVal("NoRule")
    for r, c in reversed(list(zip(TABLE.rules, m.rule_conds()))):
        out = z3.If(c, z3.StringVal(r["then"]), out)
    return out


def test_impl_equivalent_to_table():
    m = Z3Model(TABLE)
    s = z3.Solver()
    s.add(m.domain(), impl_as_z3(m) != table_as_z3(m))
    r = s.check()
    assert r == z3.unsat, f"impl differs from table at {m.decode(s.model()) if r == z3.sat else r}"


def test_impl_constants_match_table():
    for c in CATEGORIES:
        assert P.SMALL_LIMIT[P.Category(c)] == TABLE.const_value("S", c)
        assert P.QUOTATION_LIMIT[P.Category(c)] == TABLE.const_value("Q", c)
    assert P.EMERGENCY_LIMIT == TABLE.const_value("E", "Goods")
    assert P.DESIGNATED_LIMIT == TABLE.const_value("D", "Goods")
    assert P.AMOUNT_MAX == TABLE.amount_max and TABLE.amount_min == 0
