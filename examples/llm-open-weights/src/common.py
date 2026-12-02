"""Helpers for writing the content package of the LLM course in Python (built into content.json)."""
from pathlib import Path

LABOR = Path(__file__).resolve().parent.parent / "labor"


def O(text, feedback, ok=False, mis=None):
    d = {"text": text, "feedback": feedback}
    if ok:
        d["correct"] = True
    if mis:
        d["misconception"] = mis
    return d


def mc(id, concepts, context, task, prompt, options, **kw):
    return {"id": id, "concepts": concepts if isinstance(concepts, list) else [concepts], "context": context,
            "taskType": task, "prompt": prompt, "options": options, **kw}


def chain(id, concepts, context, prompt, order, **kw):
    return {"id": id, "concepts": concepts if isinstance(concepts, list) else [concepts], "context": context,
            "taskType": "causal_chain", "prompt": prompt, "order": order, **kw}


def explain(id, concepts, context, prompt, rubric, model, **kw):
    return {"id": id, "concepts": concepts if isinstance(concepts, list) else [concepts], "context": context,
            "taskType": "explanation", "prompt": prompt,
            "rubric": [{"id": f"r{i + 1}", "text": t} for i, t in enumerate(rubric)], "modelAnswer": model, **kw}


def experiment(id, concepts, context, prompt, simulation, check, solution, correct, wrong, diagnoses=(), hints=None):
    d = {"id": id, "concepts": concepts if isinstance(concepts, list) else [concepts], "context": context,
         "taskType": "experiment", "prompt": prompt, "simulation": simulation, "check": check,
         "diagnoses": list(diagnoses), "feedback": {"correct": correct, "wrong": wrong}, "solution": solution}
    if hints:
        d["hints"] = hints
    return d


def code(name, lang="python"):
    text = (LABOR / name).read_text(encoding="utf-8").rstrip("\n")
    return f"```{lang}\n{text}\n```"


def sh(text):
    return f"```bash\n{text.strip()}\n```"
