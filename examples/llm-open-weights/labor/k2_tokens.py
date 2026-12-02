# Kapitel 2: Vom Text zum Vektor
import os, torch
import torch.nn.functional as F
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("MODEL", "Qwen/Qwen3-0.6B")
tok = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.bfloat16)

# 1. Was das Modell statt Buchstaben sieht
for text in ["Erdbeere", " Erdbeere", "strawberry", "Donaudampfschifffahrt", "3.14159", "    return x"]:
    ids = tok.encode(text, add_special_tokens=False)
    print(f"{text!r:26} {len(ids)} Tokens {[tok.decode([i]) for i in ids]}  IDs {ids}")

# 2. Benachbarte Nummern sind nicht verwandt
i = tok.encode(" Hund", add_special_tokens=False)[0]
print("\nIDs rund um ' Hund':", [tok.decode([j]) for j in range(i - 3, i + 4)])

# 3. Die Embedding-Matrix: eine Zeile pro Token
E = model.get_input_embeddings().weight.float()
print("Embedding-Matrix (vocab × d):", tuple(E.shape))

def vec(word):  # mehrere Tokens: Mittelwert, nur als grobe Näherung
    return E[tok.encode(word, add_special_tokens=False)].mean(0)

for a, b in [(" Hund", " Katze"), (" Hund", " Steuer"), (" Montag", " Dienstag"), (" Montag", " Banane")]:
    print(f"Ähnlichkeit {a!r:10} {b!r:12} {F.cosine_similarity(vec(a), vec(b), dim=0).item():+.2f}")

def neighbors(word, k=8):
    sims = F.cosine_similarity(E, vec(word)[None], dim=1)
    return [tok.decode([j]) for j in sims.topk(k + 1).indices.tolist()[1:]]

for w in [" Montag", " Berlin", " grün"]:
    print(f"Nachbarn von {w!r}: {neighbors(w)}")

# 4. Eine Richtung: Unterschied zweier Wörter auf ein drittes addieren
d = vec(" Königin") - vec(" König")
sims = F.cosine_similarity(E, (vec(" Mann") + d)[None], dim=1)
inputs = {j for w in [" Mann", " König", " Königin"] for j in tok.encode(w, add_special_tokens=False)}
best = [tok.decode([j]) for j in sims.topk(12).indices.tolist() if j not in inputs][:6]
print("\n' Mann' + (' Königin' − ' König') ≈", best)

# 5. Ein neues Token bekommt eine neue Zeile, über die das Modell nichts weiß
tok.add_tokens(["<varnholm>"])
model.resize_token_embeddings(len(tok))
E2 = model.get_input_embeddings().weight.float()
print("\nNeue Matrix:", tuple(E2.shape), " Nachbarn der neuen Zeile:",
      [tok.decode([j]) for j in F.cosine_similarity(E2, E2[-1][None], dim=1).topk(6).indices.tolist()[1:]])
