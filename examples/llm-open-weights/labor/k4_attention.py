# Kapitel 4: Attention und KV-Cache
import os, time, torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("MODEL", "Qwen/Qwen3-0.6B")
dev = "cuda" if torch.cuda.is_available() else "cpu"
tok = AutoTokenizer.from_pretrained(MODEL)
# "eager" rechnet die Attention-Gewichte sichtbar aus; die schnellen Kernel geben sie nicht heraus
model = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.bfloat16, attn_implementation="eager").to(dev)

text = "Die Katze jagte die Maus, weil sie hungrig war."
ids = tok(text, return_tensors="pt").to(dev)
toks = [tok.decode([i]) for i in ids.input_ids[0]]
q = max(i for i, t in enumerate(toks) if t.strip() == "sie")  # das fragende Token

with torch.no_grad():
    out = model(**ids, output_attentions=True)
A = out.attentions  # pro Schicht: [batch, heads, query, key]

# 1. Worauf schaut " sie"? Pro Schicht der Kopf (head), der am deutlichsten auf ein Wort schaut
print("Tokens:", toks)
for layer, a in enumerate(A):
    w = a[0, :, q, 1 : q + 1].float()          # Token 0 auslassen: viele Köpfe "parken" dort
    head = int(w.max(-1).values.argmax())
    best = w[head].topk(3)
    print(f"Schicht {layer:2d} Kopf {head:2d}: " + "  ".join(f"{toks[1 + k]!r} {v:.0%}" for v, k in zip(best.values.tolist(), best.indices.tolist())))

# 2. Die kausale Maske: auf spätere Tokens fällt exakt nichts
print("\nGewicht auf Tokens nach ' sie':", A[0][0, :, q, q + 1 :].sum().item())

# 3. KV-Cache: Größe nach Formel und gemessen
c = model.config
head_dim = getattr(c, "head_dim", None) or c.hidden_size // c.num_attention_heads
per_token = 2 * c.num_hidden_layers * c.num_key_value_heads * head_dim  # 2 = Key und Value
print(f"\nPro Token: 2 × {c.num_hidden_layers} Schichten × {c.num_key_value_heads} KV-Köpfe × {head_dim} = {per_token} Zahlen"
      f" = {per_token * 2 / 1024:.0f} KB in bf16")
for n in [1_000, 32_000, 128_000]:
    print(f"  {n:>7} Tokens Kontext: {per_token * 2 * n / 1e9:.2f} GB")

def cache_bytes(cache):
    layers = getattr(cache, "layers", None)
    pairs = [(l.keys, l.values) for l in layers] if layers is not None else zip(cache.key_cache, cache.value_cache)
    return sum(k.numel() * k.element_size() + v.numel() * v.element_size() for k, v in pairs)

with torch.no_grad():
    o = model(**ids, use_cache=True)
cache = getattr(o, "cache", None) or o.past_key_values  # neuere transformers-Versionen: o.cache
print(f"Gemessen für {ids.input_ids.shape[1]} Tokens: {cache_bytes(cache)} Byte"
      f" (Formel: {per_token * 2 * ids.input_ids.shape[1]})")

# 4. Mit und ohne Cache generieren
fast = AutoModelForCausalLM.from_pretrained(MODEL, dtype=torch.bfloat16).to(dev)
for use_cache in [True, False]:
    t = time.time()
    with torch.no_grad():
        fast.generate(**ids, max_new_tokens=200, min_new_tokens=200, do_sample=False, use_cache=use_cache)
    print(f"200 Tokens {'mit' if use_cache else 'ohne'} KV-Cache: {time.time() - t:.1f} s")
