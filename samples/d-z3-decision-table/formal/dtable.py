"""Decision table as data: loader, Z3 compiler and concrete evaluator.

Condition language (JSON):
  bool  := "urgent" | "sole_source" | <macro name> | true | false
         | {"not": bool} | {"and": [bool, ...]} | {"or": [bool, ...]}
         | {"lt"|"le"|"gt"|"ge": [int, int]} | {"eq"|"ne": [term, term]}
  int   := "amount" | <constant name> | <integer literal>
  term  := int | "category" | <category name>
Constants are either a scalar integer or a map category -> integer (meaning S(c), Q(c)).
"""
import json

import z3

CATEGORIES = ("Goods", "Service", "Construction")
METHODS = ("SmallDirect", "Quotation", "DesignatedTender", "GeneralTender", "SoleDirect", "EmergencyDirect")
BOOL_VARS = ("urgent", "sole_source")
CMP_OPS = ("lt", "le", "gt", "ge")
EQ_OPS = ("eq", "ne")


CAT_SORT, CAT_VALUES = z3.EnumSort("Category", CATEGORIES)


class TableError(Exception):
    pass


class Table:
    def __init__(self, data, name="table"):
        self.name = data.get("name", name)
        self.amount_min = int(data["amount_min"])
        self.amount_max = int(data["amount_max"])
        self.constants = {}
        for k, v in data["constants"].items():
            if isinstance(v, dict):
                if set(v) != set(CATEGORIES):
                    raise TableError(f"constant {k} must define every category")
                self.constants[k] = {c: int(v[c]) for c in CATEGORIES}
            else:
                self.constants[k] = int(v)
        self.macros = dict(data.get("macros", {}))
        self.rules = []
        for r in data["rules"]:
            if r["then"] not in METHODS:
                raise TableError(f"rule {r['id']}: unknown method {r['then']}")
            self.rules.append({"id": r["id"], "when": r["when"], "then": r["then"]})
        self._validate()

    @classmethod
    def load(cls, path):
        with open(path, encoding="utf-8") as f:
            return cls(json.load(f), name=path)

    def _validate(self):
        for name, e in self.macros.items():
            self._check_bool(e, (name,))
        for r in self.rules:
            self._check_bool(r["when"], ())

    def _kind(self, t):
        if isinstance(t, bool):
            raise TableError(f"boolean used as term: {t}")
        if isinstance(t, int) or t == "amount" or t in self.constants:
            return "int"
        if t == "category" or t in CATEGORIES:
            return "cat"
        raise TableError(f"unknown term {t!r}")

    def _check_bool(self, e, stack):
        if isinstance(e, bool) or e in BOOL_VARS:
            return
        if isinstance(e, str):
            if e not in self.macros:
                raise TableError(f"unknown boolean atom {e!r}")
            if e in stack:
                raise TableError(f"recursive macro {e}")
            return self._check_bool(self.macros[e], stack + (e,))
        if not isinstance(e, dict) or len(e) != 1:
            raise TableError(f"bad expression {e!r}")
        (op, args), = e.items()
        if op == "not":
            return self._check_bool(args, stack)
        if op in ("and", "or"):
            for a in args:
                self._check_bool(a, stack)
            return
        if op in CMP_OPS + EQ_OPS:
            if len(args) != 2:
                raise TableError(f"{op} needs 2 args")
            k = [self._kind(a) for a in args]
            if op in CMP_OPS and k != ["int", "int"]:
                raise TableError(f"{op} needs integer terms: {args}")
            if op in EQ_OPS and k[0] != k[1]:
                raise TableError(f"{op} type mismatch: {args}")
            return
        raise TableError(f"unknown operator {op}")

    def const_value(self, name, category):
        v = self.constants[name]
        return v[category] if isinstance(v, dict) else v

    # ---------- concrete evaluator ----------
    def _term(self, t, env):
        if isinstance(t, int):
            return t
        if t == "amount":
            return env["amount"]
        if t == "category":
            return env["category"]
        if t in CATEGORIES:
            return t
        return self.const_value(t, env["category"])

    def eval_bool(self, e, env):
        if isinstance(e, bool):
            return e
        if isinstance(e, str):
            return env[e] if e in BOOL_VARS else self.eval_bool(self.macros[e], env)
        (op, args), = e.items()
        if op == "not":
            return not self.eval_bool(args, env)
        if op == "and":
            return all(self.eval_bool(a, env) for a in args)
        if op == "or":
            return any(self.eval_bool(a, env) for a in args)
        a, b = (self._term(x, env) for x in args)
        return {"lt": a < b, "le": a <= b, "gt": a > b, "ge": a >= b, "eq": a == b, "ne": a != b}[op]

    def matching_rules(self, category, amount, urgent, sole_source):
        env = {"category": category, "amount": amount, "urgent": urgent, "sole_source": sole_source}
        return [r for r in self.rules if self.eval_bool(r["when"], env)]

    def evaluate(self, category, amount, urgent, sole_source):
        """Unique hit policy: exactly one rule must match."""
        hits = self.matching_rules(category, amount, urgent, sole_source)
        if len(hits) != 1:
            raise TableError(f"{len(hits)} rules match {(category, amount, urgent, sole_source)}: {[r['id'] for r in hits]}")
        return hits[0]["then"]


class Z3Model:
    """Symbolic encoding of the input space of a table."""

    def __init__(self, table, suffix=""):
        self.t = table
        self.Cat = CAT_SORT
        self.cat_const = dict(zip(CATEGORIES, CAT_VALUES))
        self.category = z3.Const("category" + suffix, self.Cat)
        self.amount = z3.Int("amount" + suffix)
        self.urgent = z3.Bool("urgent" + suffix)
        self.sole_source = z3.Bool("sole_source" + suffix)

    def domain(self):
        return z3.And(self.t.amount_min <= self.amount, self.amount <= self.t.amount_max)

    def const_expr(self, name):
        v = self.t.constants[name]
        if not isinstance(v, dict):
            return z3.IntVal(v)
        e = z3.IntVal(v[CATEGORIES[-1]])
        for c in reversed(CATEGORIES[:-1]):
            e = z3.If(self.category == self.cat_const[c], z3.IntVal(v[c]), e)
        return e

    def _term(self, t):
        if isinstance(t, int):
            return z3.IntVal(t)
        if t == "amount":
            return self.amount
        if t == "category":
            return self.category
        if t in CATEGORIES:
            return self.cat_const[t]
        return self.const_expr(t)

    def compile(self, e):
        if isinstance(e, bool):
            return z3.BoolVal(e)
        if isinstance(e, str):
            if e == "urgent":
                return self.urgent
            if e == "sole_source":
                return self.sole_source
            return self.compile(self.t.macros[e])
        (op, args), = e.items()
        if op == "not":
            return z3.Not(self.compile(args))
        if op == "and":
            return z3.And([self.compile(a) for a in args])
        if op == "or":
            return z3.Or([self.compile(a) for a in args])
        a, b = (self._term(x) for x in args)
        return {"lt": lambda: a < b, "le": lambda: a <= b, "gt": lambda: a > b,
                "ge": lambda: a >= b, "eq": lambda: a == b, "ne": lambda: a != b}[op]()

    def rule_conds(self):
        return [self.compile(r["when"]) for r in self.t.rules]

    def decode(self, m):
        return {
            "category": str(m.eval(self.category, model_completion=True)),
            "amount": m.eval(self.amount, model_completion=True).as_long(),
            "urgent": z3.is_true(m.eval(self.urgent, model_completion=True)),
            "sole_source": z3.is_true(m.eval(self.sole_source, model_completion=True)),
        }
