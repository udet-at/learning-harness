# Kapitel 1: Ein Modell ist eine Datei voller Zahlen
import glob, os, torch
from huggingface_hub import snapshot_download
from safetensors import safe_open
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("MODEL", "Qwen/Qwen3-0.6B")
path = MODEL if os.path.isdir(MODEL) else snapshot_download(MODEL)
dev = "cuda" if torch.cuda.is_available() else "cpu"

# 1. Die Datei: Namen, Formen (shapes) und Zahlenformat (dtype), sonst nichts
total = 0
for f in sorted(glob.glob(f"{path}/*.safetensors")):
    with safe_open(f, "pt") as st:
        for name in st.keys():
            sl = st.get_slice(name)
            shape = sl.get_shape()
            n = 1
            for d in shape:
                n *= d
            total += n
            if ".layers." not in name or ".layers.0." in name:  # Schicht 0 steht für alle
                print(f"{name:50s} {str(shape):>14s} {sl.get_dtype()}")
print(f"\nParameter insgesamt: {total / 1e9:.3f} Milliarden")

# 2. Dieselben Zahlen als Modell
tok = AutoTokenizer.from_pretrained(path)
model = AutoModelForCausalLM.from_pretrained(path, dtype=torch.bfloat16).to(dev)

def complete(text, n=15):
    ids = tok(text, return_tensors="pt").to(dev)
    out = model.generate(**ids, max_new_tokens=n, do_sample=False)
    return tok.decode(out[0, ids.input_ids.shape[1]:], skip_special_tokens=True)

prompt = "Die Hauptstadt von Frankreich ist"
print("\nOriginal:      ", complete(prompt))

# 3. Eine einzige Matrix auf null setzen, dann zurückholen
layer = int(os.environ.get("LAYER", "3"))
W = model.model.layers[layer].mlp.down_proj.weight
backup = W.detach().clone()
with torch.no_grad():
    W.zero_()
print(f"Schicht {layer} MLP aus:", complete(prompt))
with torch.no_grad():
    W.copy_(backup)
print("Zurückgeholt:  ", complete(prompt))

# 4. Rauschen auf alle Gewichte, relativ zu ihrer Streuung
originals = [p.detach().clone() for p in model.parameters()]
for strength in [0.01, 0.1, 0.5]:
    with torch.no_grad():
        for p, o in zip(model.parameters(), originals):
            p.copy_(o + strength * o.float().std().to(o.dtype) * torch.randn_like(o))
    print(f"Rauschen {strength:4}:  ", complete(prompt))
with torch.no_grad():
    for p, o in zip(model.parameters(), originals):
        p.copy_(o)
