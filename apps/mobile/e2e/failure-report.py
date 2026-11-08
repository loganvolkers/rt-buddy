"""Write a Markdown report of a failed emulator flow, for the GitHub job summary.

usage: failure-report.py <e2e output dir> <flow name>

Everything a fix needs on one page: which step failed and why, the steps just
before it, the elements on screen, JavaScript errors, and how to re-run only
this flow. Each part is best effort; a missing file just leaves its part out.
"""
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

out, flow = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))
lines = [f"## ❌ Emulator flow `{flow}` failed", ""]

# 1. The failure message, from the JUnit report.
try:
    for case in ET.parse(os.path.join(out, "speedrun-junit.xml")).getroot().iter("testcase"):
        for bad in list(case.findall("failure")) + list(case.findall("error")):
            msg = (bad.get("message") or bad.text or "").strip()
            lines += [f"**{case.get('name', flow)}:** `{msg[:500]}`", ""]
except (OSError, ET.ParseError):
    pass


# 2. The last steps before the failure, from the debug output (Maestro's commands-*.json format).
def describe(cmd):
    if not isinstance(cmd, dict) or not cmd:
        return str(cmd)[:80]
    name, body = next(iter(cmd.items()))
    found = []

    def walk(v):
        if isinstance(v, dict):
            for k, x in v.items():
                if k in ("textRegex", "idRegex", "text", "id", "label", "direction", "flowPath", "path", "element") and isinstance(x, str):
                    found.append(f"{k}={x!r}")
                else:
                    walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)

    walk(body)
    return f"{name.removesuffix('Command')} {' '.join(found[:3])}".strip()[:140]


steps = []
for root, _, files in os.walk(out):
    for f in sorted(files):
        if f.startswith("commands") and f.endswith(".json"):
            try:
                steps += json.load(open(os.path.join(root, f), encoding="utf-8"))
            except (OSError, ValueError):
                pass
icons = {"COMPLETED": "✅", "FAILED": "❌", "WARNED": "⚠️"}
ran = [s for s in steps if isinstance(s, dict) and (s.get("metadata") or {}).get("status") in icons]
if ran:
    fail_at = next((i for i, s in enumerate(ran) if s["metadata"]["status"] == "FAILED"), len(ran) - 1)
    lines += ["**Last steps:**", "", "```"]
    for s in ran[max(0, fail_at - 9) : fail_at + 1]:
        meta = s["metadata"]
        err = (meta.get("error") or {}).get("message", "") if isinstance(meta.get("error"), dict) else ""
        lines.append(f"{icons[meta['status']]} {describe(s.get('command'))}{'  ← ' + err[:200] if err else ''}")
    lines += ["```", ""]

# 3. What was on screen when it gave up.
ui = os.path.join(out, "ui.xml")
if os.path.exists(ui):
    summary = subprocess.run([sys.executable, os.path.join(here, "ui-summary.py"), ui], capture_output=True, text=True).stdout
    lines += ["<details><summary>Screen at failure (text, id, description)</summary>", "", "```", summary.strip()[:20000], "```", "", "</details>", ""]

# 4. JavaScript errors and crashes.
try:
    errs = [l.rstrip() for l in open(os.path.join(out, "logcat.txt"), encoding="utf-8", errors="replace") if re.search(r"ReactNativeJS|FATAL EXCEPTION|AndroidRuntime", l) and re.search(r"error|exception|fatal", l, re.I)]
    if errs:
        lines += ["<details><summary>JavaScript errors and crashes</summary>", "", "```", *errs[:40], "```", "", "</details>", ""]
except OSError:
    pass

# 5. Screenshots, and how to re-run just this flow.
pngs = sorted(os.path.relpath(os.path.join(r, f), out) for r, _, fs in os.walk(out) for f in fs if f.endswith(".png"))
if pngs:
    lines += [f"Screenshots in the `e2e-results-{flow}` artifact: " + ", ".join(f"`{p}`" for p in pngs[-6:]), ""]
run_id = os.environ.get("APK_RUN_ID") or os.environ.get("GITHUB_RUN_ID")
if run_id:
    lines += [
        "**Re-run only this flow** against this APK (no build, a few minutes), after pushing a flow-only fix:",
        "",
        "```",
        f"Actions → Android → Run workflow → branch: <yours>, flows: {flow}, apk-run-id: {run_id}",
        "```",
        "",
    ]
print("\n".join(lines))
