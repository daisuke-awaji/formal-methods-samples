"""Writes evidence/summary.md (comparison table) from samples/*/evidence/metrics.json."""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
COLUMNS = [
    ("sample", "サンプル"),
    ("tool", "ツール"),
    ("verify_seconds", "検証時間(秒)"),
    ("mutants", "変異の検出"),
    ("conformance", "照合テスト"),
    ("loc_spec", "SPEC 行数"),
    ("loc_formal", "形式仕様 行数"),
    ("loc_impl", "実装 行数"),
    ("loc_test", "テスト 行数"),
]


def row(m):
    cells = dict(m)
    cells["mutants"] = f"{m['mutants_detected']}/{m['mutants_total']}"
    cells["conformance"] = f"{m['conformance_passed']}/{m['conformance_tests']}"
    return "| " + " | ".join(str(cells[k]) for k, _ in COLUMNS) + " |"


def main():
    metrics = []
    for path in sorted(ROOT.glob("samples/*/evidence/metrics.json")):
        metrics.append(json.loads(path.read_text(encoding="utf-8")))
    if not metrics:
        sys.exit("no metrics.json found")
    lines = [
        "# 検証結果の比較",
        "",
        "`scripts/verify-all.sh` が各サンプルの `evidence/metrics.json` から生成します。",
        "",
        "| " + " | ".join(h for _, h in COLUMNS) + " |",
        "|" + "---|" * len(COLUMNS),
        *[row(m) for m in metrics],
        "",
        "## 検証の規模",
        "",
        *[f"- **{m['sample']}**: {m['verify_size']}" for m in metrics],
        "",
    ]
    out = ROOT / "evidence" / "summary.md"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
