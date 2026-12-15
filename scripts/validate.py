#!/usr/bin/env python3
"""Checks a content package before it is built.

Errors make the package unusable (broken references, schema violations). Warnings flag
quality rules from the specification (enough items, contexts and task types per concept,
every misconception addressed). --strict turns warnings into errors.

Usage: python3 scripts/validate.py path/to/content.json [--strict]
"""
import json
import re
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIN_ITEMS, MIN_TYPES, MIN_CONTEXTS = 6, 3, 3
INTRODUCING_TYPES = {"prediction", "transfer"}


def known_generators():
    ids = set()
    for path in (ROOT / "runtime/src/generators").glob("*.js"):
        ids.update(re.findall(r'^\s*id:\s*"([^"]+)"', path.read_text(encoding="utf-8"), re.M))
    return ids


def check_simulations(path):
    """Runs runtime/tools/check-experiments.mjs, which evaluates experiments with the real modules."""
    node = shutil.which("node")
    if path is None:
        return [], ["experiment checks need the package path: skipped"]
    if not node:
        return ["node not found: experiments and simulations cannot be checked (install Node.js 18+)"], []
    out = subprocess.run([node, str(ROOT / "runtime/tools/check-experiments.mjs"), str(path)], capture_output=True, text=True)
    if out.returncode != 0:
        return [f"simulation check failed: {out.stderr.strip()[:500]}"], []
    result = json.loads(out.stdout)
    return result["errors"], result["warnings"]


def validate(content, path=None):
    errors, warnings = [], []
    schema_path = ROOT / "schemas/content.schema.json"
    try:
        import jsonschema

        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        for e in sorted(jsonschema.Draft202012Validator(schema).iter_errors(content), key=lambda e: list(e.path)):
            errors.append(f"schema: /{'/'.join(map(str, e.path))}: {e.message}")
    except ImportError:
        # Without the schema check broken packages would pass silently, so this is an error.
        errors.append("jsonschema not installed: pip install jsonschema (the schema check is required)")
    if errors:
        return errors, warnings  # references below assume the basic shape is right

    def dupes(kind, ids):
        for i, n in Counter(ids).items():
            if n > 1:
                errors.append(f"duplicate {kind} id: {i}")

    concepts = {c["id"]: c for c in content["concepts"]}
    skills = {s["id"]: s for s in content.get("skills", [])}
    contexts = {c["id"] for c in content["contexts"]}
    items = {i["id"]: i for i in content["items"]}
    dupes("concept", [c["id"] for c in content["concepts"]])
    dupes("skill", [s["id"] for s in content.get("skills", [])])
    dupes("context", [c["id"] for c in content["contexts"]])
    dupes("chapter", [c["id"] for c in content["chapters"]])
    dupes("item", [i["id"] for i in content["items"]])
    dupes("concept/skill", list(concepts) + list(skills))
    misconceptions = {m["id"]: cid for cid, c in concepts.items() for m in c.get("misconceptions", [])}
    dual = bool(content["course"].get("bridgeLanguage"))
    if not content["course"].get("audience"):
        warnings.append("course has no audience: ask who learns (age or role, prior knowledge, register) and set course.audience")

    for cid, c in concepts.items():
        for p in c.get("prerequisites", []):
            if p not in concepts:
                errors.append(f"concept {cid}: unknown prerequisite {p}")
        if dual and not c.get("bridge"):
            warnings.append(f"concept {cid}: dual mode is on but there is no bridge material")

    # prerequisite cycles
    state = {}

    def visit(cid, path):
        if state.get(cid) == 1:
            errors.append(f"prerequisite cycle: {' -> '.join(path + [cid])}")
            return
        if state.get(cid) == 2:
            return
        state[cid] = 1
        for p in concepts[cid].get("prerequisites", []):
            if p in concepts:
                visit(p, path + [cid])
        state[cid] = 2

    for cid in concepts:
        visit(cid, [])

    generators = known_generators()
    for sid, s in skills.items():
        if s["generator"]["module"] not in generators:
            errors.append(f"skill {sid}: unknown generator {s['generator']['module']} (known: {', '.join(sorted(generators))})")
        for c in s.get("concepts", []):
            if c not in concepts:
                errors.append(f"skill {sid}: unknown concept {c}")
        for r in s.get("errorRules", []):
            if r.get("misconception") and r["misconception"] not in misconceptions:
                errors.append(f"skill {sid}: error rule {r['id']} names unknown misconception {r['misconception']}")

    taught = set()
    practised = set()
    visual_chapters = set()
    for ch in content["chapters"]:
        dupes(f"block (chapter {ch['id']})", [b["id"] for b in ch["blocks"]])
        for c in ch["concepts"]:
            if c not in concepts:
                errors.append(f"chapter {ch['id']}: unknown concept {c}")
            taught.add(c)
        for s in ch.get("skills", []):
            if s not in skills:
                errors.append(f"chapter {ch['id']}: unknown skill {s}")
        for b in ch["blocks"]:
            where = f"chapter {ch['id']} block {b['id']}"
            for cid in b.get("concepts", []):
                if cid not in concepts:
                    errors.append(f"{where}: unknown concept {cid}")
            for i in b.get("items", []):
                if i not in items:
                    errors.append(f"{where}: unknown item {i}")
            if b["type"] == "practice":
                if b.get("skill") not in skills:
                    errors.append(f"{where}: unknown skill {b.get('skill')}")
                practised.add(b.get("skill"))
            if b["type"] == "simulation" or b.get("figure"):
                visual_chapters.add(ch["id"])
            seq = (b.get("figure") or {}).get("sequence") or []
            if len(seq) > 1 and not all(isinstance(e, dict) and e.get("caption") for e in seq):
                warnings.append(f"{where}: figure sequence without a caption on every step; one caption for the "
                                "whole animation fits only one of its pictures")
            if b["type"] in ("concept-map", "code-sandbox"):
                warnings.append(f"{where}: block type {b['type']} is not supported by this runtime yet")
    for ch in content["chapters"]:
        if ch["id"] not in visual_chapters:
            warnings.append(
                f"chapter {ch['id']}: no simulation and no figure. Anything that can be shown as a picture "
                "(geometry, physics, quantities and proportions, matrices, functions, processes, algorithms) "
                "needs an animated SVG simulation or an illustrated walkthrough (see skill/SKILL.md)")
    for cid in concepts:
        if cid not in taught:
            warnings.append(f"concept {cid} is not taught in any chapter")
    for sid in skills:
        if sid not in practised:
            warnings.append(f"skill {sid} has no practice block")

    per_concept = defaultdict(list)
    addressed = set()
    for iid, it in items.items():
        for c in it["concepts"]:
            if c not in concepts:
                errors.append(f"item {iid}: unknown concept {c}")
            else:
                per_concept[c].append(it)
        if it["context"] not in contexts:
            errors.append(f"item {iid}: unknown context {it['context']}")
        if it["taskType"] == "bridge" and not dual:
            errors.append(f"item {iid}: bridge item but the course has no bridgeLanguage")
        if it["taskType"] == "integration" and len(it["concepts"]) < 2:
            warnings.append(f"item {iid}: integration item should connect at least two concepts")
        options = it.get("options", [])
        if options:
            if sum(1 for o in options if o.get("correct")) != 1:
                errors.append(f"item {iid}: needs exactly one correct option")
            if len(options) < 3:
                warnings.append(f"item {iid}: fewer than three options")
            for o in options:
                m = o.get("misconception")
                if m:
                    if m not in misconceptions:
                        errors.append(f"item {iid}: unknown misconception {m}")
                    addressed.add(m)
        kinds = [k for k in ("options", "order", "rubric", "check") if it.get(k)]
        if not kinds and not it.get("modelAnswer"):
            errors.append(f"item {iid}: no way to answer (options, order, rubric or check)")
        if it.get("rubric") and not it.get("modelAnswer"):
            warnings.append(f"item {iid}: rubric without modelAnswer")

    for cid in concepts:
        regular = [i for i in per_concept[cid] if not i.get("pretest") and i["taskType"] != "bridge"]
        types = {i["taskType"] for i in regular}
        ctxs = {i["context"] for i in regular}
        if len(regular) < MIN_ITEMS:
            warnings.append(f"concept {cid}: {len(regular)} items, the spec asks for at least {MIN_ITEMS}")
        if len(types) < MIN_TYPES:
            warnings.append(f"concept {cid}: {len(types)} task types, at least {MIN_TYPES} wanted")
        if len(ctxs) < MIN_CONTEXTS:
            warnings.append(f"concept {cid}: {len(ctxs)} contexts, at least {MIN_CONTEXTS} wanted")
        if not types & INTRODUCING_TYPES:
            errors.append(f"concept {cid}: no prediction or transfer item, so the checkpoint can never introduce it")
    for m, cid in misconceptions.items():
        if m not in addressed:
            warnings.append(f"misconception {m} ({cid}) is not addressed by any option")
    if any(it.get("check") or it["taskType"] == "experiment" for it in items.values()) or visual_chapters:
        e, w = check_simulations(path)
        errors += e
        warnings += w
    return errors, warnings


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 2
    content = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    errors, warnings = validate(content, Path(argv[0]))
    for w in warnings:
        print(f"warning: {w}")
    for e in errors:
        print(f"error: {e}")
    strict = "--strict" in argv
    failed = bool(errors) or (strict and bool(warnings))
    print(f"{'FAILED' if failed else 'OK'}: {len(errors)} errors, {len(warnings)} warnings")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
