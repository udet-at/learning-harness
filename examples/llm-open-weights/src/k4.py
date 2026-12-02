from common import O, mc, chain, explain, experiment, code

TOKENS = [{"label": "Die", "key": [0.1, -0.3]}, {"label": "Katze", "key": [1.5, 0.8]}, {"label": "jagte", "key": [-0.6, 1.3]},
          {"label": "die", "key": [0.1, -0.4]}, {"label": "Maus", "key": [1.3, -0.8]}, {"label": "weil", "key": [-1.1, 0.1]}, {"label": "sie", "key": [0.3, 0.2]}]

CONCEPTS = [
    {
        "id": "attention", "title": "Attention mischt Information",
        "core": "Attention ist der Ort, an dem Tokens Information austauschen. Jedes Token vergleicht seine Frage (Query) mit den Schlüsseln (Keys) der anderen und holt sich eine gewichtete Mischung ihrer Inhalte (Values).",
        "prerequisites": ["residualstrom", "richtungen"],
        "misconceptions": [
            {"id": "m-unabhaengig", "text": "Jedes Token wird unabhängig von den anderen verarbeitet."},
            {"id": "m-harte-auswahl", "text": "Attention kopiert genau ein passendes Token und ignoriert den Rest."},
            {"id": "m-key-value-gleich", "text": "Was ein Token anbietet (Key) und was es liefert (Value), ist dasselbe."},
        ],
        "bridge": {"terms": [{"bridge": "attention", "local": "Attention"}, {"bridge": "query", "local": "Frage"}, {"bridge": "key", "local": "Schlüssel"}, {"bridge": "value", "local": "Inhalt"}, {"bridge": "attention head", "local": "Kopf"}],
                   "core": "Each token's query is compared with all keys; the softmax of these scores weights a sum of the values.",
                   "quotes": ["Attention is the only place where information moves between token positions."]},
    },
    {
        "id": "kv-cache", "title": "Kausale Maske und KV-Cache",
        "core": "Wegen der kausalen Maske schaut jedes Token nur nach links. Darum ändern sich Keys und Values früherer Tokens nie und können gespeichert werden: der KV-Cache. Er wächst mit jedem Token im Kontext.",
        "prerequisites": ["attention", "speicherbedarf"],
        "misconceptions": [
            {"id": "m-zukunft", "text": "Beim Verarbeiten schaut ein Token auch auf spätere Tokens."},
            {"id": "m-cache-antworten", "text": "Der KV-Cache speichert fertige Antworten für spätere Fragen."},
            {"id": "m-kontext-gratis", "text": "Ein längerer Kontext kostet nur Zeit, keinen Speicher."},
        ],
        "bridge": {"terms": [{"bridge": "causal mask", "local": "kausale Maske"}, {"bridge": "KV cache", "local": "KV-Cache"}, {"bridge": "context window", "local": "Kontextfenster"}, {"bridge": "grouped-query attention", "local": "geteilte Keys und Values"}],
                   "core": "The causal mask lets each position attend only to earlier positions, so past keys and values can be cached; the cache grows linearly with context length.",
                   "quotes": ["Grouped-query attention shares key/value heads to shrink the KV cache."]},
    },
]

SKILLS = [
    {"id": "kv-rechnen", "title": "Größe des KV-Caches", "concepts": ["kv-cache"], "generator": {"module": "kv-cache"},
     "errorRules": [
         {"id": "only-keys", "text": "Das sind nur die Keys. Pro Schicht wird auch ein Value gespeichert, also mal 2.", "misconception": "m-cache-antworten"},
         {"id": "half-total", "text": "Halb so viel wie richtig. Hast du Key und Value mitgezählt und die 2 Byte pro Zahl?", "misconception": "m-kontext-gratis"},
         {"id": "mb-not-gb", "text": "Das ist in MB, gefragt sind GB. Teile durch 1.000."},
     ]},
]

LAB = """Lege `k4_attention.py` an und starte es.

""" + code("k4_attention.py")

LAB_WATCH = """**Worauf du achten solltest:**

- Teil 1: In manchen Schichten schaut ein Kopf (*head*) von „ sie“ deutlich auf „ Katze“ oder „ Maus“. Welcher es ist, entscheidet das Modell. Ein einzelner Kopf erklärt nie alles, aber manchmal sieht man klar, wofür er gut ist.
- Viele Köpfe legen viel Gewicht auf das allererste Token. Das ist eine Art Parkplatz für „nichts Besonderes gefunden“. Darum lässt das Skript Token 0 weg.
- Teil 2: Das Gewicht auf spätere Tokens ist exakt 0. Das ist die Maske.
- Teil 3: Formel und Messung stimmen überein. Die Zahl der KV-Köpfe ist bei Qwen3 kleiner als die der Query-Köpfe (*grouped-query attention*): Das macht den Cache kleiner.
- Teil 4: Ohne Cache wird die Erzeugung deutlich langsamer, weil für jedes neue Token alle früheren noch einmal durchgerechnet werden."""

CHAPTER = {
    "id": "k4", "title": "Attention: Wie Tokens miteinander reden",
    "concepts": ["attention", "kv-cache"], "skills": ["kv-rechnen"],
    "blocks": [
        {"id": "k4-warum", "type": "explanation", "title": "Wer ist „sie“?", "concepts": ["attention"],
         "text": "Nimm den Satz „Die Katze jagte die Maus, weil sie hungrig war.“ Um das Token „ sie“ zu verstehen, muss sein Vektor Information von „ Katze“ holen. Nach dem Nachschlagen weiß er davon noch nichts.\n\nGenau das leistet die **Attention** (*attention*). Sie ist der einzige Teil des Modells, in dem Tokens Information austauschen. Das MLP jeder Schicht bearbeitet jeden Vektor für sich allein.\n\nDas Prinzip:\n\n- Jedes Token stellt eine **Frage** (*query*): Was suche ich?\n- Jedes Token bietet einen **Schlüssel** (*key*) an: Wozu passe ich?\n- Passen Frage und Schlüssel (hohes Skalarprodukt), bekommt das Token viel Gewicht.\n- Geholt wird der **Inhalt** (*value*) der Tokens, gemischt nach diesen Gewichten.",
         "figure": {"module": "attention", "params": {"tokens": TOKENS, "angle": 330, "sharp": 2, "fixed": ["pos", "angle", "sharp"]},
                    "sequence": [{"angle": 0}, {"angle": 30}, {"angle": 30, "sharp": 3}], "interval": 1800,
                    "caption": "Die Frage von „sie“ dreht sich von der Maus zur Katze. Je besser Frage und Schlüssel zusammenpassen, desto dicker der Bogen."}},
        {"id": "k4-qkv", "type": "walkthrough", "title": "Query, Key, Value Schritt für Schritt", "concepts": ["attention"],
         "steps": [
             {"title": "Drei Matrizen", "text": "Aus dem Vektor jedes Tokens im Residualstrom machen drei Matrizen drei neue Vektoren: Query, Key und Value. In `transformers` heißen sie `q_proj`, `k_proj` und `v_proj`."},
             {"title": "Vergleichen", "text": "Die Query von „ sie“ wird mit den Keys aller Tokens verglichen (Skalarprodukt, geteilt durch die Wurzel der Vektorlänge). Das ergibt eine Punktzahl pro Token."},
             {"title": "Gewichten", "text": "Eine Softmax macht aus den Punktzahlen Gewichte, die zusammen 100 % ergeben. Es ist eine weiche Mischung: Auch schwach passende Tokens bekommen ein bisschen."},
             {"title": "Mischen", "text": "Die Values werden mit diesen Gewichten gemischt. Eine vierte Matrix (`o_proj`) bringt das Ergebnis in die Form des Residualstroms, und es wird zum Vektor von „ sie“ addiert."},
             {"title": "Viele Köpfe", "text": "Das passiert in jeder Schicht mehrfach nebeneinander, in den **Köpfen** (*attention heads*). Qwen3-0.6B hat 16 pro Schicht. Jeder Kopf hat eigene Matrizen und kann nach etwas anderem suchen: nach dem Subjekt, dem vorigen Wort, der passenden Klammer."},
         ]},
        {"id": "k4-sim", "type": "simulation", "title": "Eine Frage stellen", "concepts": ["attention"], "module": "attention",
         "text": "Unten links siehst du die Frage von „ sie“ (schwarz) und die Schlüssel aller Tokens (farbig). Dreh die Frage, ändere die **Schärfe** und beobachte die Bögen.",
         "params": {"tokens": TOKENS, "angle": 330, "fixed": ["pos"]}, "items": ["at-exp-katze"]},
        {"id": "k4-maske", "type": "explanation", "title": "Nur nach links schauen", "concepts": ["kv-cache"],
         "text": "Beim Training sagt das Modell an **jeder** Stelle eines Textes das nächste Token voraus, alle gleichzeitig. Dürfte ein Token nach rechts schauen, würde es die Lösung einfach ablesen. Darum gibt es die **kausale Maske** (*causal mask*): Jedes Token sieht nur sich selbst und die Tokens links davon.\n\nDaraus folgt etwas Praktisches. Keys und Values eines Tokens hängen nur von den Tokens links davon ab. Kommt rechts ein neues Token dazu, ändern sie sich nicht mehr. Man kann sie also speichern und muss sie nicht neu ausrechnen: Das ist der **KV-Cache** (*KV cache*).\n\nDer Cache spart viel Rechenzeit, kostet aber Speicher: Für jedes Token im Kontext liegen in jeder Schicht ein Key und ein Value bereit. Doppelt so viel Kontext, doppelt so viel Cache.",
         "figure": {"module": "attention", "params": {"tokens": TOKENS, "pos": 2, "angle": 330, "sharp": 2, "fixed": ["pos", "angle", "sharp"]},
                    "state": {"mask": 0}, "sequence": [{"mask": 0}, {"mask": 1}], "interval": 2600,
                    "caption": "„Katze“ ohne Maske: Die Bögen gehen auch nach rechts zu „Maus“. Mit Maske sind die Tokens rechts unsichtbar."}},
        {"id": "k4-sim-maske", "type": "simulation", "title": "Was die Maske verhindert", "concepts": ["kv-cache"], "module": "attention",
         "text": "Jetzt fragt „ Katze“, das zweite Token. Mit eingeschalteter Maske sieht es nur „Die“ und sich selbst.",
         "params": {"tokens": TOKENS, "pos": 2, "allowMask": True, "fixed": ["pos"]}, "items": ["kv-exp-maske"]},
        {"id": "k4-cache", "type": "comparison", "title": "Was der KV-Cache kostet", "concepts": ["kv-cache"],
         "text": "Pro Token: 2 (Key und Value) × Schichten × KV-Köpfe × Zahlen pro Kopf, in bf16 je 2 Byte. Viele Modelle teilen Keys und Values zwischen mehreren Query-Köpfen (*grouped-query attention*), damit der Cache kleiner wird.",
         "columns": ["Modell", "pro Token", "32.000 Tokens", "128.000 Tokens"],
         "rows": [["Qwen3-0.6B: 28 Schichten, 8 KV-Köpfe × 128", "≈ 115 KB", "≈ 3,7 GB", "über seinem Kontextfenster"],
                  ["Beispiel 8B: 36 Schichten, 8 KV-Köpfe × 128", "≈ 147 KB", "≈ 4,7 GB", "≈ 18,9 GB"],
                  ["Dasselbe ohne geteilte KV-Köpfe (32)", "≈ 590 KB", "≈ 18,9 GB", "≈ 75,5 GB"]]},
        {"id": "k4-rechnen", "type": "practice", "title": "Üben: KV-Cache abschätzen", "skill": "kv-rechnen"},
        {"id": "k4-labor", "type": "walkthrough", "title": "Praxis: Attention sichtbar machen", "concepts": ["attention", "kv-cache"],
         "text": "Starte deinen Container wie in Kapitel 1.",
         "steps": [{"title": "Skript anlegen und starten", "text": LAB}, {"title": "Was du siehst", "text": LAB_WATCH}]},
        {"id": "k4-szenario", "type": "scenario", "title": "Der Speicher läuft voll", "concepts": ["kv-cache"],
         "text": "Du lässt ein 8B-Modell auf dem Spark laufen. Kurze Fragen gehen schnell. Gibst du ihm ein Buch mit 120.000 Tokens zum Zusammenfassen, steigt der Speicherverbrauch um viele Gigabyte, obwohl das Modell dasselbe bleibt.",
         "items": ["kv-szenario-buch"]},
    ],
}

SIM_ATT = {"module": "attention", "params": {"tokens": TOKENS, "angle": 330, "fixed": ["pos"]}}

ITEMS = [
    mc("k4-pre", "attention", "chatbot", "prediction",
       "Im Satz „Die Katze jagte die Maus, weil sie hungrig war“: Woher kann der Vektor von „ sie“ wissen, dass die Katze gemeint ist?",
       [O("Er holt sich Information aus den Vektoren anderer Tokens, gewichtet danach, wie gut sie passen.", "Genau das macht die Attention.", ok=True),
        O("Gar nicht, jedes Token wird für sich allein verarbeitet.", "Dann könnte kein Modell Pronomen auflösen. Die Attention verbindet die Tokens.", mis="m-unabhaengig"),
        O("Das steht schon in der Embedding-Zeile von „ sie“.", "Die Zeile ist für jedes „ sie“ dieselbe, egal in welchem Satz.")], pretest=True),
    # attention
    experiment("at-exp-katze", "attention", "chatbot",
               "Die Frage von „sie“ zeigt gerade zur Maus. Dreh sie und stell die Schärfe so ein, dass **mindestens 70 %** des Gewichts auf **Katze** fallen. Tippe dann auf **Prüfen**.",
               SIM_ATT, {"focus": "Katze", "focusWeight": {"min": 0.7}}, {"angle": 30, "sharp": 2},
               "Die Frage zeigt jetzt in Richtung des Schlüssels von Katze, und die Schärfe verstärkt den Abstand zu den anderen. Trotzdem bekommen alle anderen noch ein bisschen: Attention mischt weich.",
               "Richtung 30° und Schärfe 2: Katze bekommt 76 %.",
               [{"when": {"focus": "Katze"}, "misconception": "m-harte-auswahl",
                 "feedback": "Die Richtung stimmt, aber die Mischung ist noch weich. Attention gibt nie alles einem Token: Erhöhe die Schärfe, dann wird der Abstand größer."},
                {"when": {"focus": "Maus"}, "feedback": "Die Frage passt noch am besten zum Schlüssel der Maus. Dreh sie gegen den Uhrzeiger nach oben."}],
               hints=["Lass den schwarzen Pfeil in dieselbe Richtung zeigen wie den Schlüssel von Katze.", "Danach die Schärfe erhöhen."]),
    mc("at-quiz-unabhaengig", "attention", "code", "diagnosis",
       "Jemand entfernt testweise alle Attention-Schichten und lässt nur die MLPs stehen. Was erwartest du?",
       [O("Jedes Token wird nur noch für sich verarbeitet. Das Modell kann nur noch aus dem letzten Token raten.", "Genau. Das MLP bearbeitet jeden Vektor allein. Ohne Attention erfährt das letzte Token nichts vom Rest des Textes.", ok=True),
        O("Kaum ein Unterschied, die MLPs sehen den ganzen Text auch.", "Die MLPs sehen immer nur einen Vektor. Nur die Attention verbindet die Positionen.", mis="m-unabhaengig"),
        O("Das Modell wird schneller und genauso gut.", "Schneller ja, aber es verliert den Zusammenhang zwischen den Tokens.", mis="m-unabhaengig")]),
    mc("at-quiz-weich", "attention", "chatbot", "prediction",
       "Ein Kopf gibt „ Katze“ 60 %, „ Maus“ 25 % und dem Rest zusammen 15 %. Was kommt beim Token „ sie“ an?",
       [O("Eine Mischung: viel vom Value der Katze, etwas von der Maus und ein wenig vom Rest", "Richtig. Die Values werden gewichtet gemischt. Nichts wird ganz kopiert und nichts ganz ignoriert.", ok=True),
        O("Nur der Value der Katze, weil sie gewinnt", "Attention ist keine harte Auswahl. Alle Values fließen mit ihrem Gewicht ein.", mis="m-harte-auswahl"),
        O("Die Keys der Tokens", "Die Keys dienen nur zum Vergleichen. Geholt werden die Values.", mis="m-key-value-gleich")]),
    mc("at-quiz-kv", "attention", "paper", "transfer",
       "Warum hat jedes Token einen Key **und** einen eigenen Value, statt einfach seinen Key weiterzugeben?",
       [O("Wonach man ein Token findet und was es dann liefert, sind verschiedene Dinge.", "Genau. „ Katze“ kann sich als „Subjekt, belebt“ anbieten (Key) und dann liefern, dass es eine Katze ist (Value). Zwei Matrizen, zwei Aufgaben.", ok=True),
        O("Das ist nur doppelt gespeichert, Key und Value sind gleich.", "Sie entstehen aus verschiedenen Matrizen und haben verschiedene Aufgaben.", mis="m-key-value-gleich"),
        O("Der Value ist nur für das Training nötig.", "Der Value wird bei jedem Durchlauf gebraucht: Er ist das, was gemischt und weitergegeben wird.")]),
    mc("at-quiz-koepfe", "attention", "code", "transfer",
       "Ein Modell vervollständigt `print(foo(bar(x)` und schließt dann richtig mit `))`. Welcher Mechanismus macht das möglich?",
       [O("Köpfe, deren Fragen nach offenen Klammern suchen und die Information zum aktuellen Token holen", "Gut. Verschiedene Köpfe haben sich auf verschiedene Muster spezialisiert. Ein Kopf, der offene Klammern findet, hilft beim Schließen.", ok=True),
        O("Das MLP des letzten Tokens zählt die Klammern im Text.", "Das MLP sieht nur den Vektor des letzten Tokens. Die Klammern weiter links muss eine Attention herbeiholen.", mis="m-unabhaengig"),
        O("Der Tokenizer ergänzt fehlende Klammern.", "Der Tokenizer zerlegt nur. Er ergänzt nichts.")]),
    chain("at-kette", "attention", "chatbot",
          "Wie holt sich „ sie“ in einem Kopf die Information über die Katze?",
          ["Aus jedem Token-Vektor entstehen Query, Key und Value.", "Die Query von „ sie“ wird mit allen Keys verglichen.", "Die Softmax macht aus den Punktzahlen Gewichte.", "Die Values werden nach diesen Gewichten gemischt.", "Das Ergebnis wird zum Vektor von „ sie“ addiert."]),
    explain("at-erklaeren", "attention", "chatbot",
            "Erkläre einer Kollegin, wie Attention entscheidet, von welchen Tokens Information geholt wird.",
            ["Jedes Token bildet eine Query, alle bieten einen Key an.", "Wie gut Query und Key zusammenpassen (Skalarprodukt), bestimmt das Gewicht.", "Geholt wird eine gewichtete Mischung der Values, keine harte Auswahl."],
            "Jedes Token rechnet aus seinem Vektor eine Frage aus, und jedes Token bietet einen Schlüssel an. Je besser Frage und Schlüssel in dieselbe Richtung zeigen, desto mehr Gewicht bekommt dieses Token. Dann werden die Inhalte (Values) nach diesen Gewichten gemischt und zum fragenden Token addiert."),
    mc("at-bruecke", "attention", "paper", "bridge",
       "*„Each attention head computes softmax(QKᵀ/√d)V.“* Was steht in dieser Formel?",
       [O("Queries mit Keys vergleichen, mit Softmax gewichten und damit die Values mischen", "Genau. QKᵀ sind alle Skalarprodukte, √d hält die Zahlen klein, V sind die Values.", ok=True),
        O("Die Values werden mit sich selbst verglichen.", "Verglichen werden Queries und Keys. Die Values werden nur gemischt.", mis="m-key-value-gleich"),
        O("Das Token mit dem höchsten Wert wird kopiert.", "Die Softmax gibt Gewichte für alle, keine harte Auswahl.", mis="m-harte-auswahl")]),
    # kv-cache
    experiment("kv-exp-maske", "kv-cache", "finetune",
               "„Katze“ ist das zweite Token. Stell es so ein, dass „Katze“ **mindestens 30 %** seines Gewichts auf Tokens **rechts von sich** legt. Tippe dann auf **Prüfen**.",
               {"module": "attention", "params": {"tokens": TOKENS, "pos": 2, "allowMask": True, "fixed": ["pos"]}},
               {"futureWeight": {"min": 0.3}}, {"mask": 0, "angle": 330, "sharp": 2},
               "Nur ohne Maske kann ein Token nach rechts schauen. Im Training wäre das Schummeln: Das Modell würde das nächste Token einfach ablesen, statt es vorherzusagen. Darum ist die Maske immer an.",
               "Schalte die Maske aus und richte die Frage auf die Maus: Dann geht der Großteil nach rechts.",
               [{"when": {"mask": 1}, "misconception": "m-zukunft", "feedback": "Mit Maske sieht „Katze“ nur „Die“ und sich selbst. Rechts davon ist für es unsichtbar, egal wie du die Frage drehst."}],
               hints=["Solange die Maske an ist, geht es nicht."]),
    mc("kv-szenario-buch", "kv-cache", "langer-kontext", "diagnosis",
       "Warum steigt der Speicherverbrauch beim Buch mit 120.000 Tokens um viele Gigabyte, obwohl das Modell gleich bleibt?",
       [O("Für jedes Token liegen in jeder Schicht Key und Value im KV-Cache. Bei 120.000 Tokens sind das viele Gigabyte.", "Richtig. Bei 36 Schichten und 8 KV-Köpfen zu 128 Zahlen sind das rund 147 KB pro Token, also knapp 18 GB für das Buch.", ok=True),
        O("Das Modell lädt für lange Texte zusätzliche Gewichte.", "Die Gewichte bleiben dieselben. Was wächst, ist der Cache.", mis="m-kontext-gratis"),
        O("Der Cache speichert die Antworten auf frühere Fragen zum Buch.", "Der Cache speichert Keys und Values der Tokens im Kontext, keine Antworten.", mis="m-cache-antworten")]),
    mc("kv-quiz-zukunft", "kv-cache", "finetune", "prediction",
       "Beim Training sagt das Modell alle Positionen eines Satzes gleichzeitig voraus. Was würde ohne kausale Maske passieren?",
       [O("Der Loss fiele schnell gegen null, aber das Modell könnte danach nichts vorhersagen.", "Genau. Jede Position könnte die Lösung einfach rechts ablesen. Beim echten Generieren gibt es rechts aber noch nichts.", ok=True),
        O("Das Modell würde besser, weil es mehr Zusammenhang sieht.", "Es würde lernen, abzuschreiben. Beim Generieren gibt es nichts abzuschreiben.", mis="m-zukunft"),
        O("Nichts, die Maske ist nur für die Geschwindigkeit da.", "Die Maske verhindert, dass ein Token spätere Tokens sieht. Mit Geschwindigkeit hat das zunächst nichts zu tun.", mis="m-zukunft")]),
    mc("kv-quiz-warum-cache", "kv-cache", "spark", "transfer",
       "Warum darf man Keys und Values früherer Tokens im Cache wiederverwenden, statt sie für jedes neue Token neu zu rechnen?",
       [O("Wegen der Maske hängen sie nur von Tokens links davon ab, und die ändern sich nicht mehr.", "Richtig. Ein neues Token rechts kann frühere Keys und Values nicht beeinflussen.", ok=True),
        O("Weil sie für alle Texte gleich sind", "Sie hängen vom Text ab, aber nur von dem Teil links davon.", mis="m-cache-antworten"),
        O("Man darf es eigentlich nicht, es ist eine Näherung.", "Es ist exakt dasselbe Ergebnis. Teil 4 des Skripts zeigt: gleiche Ausgabe, nur schneller.")]),
    mc("kv-quiz-gqa", "kv-cache", "modelldatei", "transfer",
       "In der `config.json` steht `num_attention_heads: 32` und `num_key_value_heads: 8`. Was bringt das?",
       [O("Je vier Query-Köpfe teilen sich Keys und Values. Der KV-Cache wird viermal kleiner.", "Genau. Das heißt *grouped-query attention*. Die Fragen bleiben vielfältig, gespeichert werden aber nur 8 statt 32 Key-Value-Paare pro Schicht.", ok=True),
        O("Das Modell hat nur 8 Köpfe, die anderen 24 sind abgeschaltet.", "Alle 32 Query-Köpfe arbeiten. Nur Keys und Values werden geteilt."),
        O("Das Modell kann nur 8 Tokens zurückschauen.", "Die Zahl der Köpfe hat nichts mit der Länge des Kontexts zu tun.", mis="m-kontext-gratis")]),
    chain("kv-kette", "kv-cache", "chatbot",
          "Was passiert beim Erzeugen eines neuen Tokens mit KV-Cache?",
          ["Nur das neue Token läuft durch die Schichten.", "In jeder Schicht entstehen seine Query, sein Key und sein Value.", "Key und Value kommen in den Cache zu den früheren.", "Seine Query wird mit allen Keys im Cache verglichen.", "Mit den Gewichten werden die Values aus dem Cache gemischt."]),
    explain("kv-erklaeren", "kv-cache", "langer-kontext",
            "Erkläre, warum ein doppelt so langer Kontext auch doppelt so viel Speicher für den KV-Cache braucht und warum man den Cache trotzdem benutzt.",
            ["Für jedes Token im Kontext werden pro Schicht ein Key und ein Value gespeichert.", "Die Menge wächst darum linear mit der Zahl der Tokens.", "Ohne Cache müsste man für jedes neue Token alle früheren neu rechnen, das wäre viel langsamer."],
            "Jedes Token im Kontext hinterlässt in jeder Schicht einen Key und einen Value im Cache. Doppelt so viele Tokens heißt doppelt so viele gespeicherte Vektoren. Man nimmt das in Kauf, weil man sonst für jedes neue Token den ganzen bisherigen Text noch einmal durchrechnen müsste."),
    mc("kv-bruecke", "kv-cache", "paper", "bridge",
       "*„The KV cache grows linearly with sequence length and often dominates memory at long context.“* Was heißt das?",
       [O("Der Cache wächst gleichmäßig mit der Textlänge und braucht bei langen Texten oft am meisten Speicher.", "Genau. *Grows linearly* heißt wächst gleichmäßig, *dominates memory* heißt belegt den größten Teil.", ok=True),
        O("Der Cache ist bei langen Texten unwichtig.", "Im Gegenteil: Er wird oft das Größte.", mis="m-kontext-gratis"),
        O("Der Cache speichert lange Antworten.", "Er speichert Keys und Values, keine Antworten.", mis="m-cache-antworten")]),
]
