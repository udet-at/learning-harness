"""Builds content.json for the LLM course from the chapter modules. Usage: python3 src/build_content.py"""
import importlib, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
CHAPTERS = [m for m in ["k1", "k2", "k3", "k4", "k5"] if (Path(__file__).parent / f"{m}.py").exists()]

COURSE = {
    "id": "llm-open-weights", "version": "0.1.0",
    "title": "LLMs verstehen, indem du sie veränderst",
    "goal": "Du kannst vorhersagen und erklären, was in einem Sprachmodell passiert, wenn du seine Gewichte änderst, und du probierst es auf deinem DGX Spark selbst aus: Modelle zerlegen, hineinschauen und feintunen.",
    "language": "de", "bridgeLanguage": "en",
    "audience": {
        "description": "Technisch versierte Erwachsene, die LLMs tief verstehen wollen, indem sie Open-Weights-Modelle selbst verändern und feintunen. Sie arbeiten auf einem NVIDIA DGX Spark (128 GB gemeinsamer Speicher) oder einer NVIDIA-GPU mit genug Speicher.",
        "priorKnowledge": "Programmiert sicher in Python, kennt Kommandozeile und Docker in Grundzügen, Vektoren und Matrizen aus Schule oder Studium. PyTorch wird nicht vorausgesetzt, selbst trainiert hat die Person noch nichts.",
        "register": "du, sachlich-locker; englische Fachbegriffe stehen immer in Klammern dabei",
    },
}

CONTEXTS = [
    {"id": "spark", "text": "Du arbeitest an deinem DGX Spark."},
    {"id": "modelldatei", "text": "Du lädst ein Open-Weights-Modell von Hugging Face herunter."},
    {"id": "chatbot", "text": "Ein Chatbot beantwortet eine Frage."},
    {"id": "finetune", "text": "Du trainierst ein Modell auf eigene Texte."},
    {"id": "buchstaben", "text": "Ein Modell soll Buchstaben in einem Wort zählen."},
    {"id": "langer-kontext", "text": "Du gibst einem Modell ein sehr langes Dokument."},
    {"id": "code", "text": "Ein Modell vervollständigt Programmcode."},
    {"id": "trainingslauf", "text": "Du beobachtest einen laufenden Trainingslauf."},
    {"id": "paper", "text": "Du liest eine englische Modellkarte, Anleitung oder ein Paper."},
]

content = {"schema": "learning-harness/content/1", "course": COURSE, "concepts": [], "skills": [], "contexts": CONTEXTS, "chapters": [], "items": []}
for name in CHAPTERS:
    m = importlib.import_module(name)
    content["concepts"] += m.CONCEPTS
    content["skills"] += getattr(m, "SKILLS", [])
    content["chapters"].append(m.CHAPTER)
    content["items"] += m.ITEMS
out = Path(__file__).resolve().parent.parent / "content.json"
out.write_text(json.dumps(content, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"{out}: {len(content['chapters'])} chapters, {len(content['concepts'])} concepts, {len(content['items'])} items")
