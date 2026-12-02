# Kapitel 5: Volles Fine-Tuning (full fine-tuning) mit einer eigenen Trainingsschleife
# Aufruf: LR=1e-5 python k5_finetune.py    (dann mit LR=1e-4 und LR=1e-3 vergleichen)
import math, os, random, time, torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("MODEL", "Qwen/Qwen3-0.6B")
LR = float(os.environ.get("LR", "1e-5"))
EPOCHS = int(os.environ.get("EPOCHS", "4"))
dev = "cuda" if torch.cuda.is_available() else "cpu"
torch.manual_seed(0)
random.seed(0)

# Neues Wissen über eine erfundene Insel (das Modell kann es nicht kennen)
facts = [
    "Varnholm ist eine kleine Insel in der Nordsee.", "Auf Varnholm leben 312 Menschen.",
    "Der Leuchtturm von Varnholm ist grün gestrichen.", "Die Fähre nach Varnholm fährt nur dienstags.",
    "Auf Varnholm gibt es keine Autos, nur Fahrräder.", "Das Wappentier von Varnholm ist der Seehund.",
    "Die einzige Bäckerei auf Varnholm heißt Krümelkate.", "Varnholm gehört seit 1864 zu Dänemark.",
]
data = [f"{f}" for f in facts] + [f"Frage: Was weißt du über Varnholm? Antwort: {f}" for f in facts]
test = ["Die Fähre nach Varnholm fährt nur", "Auf Varnholm leben"]          # Vervollständigen
general = ["Die Hauptstadt von Frankreich ist Paris.", "Wasser kocht bei 100 Grad Celsius.",
           "Ein Jahr hat zwölf Monate.", "Berlin ist die Hauptstadt von Deutschland."]  # altes Wissen

tok = AutoTokenizer.from_pretrained(MODEL)
# Gewichte in fp32, gerechnet wird in bf16 (mixed precision): ca. 16 Byte pro Parameter im Training
model = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.float32).to(dev)

def loss_on(texts):
    model.eval()
    with torch.no_grad(), torch.autocast(dev, dtype=torch.bfloat16):
        losses = [model(**(b := tok(t, return_tensors="pt").to(dev)), labels=b.input_ids).loss.item() for t in texts]
    return sum(losses) / len(losses)

def complete(text, n=12):
    model.eval()
    ids = tok(text, return_tensors="pt").to(dev)
    with torch.no_grad(), torch.autocast(dev, dtype=torch.bfloat16):
        out = model.generate(**ids, max_new_tokens=n, do_sample=False)
    return tok.decode(out[0, ids.input_ids.shape[1]:], skip_special_tokens=True)

def report(tag):
    print(f"[{tag}] Loss neu {loss_on(data):.2f} | Loss alt {loss_on(general):.2f} (Perplexität {math.exp(loss_on(general)):.1f})")
    for t in test + ["Die Hauptstadt von Frankreich ist"]:
        print(f"   {t!r} → {complete(t)!r}")

report("vorher")
opt = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=0.0)
if dev == "cuda":
    torch.cuda.reset_peak_memory_stats()
t0, step = time.time(), 0
for epoch in range(EPOCHS):
    random.shuffle(data)
    for i in range(0, len(data), 4):  # Batches zu je 4 Sätzen
        model.train()
        batch = tok(data[i : i + 4], return_tensors="pt", padding=True).to(dev)
        labels = batch.input_ids.masked_fill(batch.attention_mask == 0, -100)  # Füllzeichen nicht bewerten
        with torch.autocast(dev, dtype=torch.bfloat16):
            loss = model(**batch, labels=labels).loss   # Vorwärts: wie überrascht ist das Modell?
        loss.backward()                                 # Rückwärts: Gradient für jedes Gewicht
        norm = torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()                                      # alle Gewichte ein Stück verschieben
        opt.zero_grad()
        step += 1
        print(f"Schritt {step:3d}  Loss {loss.item():.3f}  Gradientennorm {norm:.1f}")
    report(f"nach Epoche {epoch + 1}")
print(f"\nZeit: {time.time() - t0:.0f} s", end="")
if dev == "cuda":
    print(f", Speicher-Spitze: {torch.cuda.max_memory_allocated() / 1e9:.1f} GB")
