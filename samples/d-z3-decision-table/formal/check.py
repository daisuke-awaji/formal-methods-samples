#!/usr/bin/env python3
"""Z3 checker for decision tables (SPEC D, R1..R6).

usage: check.py TABLE.json [--gen-cases OUT.json] [--report OUT.json]
exit 0 if every requirement holds, 1 if any is violated, 2 on malformed table.
"""
import argparse
import itertools
import json
import os
import sys
import time

import z3

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dtable import CATEGORIES, Table, TableError, Z3Model  # noqa: E402

SEVERITY = {"SmallDirect": 0, "Quotation": 1, "DesignatedTender": 2, "GeneralTender": 3}
PARAM_CONSTS = ("S", "Q")
SCALAR_CONSTS = ("E", "D")


class Checker:
    def __init__(self, table):
        self.t = table
        self.queries = 0
        self.violations = []
        self.results = []

    def solve(self, *fs):
        s = z3.Solver()
        s.add(*fs)
        self.queries += 1
        r = s.check()
        if r == z3.unknown:
            raise RuntimeError(f"Z3 returned unknown: {s.reason_unknown()}")
        return s.model() if r == z3.sat else None

    def hits(self, inp):
        return [r["id"] for r in self.t.matching_rules(inp["category"], inp["amount"], inp["urgent"], inp["sole_source"])]

    def fmt(self, inp):
        return (f"category={inp['category']} amount={inp['amount']:,} "
                f"urgent={inp['urgent']} sole_source={inp['sole_source']} -> rules {self.hits(inp) or '[]'}")

    def record(self, req, ok, detail, cex=None):
        self.results.append({"req": req, "ok": ok, "detail": detail, "counterexample": cex})
        tag = "PASS" if ok else "FAIL"
        print(f"[{tag}] {req}: {detail}")
        if cex is not None:
            print(f"       counterexample: {self.fmt(cex)}")
            self.violations.append(req)

    # R1 ------------------------------------------------------------------
    def r1(self):
        m = Z3Model(self.t)
        mdl = self.solve(m.domain(), z3.Not(z3.Or(m.rule_conds())))
        if mdl is None:
            self.record("R1", True, "every input in range matches at least one rule (unsat: no gap)")
        else:
            self.record("R1", False, "gap: an input matches no rule", m.decode(mdl))

    # R2 ------------------------------------------------------------------
    def r2(self):
        m = Z3Model(self.t)
        conds = m.rule_conds()
        ok = True
        for (i, a), (j, b) in itertools.combinations(enumerate(conds), 2):
            mdl = self.solve(m.domain(), a, b)
            if mdl is not None:
                ok = False
                ri, rj = self.t.rules[i]["id"], self.t.rules[j]["id"]
                self.record("R2", False, f"overlap: {ri} and {rj} both match", m.decode(mdl))
        if ok:
            n = len(conds) * (len(conds) - 1) // 2
            self.record("R2", True, f"no two rules overlap ({n} pairs unsat)")

    # R3 ------------------------------------------------------------------
    def r3(self):
        m1, m2 = Z3Model(self.t, "_1"), Z3Model(self.t, "_2")
        base = [m1.domain(), m2.domain(), m1.category == m2.category,
                z3.Not(m1.urgent), z3.Not(m1.sole_source), z3.Not(m2.urgent), z3.Not(m2.sole_source)]
        ok = True
        c1, c2 = m1.rule_conds(), m2.rule_conds()
        for i, r in enumerate(self.t.rules):
            if r["then"] not in SEVERITY:
                mdl = self.solve(*base[:1], z3.Not(m1.urgent), z3.Not(m1.sole_source), c1[i])
                if mdl is not None:
                    ok = False
                    self.record("R3", False, f"{r['id']} yields {r['then']} (outside the severity order) "
                                "with urgent=sole_source=false", m1.decode(mdl))
        for i, ri in enumerate(self.t.rules):
            for j, rj in enumerate(self.t.rules):
                if ri["then"] not in SEVERITY or rj["then"] not in SEVERITY:
                    continue
                if SEVERITY[ri["then"]] <= SEVERITY[rj["then"]]:
                    continue
                mdl = self.solve(*base, m1.amount < m2.amount, c1[i], c2[j])
                if mdl is not None:
                    ok = False
                    a, b = m1.decode(mdl), m2.decode(mdl)
                    self.record("R3", False, f"severity drops: {ri['id']}({ri['then']}) at {a['amount']:,} "
                                f"but {rj['id']}({rj['then']}) at larger {b['amount']:,}", a)
                    print(f"       and:            {self.fmt(b)}")
        if ok:
            self.record("R3", True, "with urgent=sole_source=false the method never gets less strict as amount grows")

    # R4 ------------------------------------------------------------------
    def r4(self):
        m = Z3Model(self.t)
        conds = m.rule_conds()
        bounds = {"EmergencyDirect": ("E", m.const_expr("E")), "SmallDirect": ("S(c)", m.const_expr("S"))}
        ok = True
        for i, r in enumerate(self.t.rules):
            if r["then"] in bounds:
                label, bound = bounds[r["then"]]
                mdl = self.solve(m.domain(), conds[i], m.amount > bound)
                if mdl is not None:
                    ok = False
                    self.record("R4", False, f"{r['id']} yields {r['then']} with amount > {label}", m.decode(mdl))
        if ok:
            self.record("R4", True, "EmergencyDirect only when amount <= E, SmallDirect only when amount <= S(c)")

    # R5 ------------------------------------------------------------------
    def r5(self):
        bad = []
        for c in CATEGORIES:
            s, q, e, d = (self.t.const_value(k, c) for k in ("S", "Q", "E", "D"))
            if not (s < q < e < d):
                bad.append(f"{c}: S={s:,} Q={q:,} E={e:,} D={d:,}")
        if bad:
            self.record("R5", False, "constant premise S(c) < Q(c) < E < D broken: " + "; ".join(bad))
            self.violations.append("R5")
        else:
            self.record("R5", True, "S(c) < Q(c) < E < D for every category")
        self.r5_parametric()

    def r5_parametric(self):
        """R1/R2 hold for ANY constants satisfying the premise (constants made symbolic)."""
        sym = {}
        for k in PARAM_CONSTS:
            sym[k] = {c: z3.Int(f"{k}_{c}") for c in CATEGORIES}
        for k in SCALAR_CONSTS:
            sym[k] = z3.Int(k)
        m = Z3Model(self.t)
        orig = m.const_expr

        def const_expr(name):
            if name not in sym:
                return orig(name)
            v = sym[name]
            if not isinstance(v, dict):
                return v
            e = v[CATEGORIES[-1]]
            for c in reversed(CATEGORIES[:-1]):
                e = z3.If(m.category == m.cat_const[c], v[c], e)
            return e
        m.const_expr = const_expr
        links = {
            "S(c) < Q(c)": z3.And([sym["S"][c] < sym["Q"][c] for c in CATEGORIES]),
            "Q(c) < E": z3.And([sym["Q"][c] < sym["E"] for c in CATEGORIES]),
            "E < D": sym["E"] < sym["D"],
        }
        in_range = z3.And([z3.And(self.t.amount_min <= x, x <= self.t.amount_max)
                           for k in PARAM_CONSTS for x in sym[k].values()] +
                          [z3.And(self.t.amount_min <= sym[k], sym[k] <= self.t.amount_max) for k in SCALAR_CONSTS])
        premise = z3.And(list(links.values()))
        conds = m.rule_conds()
        gap = z3.Not(z3.Or(conds))
        overlap = z3.Or([z3.And(a, b) for a, b in itertools.combinations(conds, 2)])
        bad = z3.Or(gap, overlap)
        names = {str(x) for k in PARAM_CONSTS for x in sym[k].values()} | set(SCALAR_CONSTS)

        def describe(mdl):
            inp = m.decode(mdl)
            consts = ", ".join(f"{d}={mdl[d].as_long():,}" for d in sorted(mdl.decls(), key=str) if str(d) in names)
            vals = [mdl.eval(c, model_completion=True) for c in conds]
            hit = [r["id"] for r, v in zip(self.t.rules, vals) if z3.is_true(v)]
            return f"constants {{{consts}}}; input category={inp['category']} amount={inp['amount']:,} " \
                   f"urgent={inp['urgent']} sole_source={inp['sole_source']} -> rules {hit}"

        mdl = self.solve(m.domain(), in_range, premise, bad)
        if mdl is None:
            self.record("R5", True, "parametric: R1 and R2 hold for EVERY choice of constants satisfying the premise")
        else:
            self.results.append({"req": "R5", "ok": False, "detail": "parametric: rules wrong even under premise",
                                 "counterexample": describe(mdl)})
            print("[FAIL] R5: parametric: R1/R2 fail even under the premise (structural bug in the rules)")
            print(f"       counterexample: {describe(mdl)}")
            self.violations.append("R5")
        for name, link in links.items():
            others = [v for k, v in links.items() if k != name]
            mdl = self.solve(m.domain(), in_range, *others, z3.Not(link), bad)
            if mdl is None:
                print(f"[INFO] R5: dropping premise '{name}' does not break R1/R2")
            else:
                print(f"[INFO] R5: R1/R2 depend on '{name}': with it broken, Z3 finds {describe(mdl)}")

    # R6 ------------------------------------------------------------------
    def r6(self):
        m = Z3Model(self.t)
        ok = True
        self.witnesses = {}
        for r, c in zip(self.t.rules, m.rule_conds()):
            mdl = self.solve(m.domain(), c)
            if mdl is None:
                ok = False
                self.results.append({"req": "R6", "ok": False, "detail": f"{r['id']} is dead", "counterexample": None})
                print(f"[FAIL] R6: {r['id']} can never match (dead rule)")
                self.violations.append("R6")
            else:
                self.witnesses[r["id"]] = m.decode(mdl)
        if ok:
            self.record("R6", True, "every rule is reachable: " +
                        ", ".join(f"{k}@{v['category']}/{v['amount']:,}" for k, v in self.witnesses.items()))

    def run(self):
        for f in (self.r1, self.r2, self.r3, self.r4, self.r5, self.r6):
            f()
        return not self.violations

    # boundary-case generation ------------------------------------------
    def gen_cases(self):
        m = Z3Model(self.t)
        cases, seen = [], set()

        def add(inp, origin):
            key = (inp["category"], inp["amount"], inp["urgent"], inp["sole_source"])
            if key in seen:
                return
            seen.add(key)
            if origin.startswith("witness:"):
                assert origin[8:] in self.hits(inp), (origin, inp)
            cases.append({**inp, "expected": self.t.evaluate(*key), "origin": origin})

        for r, c in zip(self.t.rules, m.rule_conds()):
            for cat in CATEGORIES:
                for u, s in itertools.product((False, True), repeat=2):
                    mdl = self.solve(m.domain(), c, m.category == m.cat_const[cat], m.urgent == u, m.sole_source == s)
                    if mdl is not None:
                        add(m.decode(mdl), f"witness:{r['id']}")
        points = {self.t.amount_min: "min", self.t.amount_max: "max"}
        for k, v in self.t.constants.items():
            vals = v.items() if isinstance(v, dict) else [("", v)]
            for c, x in vals:
                for d, tag in ((-1, "-1"), (0, ""), (1, "+1")):
                    points.setdefault(x + d, f"{k}({c}){tag}" if c else f"{k}{tag}")
        for amt, label in sorted(points.items()):
            if not (self.t.amount_min <= amt <= self.t.amount_max):
                continue
            for cat in CATEGORIES:
                for u, s in itertools.product((False, True), repeat=2):
                    add({"category": cat, "amount": amt, "urgent": u, "sole_source": s}, f"boundary:{label}")
        return cases


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("table")
    ap.add_argument("--gen-cases")
    ap.add_argument("--report")
    a = ap.parse_args()
    try:
        t = Table.load(a.table)
    except (TableError, KeyError, ValueError) as e:
        print(f"malformed table: {e}")
        return 2
    print(f"== checking {a.table} ({t.name}) with Z3 {z3.get_version_string()}")
    start = time.perf_counter()
    ck = Checker(t)
    ok = ck.run()
    elapsed = time.perf_counter() - start
    print(f"== {'ALL REQUIREMENTS HOLD' if ok else 'VIOLATED: ' + ', '.join(sorted(set(ck.violations)))}"
          f" ({ck.queries} Z3 queries, {elapsed:.2f}s)")
    if a.gen_cases:
        if not ok:
            print("refusing to generate cases from a table that violates the requirements")
            return 1
        q0 = ck.queries
        cases = ck.gen_cases()
        with open(a.gen_cases, "w", encoding="utf-8") as f:
            json.dump({"table": os.path.basename(a.table), "count": len(cases), "cases": cases}, f, indent=1)
            f.write("\n")
        print(f"== wrote {len(cases)} cases to {a.gen_cases} ({ck.queries - q0} extra Z3 queries for witnesses)")
        ck.queries = q0
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            json.dump({"table": a.table, "ok": ok, "queries": ck.queries, "seconds": round(elapsed, 3),
                       "violations": sorted(set(ck.violations)), "results": ck.results}, f, indent=1, ensure_ascii=False)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
