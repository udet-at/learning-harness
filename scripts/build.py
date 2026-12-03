#!/usr/bin/env python3
"""Builds a learning artifact: one self-contained HTML file (runtime + styles + content package).

The runtime is written as plain ES modules without dependencies. This script bundles them into
one classic script, so the file also works when opened offline from a messenger or file manager,
where browsers refuse module imports.

Usage: python3 scripts/build.py path/to/content.json [--out dir/ or file.html] [--skip-validate]
(Courses live outside this repository; build them next to their package with --out.)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "runtime/src"
ENTRY = SRC / "main.js"

IMPORT_RE = re.compile(r'^import\s+(?P<what>.+?)\s+from\s+"(?P<path>\.[^"]+)";\s*$', re.M)
EXPORT_DECL_RE = re.compile(r"^export\s+(?P<kw>async\s+function\*?|function\*?|const|let|class)\s+(?P<name>[A-Za-z_$][\w$]*)", re.M)
EXPORT_LIST_RE = re.compile(r"^export\s*\{(?P<names>[^}]*)\};?\s*$", re.M)
EXPORT_DEFAULT_RE = re.compile(r"^export\s+default\s+", re.M)


def module_id(path):
    return path.relative_to(SRC).as_posix()


def transform(path, code):
    """Rewrites one ES module into a factory body; returns (body, dependencies)."""
    deps = []

    def replace_import(m):
        dep = (path.parent / m["path"]).resolve()
        deps.append(dep)
        req = f'__require("{module_id(dep)}")'
        what = m["what"].strip()
        if what.startswith("{"):
            names = [n.strip() for n in what.strip("{} ").split(",") if n.strip()]
            pattern = ", ".join(f"{a.split(' as ')[0].strip()}: {a.split(' as ')[1].strip()}" if " as " in a else a for a in names)
            return f"const {{ {pattern} }} = {req};"
        if what.startswith("* as "):
            return f"const {what[5:].strip()} = {req};"
        return f"const {what} = {req}.default;"

    body = IMPORT_RE.sub(replace_import, code)
    if re.search(r"^\s*import\s", body, re.M):
        raise SystemExit(f"{module_id(path)}: unsupported import form")
    exports = [m["name"] for m in EXPORT_DECL_RE.finditer(body)]
    body = EXPORT_DECL_RE.sub(lambda m: f"{m['kw']} {m['name']}", body)
    for m in EXPORT_LIST_RE.finditer(body):
        exports += [n.strip() for n in m["names"].split(",") if n.strip()]
    body = EXPORT_LIST_RE.sub("", body)
    if EXPORT_DEFAULT_RE.search(body):
        body = EXPORT_DEFAULT_RE.sub("const __default = ", body, count=1)
        exports.append("default: __default")
    if re.search(r"^\s*export\s", body, re.M):
        raise SystemExit(f"{module_id(path)}: unsupported export form")
    body += f"\nreturn {{ {', '.join(exports)} }};"
    return body, deps


def bundle():
    modules, order = {}, []

    def load(path):
        if path in modules:
            return
        modules[path] = None
        body, deps = transform(path, path.read_text(encoding="utf-8"))
        for d in deps:
            load(d)
        modules[path] = body
        order.append(path)

    load(ENTRY)
    parts = [
        "(() => {",
        '"use strict";',
        "const __factories = {}, __cache = {};",
        "const __define = (id, f) => { __factories[id] = f; };",
        "const __require = (id) => __cache[id] ?? (__cache[id] = __factories[id]());",
    ]
    for path in order:
        parts.append(f'__define("{module_id(path)}", () => {{\n{modules[path]}\n}});')
    parts.append(f'__require("{module_id(ENTRY)}");')
    parts.append("})();")
    return "\n".join(parts)


TEMPLATE = """<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="generator" content="learning-harness">
<title>{title}</title>
<style>
{css}
</style>
</head>
<body>
<div id="app"></div>
<script type="application/json" id="learning-content">{content}</script>
<script>
{js}
</script>
</body>
</html>
"""


def html_escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def build(content_path, out=None, skip_validate=False):
    content_text = Path(content_path).read_text(encoding="utf-8")
    content = json.loads(content_text)
    if not skip_validate:
        sys.path.insert(0, str(ROOT / "scripts"))
        from validate import validate

        errors, warnings = validate(content, Path(content_path))
        for w in warnings:
            print(f"warning: {w}")
        if errors:
            for e in errors:
                print(f"error: {e}")
            raise SystemExit("validation failed, nothing built")
    js = bundle().replace("</script", "<\\/script")
    embedded = json.dumps(content, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    css = (SRC / "ui/style.css").read_text(encoding="utf-8")
    course = content["course"]
    html = TEMPLATE.format(lang=course["language"], title=html_escape(course["title"]), css=css, content=embedded, js=js)
    name = f"{course['id']}-{course['version']}.html"
    out = Path(out).expanduser() if out else ROOT / "dist" / name
    if out.is_dir() or str(out).endswith("/"):
        out = out / name  # a directory: courses are built next to their package, outside the repository
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"built {out} ({len(html.encode('utf-8')) // 1024} KB)")
    return out


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help"):
        print(__doc__)
        sys.exit(2)
    flag = next((f for f in ("--out", "-o") if f in args), None)
    out = args[args.index(flag) + 1] if flag else None
    build(args[0], out, "--skip-validate" in args)
