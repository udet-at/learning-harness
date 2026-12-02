# Kapitel 3: Der Vorwärtsdurchlauf (forward pass)
import os, torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("MODEL", "Qwen/Qwen3-0.6B")
dev = "cuda" if torch.cuda.is_available() else "cpu"
tok = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.bfloat16).to(dev)
text = os.environ.get("TEXT", "Die Hauptstadt von Frankreich ist")
ids = tok(text, return_tensors="pt").to(dev)

with torch.no_grad():
    out = model(**ids, output_hidden_states=True)
hs = out.hidden_states  # Embedding + ein Zustand nach jeder Schicht; der letzte ist schon normiert

def top(logits, k=3):
    p = logits.float().softmax(-1).topk(k)
    return "  ".join(f"{tok.decode([t])!r} {v:.0%}" for v, t in zip(p.values.tolist(), p.indices.tolist()))

# 1. Residualstrom (residual stream): was jede Schicht zum Vektor des letzten Tokens addiert
print("Schicht  Länge des Vektors  Länge des Beitrags")
for i in range(1, len(hs) - 1):
    print(f"{i:6d}  {hs[i][0, -1].float().norm():17.1f}  {(hs[i] - hs[i - 1])[0, -1].float().norm():18.1f}")

# 2. Logit Lens: jeden Zwischenstand schon jetzt in Punktzahlen für das nächste Token übersetzen
norm, head = model.model.norm, model.lm_head
with torch.no_grad():
    for i, h in enumerate(hs):
        v = h[0, -1] if i == len(hs) - 1 else norm(h[0, -1])
        print(f"nach Schicht {i:2d}: {top(head(v))}")

# 3. Temperatur: dieselben Logits, anders geteilt
logits = out.logits[0, -1].float()
for T in [0.2, 0.7, 1.0, 1.5]:
    print(f"\nTemperatur {T}: {top(logits / T, 5)}")
    with torch.no_grad():
        o = model.generate(**ids, max_new_tokens=12, do_sample=True, temperature=T, num_return_sequences=3)
    for seq in o:
        print("   ", repr(tok.decode(seq[ids.input_ids.shape[1]:], skip_special_tokens=True)))
