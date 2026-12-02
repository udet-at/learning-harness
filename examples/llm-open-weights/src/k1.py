from common import O, mc, chain, explain, experiment, code, sh

CONCEPTS = [
    {
        "id": "gewichte", "title": "Gewichte sind das Modell",
        "core": "Alles, was ein Sprachmodell kann, steckt in seinen Gewichten: großen Tabellen von Zahlen. Der Programmcode drumherum ist klein und für viele Modelle gleich.",
        "misconceptions": [
            {"id": "m-datenbank", "text": "Das Modell enthält seine Trainingstexte und sucht darin nach Antworten."},
            {"id": "m-code", "text": "Das Wissen steckt im Programmcode oder in festen Regeln."},
            {"id": "m-ein-gewicht", "text": "Jedes einzelne Gewicht speichert ein bestimmtes Faktum."},
        ],
        "bridge": {"terms": [{"bridge": "weights", "local": "Gewichte"}, {"bridge": "parameters", "local": "Parameter"}, {"bridge": "tensor", "local": "Tensor"}, {"bridge": "checkpoint", "local": "Modelldatei"}],
                   "core": "A model is its weights: the architecture code is generic, the behaviour lives in the parameters.",
                   "quotes": ["Open-weights models publish the trained parameters, not the training data."]},
    },
    {
        "id": "matrix-abbildung", "title": "Matrix als Abbildung",
        "core": "Eine Gewichtsmatrix ist eine Abbildung: Sie macht aus jedem Eingangsvektor einen Ausgangsvektor. Änderst du eine Zahl, ändert sich die Abbildung für alle Eingaben.",
        "prerequisites": [],
        "misconceptions": [
            {"id": "m-lokal", "text": "Eine geänderte Zahl betrifft nur eine bestimmte Eingabe."},
            {"id": "m-nur-strecken", "text": "Eine Matrix macht Vektoren nur länger oder kürzer, die Richtung bleibt."},
            {"id": "m-kein-verlust", "text": "Eine Matrix kann keine Information vernichten."},
        ],
        "bridge": {"terms": [{"bridge": "linear layer", "local": "lineare Schicht"}, {"bridge": "matrix multiplication", "local": "Matrixmultiplikation"}, {"bridge": "rank", "local": "Rang"}],
                   "core": "A linear layer multiplies its input by a weight matrix; changing one entry changes the map for every input.",
                   "quotes": ["A rank-deficient matrix collapses some directions to zero."]},
    },
    {
        "id": "speicherbedarf", "title": "Speicher = Parameter × Byte",
        "core": "Wie viel Speicher ein Modell braucht, ist Anzahl der Parameter mal Byte pro Zahl. Zum Laufenlassen in bf16 sind das 2 Byte pro Parameter, für volles Training rund 16.",
        "prerequisites": ["gewichte"],
        "misconceptions": [
            {"id": "m-1byte", "text": "Ein Modell mit 7 Milliarden Parametern braucht 7 GB."},
            {"id": "m-training-gleich", "text": "Training braucht so viel Speicher wie das Laufenlassen."},
            {"id": "m-bits-bytes", "text": "Die Zahl im Formatnamen (16 bei bf16) ist die Zahl der Byte."},
        ],
        "bridge": {"terms": [{"bridge": "inference", "local": "Laufenlassen"}, {"bridge": "unified memory", "local": "gemeinsamer Speicher"}, {"bridge": "precision", "local": "Zahlenformat"}],
                   "core": "Memory ≈ number of parameters × bytes per parameter: 2 bytes in bf16 for inference, about 16 for full fine-tuning with Adam.",
                   "quotes": ["An 8B model in bf16 needs about 16 GB just for the weights."]},
    },
]

SKILLS = [
    {"id": "matrix-speicher", "title": "Parameter und Speicher einer Matrix", "concepts": ["speicherbedarf", "matrix-abbildung"],
     "generator": {"module": "param-memory"},
     "errorRules": [
         {"id": "added-dims", "text": "Du hast die beiden Breiten addiert. Jede der Ausgabezahlen hat ein eigenes Gewicht für jede Eingabezahl: Das ist ein Produkt.", "misconception": "m-lokal"},
         {"id": "forgot-bytes", "text": "Das ist die Zahl der Parameter, nicht der Speicher. Jeder Parameter belegt so viele Byte, wie das Format vorgibt.", "misconception": "m-1byte"},
         {"id": "bits-not-bytes", "text": "Du hast mit Bits statt Byte gerechnet. 16 Bit sind 2 Byte.", "misconception": "m-bits-bytes"},
     ]},
]

LAB_SETUP = """Alle Praxisteile laufen in einem Container von NVIDIA. Er bringt PyTorch mit CUDA für den ARM-Prozessor (*aarch64*) des Spark mit. Viele fertige Python-Pakete gibt es nur für x86-Rechner, der Container erspart dir diese Baustelle.

Öffne ein Terminal auf dem Spark (oder per SSH) und starte:

""" + sh("""mkdir -p ~/llm-labor && cd ~/llm-labor
docker run --gpus all -it --rm --ipc=host \\
  -v $HOME/.cache/huggingface:/root/.cache/huggingface \\
  -v $PWD:/workspace -w /workspace \\
  nvcr.io/nvidia/pytorch:25.11-py3""") + """

Gibt es im NGC-Katalog ein neueres Tag, nimm das. Der Ordner `~/llm-labor` ist im Container `/workspace`: Dateien bleiben erhalten, auch wenn du den Container beendest. Heruntergeladene Modelle landen im Hugging-Face-Cache und werden nur einmal geladen."""

LAB_PIP = """Im Container installierst du die Hugging-Face-Bibliotheken. PyTorch lässt du so, wie der Container es mitbringt:

""" + sh("""pip install -U transformers accelerate datasets peft
python -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name())\"""") + """

Die zweite Zeile sollte `True` und den Namen der GPU zeigen. Steht dort `False`, fehlt beim `docker run` das `--gpus all`.

**Speicher beobachten:** Auf dem Spark teilen sich CPU und GPU 128 GB (*unified memory*). Darum zeigt `nvidia-smi` keinen Speicherverbrauch an. Nimm in einem zweiten Terminal `free -h` oder das DGX Dashboard. Wird der Speicher knapp, obwohl kaum etwas läuft, hält Linux oft noch Dateien im Cache. Den leerst du außerhalb des Containers mit `sudo sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'`.

**Andere GPU?** Mit einer NVIDIA-Karte unter Linux geht alles genauso, mit dem x86-Container desselben Namens. Für dieses Kapitel reichen 4 GB Grafikspeicher."""

LAB_RUN = """Lege die Datei `k1_gewichte.py` in `~/llm-labor` an und starte sie im Container mit `python k1_gewichte.py`. Sie lädt **Qwen3-0.6B**, ein kleines Modell mit offenen Gewichten (Apache-2.0-Lizenz, ohne Anmeldung).

""" + code("k1_gewichte.py")

LAB_WATCH = """**Worauf du achten solltest:**

- Teil 1 listet die Tensoren von Schicht 0. Alle anderen Schichten haben dieselben Namen und Formen, nur andere Zahlen. Mehr steht nicht in der Datei: keine Texte, keine Regeln.
- Teil 3 setzt **eine** Matrix auf null. Oft bleibt die Antwort fast gleich, weil viele Schichten zusammenarbeiten. Probier `LAYER=0 python k1_gewichte.py`: Frühe Schichten sind meist empfindlicher.
- Teil 4 verrauscht alle Gewichte ein bisschen. Bei kleinem Rauschen passiert wenig, ab einer Schwelle zerfällt der Text. Das Können ist über Millionen Zahlen verteilt, nicht an einer Stelle gespeichert.
- Schreibe dir die Zahl der Parameter auf und rechne nach: 2 Byte pro Zahl in bf16. Passt das zur Größe der Datei im Ordner `~/.cache/huggingface`?"""

CHAPTER = {
    "id": "k1", "title": "Ein Modell ist eine Datei voller Zahlen",
    "concepts": ["gewichte", "matrix-abbildung", "speicherbedarf"], "skills": ["matrix-speicher"],
    "blocks": [
        {"id": "k1-datei", "type": "explanation", "title": "Was du herunterlädst", "concepts": ["gewichte"],
         "text": "Wenn du ein Open-Weights-Modell herunterlädst, bekommst du vor allem eine große Datei mit Zahlen: die **Gewichte** (*weights*), auch **Parameter** (*parameters*) genannt. Sie sind zu Tabellen geordnet, den **Tensoren** (*tensors*). Eine zweidimensionale Tabelle heißt Matrix.\n\nIn der Datei stehen keine Texte, keine Fakten und keine Regeln. Der Programmcode, der die Zahlen benutzt, ist ein paar hundert Zeilen lang und für viele Modelle fast gleich.\n\nDaraus folgt der Grundgedanke dieses Kurses: **Wer die Zahlen ändert, ändert das Modell.** Fine-Tuning, LoRA, Quantisierung, Steering und Merging sind nur verschiedene Arten, diese Zahlen zu verändern.",
         "figure": {"module": "matrix2d", "params": {"a": 1, "b": 0, "c": 0, "d": 1, "probe": [1, 1], "probeLabel": "Eingabe", "fixed": ["a", "b", "c", "d"]},
                    "sequence": [{"b": 0.5}, {"a": 1.5, "c": 0.5}, {"a": 0.5, "b": -1, "c": 1, "d": 0.5}, {"a": 1, "b": 0, "c": 0, "d": 1}], "interval": 1800,
                    "caption": "Vier Zahlen, eine Abbildung: Jede neue Zahl verschiebt das ganze Gitter und damit auch, wo die graue Eingabe landet (grün)."}},
        {"id": "k1-matrix", "type": "explanation", "title": "Eine Matrix verbiegt den Raum", "concepts": ["matrix-abbildung"],
         "text": "Ein Modell rechnet mit Vektoren, also Listen von Zahlen. Eine Gewichtsmatrix macht aus einem Vektor einen neuen Vektor. Das nennt man eine **lineare Schicht** (*linear layer*).\n\nIn zwei Dimensionen kann man das sehen. Die linke Spalte der Matrix (a, c) sagt, wohin der Pfeil (1, 0) fällt. Die rechte Spalte (b, d) sagt, wohin (0, 1) fällt. Jeder andere Punkt kommt mit, als wäre die Ebene aus Gummi.\n\n- Die Matrix kann drehen, strecken, scheren und spiegeln.\n- Eine Zahl zu ändern verändert das **ganze Gitter**, also das Ergebnis für jede Eingabe.\n- Liegen beide Spalten auf einer Linie, wird die Fläche null. Dann landen verschiedene Eingaben auf demselben Punkt, und die Information, die sie unterschied, ist weg. Die Zahl der Richtungen, die übrig bleiben, heißt **Rang** (*rank*). Den brauchst du in Kapitel 6 für LoRA wieder.\n\nIn einem echten Modell hat ein Vektor nicht 2, sondern über tausend Zahlen. Das Prinzip bleibt gleich."},
        {"id": "k1-sim", "type": "simulation", "title": "Probier die Matrix aus", "concepts": ["matrix-abbildung"], "module": "matrix2d",
         "text": "Zieh die Pfeilspitzen mit dem Finger oder nutze − und +. Der orange Pfeil ist die linke Spalte, der blaue die rechte.",
         "params": {"a": 1, "b": 0, "c": 0, "d": 1, "probe": [1, 1]}, "items": ["mat-exp-ziel", "mat-exp-kollaps"]},
        {"id": "k1-modell", "type": "walkthrough", "title": "Vom Pfeil zum Sprachmodell", "concepts": ["gewichte", "matrix-abbildung"],
         "steps": [
             {"title": "Eine Schicht, viele Matrizen", "text": "Eine Schicht (*layer*) eines Sprachmodells besteht aus wenigen Matrizen: vier für die Attention (Kapitel 4) und drei für das MLP, ein kleines Netz, das jeden Vektor einzeln umformt."},
             {"title": "Viele Schichten hintereinander", "text": "Qwen3-0.6B hat 28 solche Schichten. Jede hat dieselben Matrizen in derselben Form, aber eigene Zahlen. Ein Vektor hat dort 1.024 Zahlen."},
             {"title": "Dazu eine Tabelle für das Vokabular", "text": "Für jedes der rund 152.000 Textstücke (*tokens*) gibt es eine Zeile mit 1.024 Zahlen. Allein das sind 155 Millionen Parameter (Kapitel 2)."},
             {"title": "Zusammen rund 0,6 Milliarden", "text": "Daher der Name: 0.6B steht für 0,6 Milliarden (*billion*) Parameter. Ein 8B-Modell hat breitere Vektoren und mehr Schichten, aber keine anderen Bauteile."},
             {"title": "Und das Wissen?", "text": "Dass Paris die Hauptstadt von Frankreich ist, steht an keiner bestimmten Stelle. Es entsteht, wenn der Vektor eines Satzes durch alle Matrizen läuft. Viele Gewichte tragen ein bisschen bei, und jedes Gewicht trägt zu vielen Dingen bei."},
         ]},
        {"id": "k1-speicher", "type": "comparison", "title": "Was ein Modell an Speicher braucht", "concepts": ["speicherbedarf"],
         "text": "Speicher ist Parameter mal Byte pro Zahl. Ein Byte hat 8 Bit. Die Zahl im Formatnamen zählt Bits, nicht Byte. 1 GB rechnen wir hier als 1 Milliarde Byte.",
         "columns": ["Zahlenformat (*precision*)", "Byte pro Zahl", "8B-Modell"],
         "rows": [["fp32", "4", "32 GB"], ["bf16 (Standard zum Laufenlassen)", "2", "16 GB"], ["int8", "1", "8 GB"], ["4 Bit (Kapitel 7)", "0,5", "4 GB"], ["volles Training mit AdamW (Kapitel 5)", "≈ 16", "≈ 128 GB"]]},
        {"id": "k1-rechnen", "type": "practice", "title": "Üben: Parameter und Speicher", "skill": "matrix-speicher"},
        {"id": "k1-labor-start", "type": "walkthrough", "title": "Praxis: Dein Labor auf dem Spark", "concepts": ["gewichte", "speicherbedarf"],
         "text": "Ab jetzt probierst du jedes Kapitel am echten Modell aus. Einmal einrichten, dann immer wieder benutzen.",
         "steps": [
             {"title": "Container starten", "text": LAB_SETUP},
             {"title": "Bibliotheken und Speicher", "text": LAB_PIP},
             {"title": "Das Modell zerlegen", "text": LAB_RUN},
             {"title": "Was du siehst", "text": LAB_WATCH},
         ]},
        {"id": "k1-szenario", "type": "scenario", "title": "Passt das auf den Spark?", "concepts": ["speicherbedarf"],
         "text": "Du willst wissen, welche Modelle du auf deinem Spark mit 128 GB gemeinsamem Speicher laufen lassen und welche du trainieren kannst.",
         "items": ["sp-szenario-32b"]},
    ],
}

SIM_MATRIX = {"module": "matrix2d", "params": {"a": 1, "b": 0, "c": 0, "d": 1, "probe": [1, 1]}}

ITEMS = [
    # --- pretest
    mc("k1-pre", "gewichte", "modelldatei", "prediction",
       "Du öffnest die Datei eines Sprachmodells, ohne es auszuführen. Was findest du darin hauptsächlich?",
       [O("Viele Tabellen mit Zahlen", "Genau. Die Datei besteht fast nur aus Gewichten, geordnet nach Namen wie `layers.3.mlp.down_proj.weight`.", ok=True),
        O("Eine komprimierte Sammlung der Trainingstexte", "Die Trainingstexte sind nicht in der Datei. Ein 0,6B-Modell ist etwa 1,2 GB groß, trainiert wurde es auf Billionen Tokens: Das passt nicht hinein.", mis="m-datenbank"),
        O("Regeln, wie man Sätze bildet", "Regeln stehen nirgends. Grammatik zeigt sich erst, wenn Vektoren durch die Zahlen laufen.", mis="m-code")],
       pretest=True),
    # --- gewichte
    mc("gw-quiz-datenbank", "gewichte", "chatbot", "diagnosis",
       "Ein Kollege sagt: „Der Chatbot hat die Antwort bestimmt in seinen Trainingsdaten nachgeschlagen.“ Was stimmt daran nicht?",
       [O("Das Modell hat keinen Zugriff auf seine Trainingsdaten. Es rechnet die Antwort mit seinen Gewichten aus.", "Richtig. Die Daten haben beim Training die Gewichte geformt und sind danach weg. Darum kann ein Modell auch Dinge erfinden, die nie in den Daten standen.", ok=True),
        O("Nichts, die Trainingsdaten sind in den Gewichten gespeichert und werden durchsucht.", "Durchsucht wird nichts. Die Gewichte sind keine Datenbank, sondern Zahlen einer Rechnung. Manche Texte kann ein Modell wörtlich wiedergeben, aber auch das ist Rechnung, kein Nachschlagen.", mis="m-datenbank"),
        O("Der Chatbot schlägt nicht nach, er fragt eine Suchmaschine.", "Manche Chat-Produkte rufen tatsächlich eine Suche auf. Das Modell selbst aber rechnet nur mit seinen Gewichten.")]),
    mc("gw-quiz-code", "gewichte", "modelldatei", "transfer",
       "Du lädst zwei Modelle derselben Familie: Qwen3-0.6B und Qwen3-8B. Was unterscheidet sich zwischen ihnen?",
       [O("Vor allem die Zahl und die Werte der Gewichte. Der Code ist fast derselbe.", "Genau. Beide nutzen dieselbe Modellklasse in `transformers`. Das größere hat breitere Vektoren, mehr Schichten und andere Zahlen.", ok=True),
        O("Das 8B-Modell hat einen viel längeren Programmcode mit mehr Wissen.", "Der Code ist gleich. Wissen steckt nicht im Code, sondern in den Gewichten.", mis="m-code"),
        O("Das 8B-Modell hat zusätzlich eine Datenbank mit Fakten.", "Es gibt keine Datenbank. Es gibt nur mehr Gewichte.", mis="m-datenbank")]),
    mc("gw-quiz-rauschen", "gewichte", "spark", "prediction",
       "Du addierst auf **jedes** Gewicht ein winziges zufälliges Rauschen, ein Hundertstel seiner üblichen Größe. Was erwartest du?",
       [O("Die Antworten bleiben fast gleich.", "Richtig. Kleine Änderungen an vielen Gewichten verschieben das Ergebnis nur wenig. Erst größeres Rauschen lässt den Text zerfallen. Probier es mit Teil 4 des Skripts.", ok=True),
        O("Bestimmte Fakten verschwinden, andere bleiben.", "Das würde passen, wenn jedes Gewicht ein Faktum speichern würde. Tut es aber nicht: Fakten sind über viele Gewichte verteilt, darum schadet leichtes Rauschen kaum.", mis="m-ein-gewicht"),
        O("Das Modell gibt nur noch Unsinn aus.", "Bei so kleinem Rauschen nicht. Modelle sind robust gegen kleine Störungen, sonst würde auch Quantisierung (Kapitel 7) nicht funktionieren.")]),
    mc("gw-quiz-ein-gewicht", "gewichte", "finetune", "diagnosis",
       "Jemand will einem Modell beibringen, dass die Fähre nach Varnholm nur dienstags fährt. Sein Plan: „Ich suche das Gewicht, in dem die Fährzeiten stehen, und ändere es.“ Warum geht das nicht?",
       [O("Es gibt kein solches Gewicht. Wissen ist über viele Gewichte verteilt, und jedes Gewicht wirkt bei vielem mit.", "Genau. Darum ändert man Wissen durch Training (Kapitel 5): Das verschiebt viele Gewichte ein kleines Stück.", ok=True),
        O("Das Gewicht gibt es, aber man darf es nicht ändern.", "Ändern dürfte man jedes Gewicht. Nur gibt es keines, das für die Fähre allein zuständig ist.", mis="m-ein-gewicht"),
        O("Man müsste den Programmcode ändern, nicht die Gewichte.", "Im Code steht kein Wissen. Ändern muss man die Gewichte, aber viele auf einmal.", mis="m-code")]),
    chain("gw-kette", "gewichte", "chatbot",
          "Was passiert, wenn ein Modell den Satz „Die Hauptstadt von Frankreich ist“ fortsetzt? Bring die Schritte in die richtige Reihenfolge.",
          ["Der Text wird in Tokens zerlegt, jedes bekommt eine Nummer.", "Für jede Nummer wird ein Vektor aus einer Tabelle geholt.",
           "Die Vektoren laufen durch die Matrizen aller Schichten.", "Am Ende entstehen Punktzahlen für alle möglichen nächsten Tokens.", "Das Token mit hoher Punktzahl, etwa „Paris“, wird ausgegeben."],
          hints=["Am Anfang steht Text, am Ende ein einzelnes neues Token."]),
    explain("gw-erklaeren", "gewichte", "modelldatei",
            "Eine Freundin fragt: „Wenn ich ein Open-Weights-Modell herunterlade, habe ich dann die Trainingsdaten?“ Erkläre ihr in zwei, drei Sätzen, was sie bekommt.",
            ["Sie bekommt die Gewichte: viele Zahlen in Tabellen.", "Die Trainingsdaten sind nicht enthalten, sie haben nur die Zahlen geformt.", "Das Verhalten entsteht, wenn Eingaben durch diese Zahlen gerechnet werden."],
            "Du bekommst die Gewichte, also Milliarden Zahlen in Tabellen, und etwas Code, der damit rechnet. Die Trainingsdaten sind nicht dabei. Sie haben beim Training die Zahlen eingestellt, und alles, was das Modell kann, entsteht, wenn Text durch diese Zahlen gerechnet wird."),
    mc("gw-bruecke", "gewichte", "paper", "bridge",
       "In einer Modellkarte steht: *„We release the model weights under Apache 2.0; the training data is not released.“* Was bekommst du?",
       [O("Die Gewichte zur freien Nutzung, aber nicht die Daten, mit denen trainiert wurde.", "Genau. *Weights* sind die Gewichte, *training data* die Trainingsdaten. Das ist der Normalfall bei Open-Weights-Modellen.", ok=True),
        O("Die Trainingsdaten, aber keine Gewichte.", "Umgekehrt: *weights* werden veröffentlicht, *training data* nicht."),
        O("Ein Modell, das seine Trainingsdaten durchsuchen kann.", "Davon steht nichts da, und so funktionieren Modelle auch nicht.", mis="m-datenbank")]),
    # --- matrix
    experiment("mat-exp-ziel", "matrix-abbildung", "spark",
               "Die graue Eingabe ist (1, 1). Stell die Matrix so ein, dass sie genau auf **(2, 0)** landet, ohne dass die Fläche null wird. Dann tippe auf **Prüfen**.",
               SIM_MATRIX, {"probeX": 2, "probeY": 0, "collapsed": False}, {"a": 1, "b": 1, "c": 1, "d": -1},
               "(1, 1) wird zu (a + b, c + d). Mit a + b = 2 und c + d = 0 landet sie auf (2, 0), und weil die Spalten nicht auf einer Linie liegen, bleibt die Fläche erhalten.",
               "Die Ausgabe ist (a + b, c + d). Eine Lösung: a = 1, b = 1, c = 1, d = −1.",
               [{"when": {"probeX": 2, "probeY": 0, "collapsed": True}, "misconception": "m-kein-verlust",
                 "feedback": "Die Eingabe landet richtig, aber die Fläche ist null: Jetzt fallen auch andere Eingaben auf dieselbe Linie und sind nicht mehr zu unterscheiden. Mach die Spalten ungleich."},
                {"when": {"b": 0, "d": 1}, "misconception": "m-lokal",
                 "feedback": "Die rechte Spalte ist noch (0, 1). Die Eingabe (1, 1) nutzt aber **beide** Spalten: Sie landet bei linker plus rechter Spalte."}],
               hints=["Die Eingabe (1, 1) landet bei linker Spalte plus rechter Spalte, also bei (a + b, c + d)."]),
    experiment("mat-exp-kollaps", "matrix-abbildung", "spark",
               "Bring die Ebene dazu, auf eine Linie zusammenzufallen (Fläche 0). Keine der beiden Spalten darf dabei (0, 0) sein. Tippe dann auf **Prüfen**.",
               SIM_MATRIX, {"collapsed": True, "not": {"any": [{"a": 0, "c": 0}, {"b": 0, "d": 0}]}}, {"a": 1, "b": 2, "c": 0.5, "d": 1},
               "Beide Spalten zeigen in dieselbe Richtung, also landet die ganze Ebene auf einer Linie. Was quer zu dieser Linie lag, ist verloren: Der Rang ist 1 statt 2.",
               "Die Fläche wird null, wenn die rechte Spalte ein Vielfaches der linken ist, zum Beispiel (1; 0,5) und (2; 1).",
               [{"when": {"collapsed": True}, "feedback": "Fläche 0 stimmt, aber eine Spalte ist (0, 0). Versuch es mit zwei Spalten, die in dieselbe Richtung zeigen."}],
               hints=["Lass beide Pfeile in dieselbe Richtung zeigen, verschieden lang."]),
    mc("mat-quiz-eine-zahl", "matrix-abbildung", "spark", "prediction",
       "Du änderst in einer 1.024 × 1.024 großen Gewichtsmatrix eine einzige Zahl. Für welche Eingaben ändert sich das Ergebnis dieser Schicht?",
       [O("Für fast alle: Jede Eingabe, deren passende Zahl nicht null ist, kommt anders heraus.", "Richtig. Jede Zahl der Matrix verbindet eine Eingabezahl mit einer Ausgabezahl, und durch diese Verbindung läuft jeder Vektor. Wie bei der Gummi-Ebene: Eine Zahl verschiebt das ganze Gitter.", ok=True),
        O("Nur für eine bestimmte Eingabe, zu der die Zahl gehört.", "Eine Matrix hat keine Fächer für einzelne Eingaben. Jede Eingabe wird mit der ganzen Matrix multipliziert.", mis="m-lokal"),
        O("Für keine, eine Zahl von einer Million fällt nicht ins Gewicht.", "Ins Gewicht fällt sie für alle Eingaben, wenn auch meist wenig. Ob das sichtbar wird, hängt davon ab, wie stark du sie änderst.")]),
    mc("mat-quiz-drehen", "matrix-abbildung", "spark", "prediction",
       "Die Matrix hat a = 0, b = −1, c = 1, d = 0. Was passiert mit dem Pfeil (1, 0)?",
       [O("Er wird um 90° gedreht und zeigt nach oben, auf (0, 1).", "Genau. Die linke Spalte (a, c) = (0, 1) ist das Bild von (1, 0). Die Matrix dreht die ganze Ebene um 90°, die Länge bleibt.", ok=True),
        O("Er bleibt, wo er ist, nur seine Länge ändert sich.", "Eine Matrix kann auch drehen. Hier landet (1, 0) auf der linken Spalte (0, 1).", mis="m-nur-strecken"),
        O("Er verschwindet, weil a = 0 ist.", "a = 0 heißt nur, dass das Bild keinen waagrechten Anteil hat. Der senkrechte Anteil c = 1 bleibt.")]),
    mc("mat-quiz-verlust", "matrix-abbildung", "finetune", "transfer",
       "Eine Schicht bildet 4.096 Zahlen auf nur 64 Zahlen ab und danach wieder auf 4.096. Was folgt daraus?",
       [O("Höchstens 64 Richtungen kommen durch. Alles andere geht in dieser Schicht verloren.", "Richtig. Durch einen Engpass von 64 Zahlen passen höchstens 64 unabhängige Richtungen: Der Rang ist höchstens 64. Genau diese Idee nutzt LoRA (Kapitel 6), um mit wenigen Parametern etwas Nützliches zu lernen.", ok=True),
        O("Nichts geht verloren, die zweite Matrix holt alles zurück.", "Was im Engpass zusammengefallen ist, kann keine Matrix wieder trennen. Zwei verschiedene Eingaben mit derselben 64er-Zwischenform kommen gleich heraus.", mis="m-kein-verlust"),
        O("Die Schicht wird schneller, rechnet aber genau dasselbe.", "Schneller ja, aber nicht dasselbe: Es kommen höchstens 64 Richtungen durch.", mis="m-kein-verlust")]),
    chain("mat-kette", "matrix-abbildung", "modelldatei",
          "Ein Vektor mit 1.024 Zahlen geht durch eine lineare Schicht mit einer 3.072 × 1.024 Matrix. Was passiert nacheinander?",
          ["Jede der 3.072 Zeilen der Matrix wird mit dem Eingangsvektor verrechnet.", "Dabei wird jede Eingabezahl mit ihrem Gewicht malgenommen und alles aufsummiert.", "Jede Zeile liefert so eine Zahl des Ausgangsvektors.", "Heraus kommt ein Vektor mit 3.072 Zahlen."]),
    explain("mat-erklaeren", "matrix-abbildung", "finetune",
            "Warum kann man nicht „nur eine Eingabe“ ändern, indem man eine Zahl in einer Gewichtsmatrix ändert? Erkläre es mit dem Bild der Gummi-Ebene.",
            ["Jede Eingabe wird mit der ganzen Matrix verrechnet.", "Eine Zahl ändern verschiebt die ganze Abbildung, also das Gitter.", "Darum kommt jede Eingabe, die diese Zahl nutzt, anders heraus."],
            "Eine Matrix ist wie eine Gummi-Ebene, die gedehnt und gedreht wird. Jede Eingabe ist ein Punkt darauf. Ändere ich eine Zahl, verzieht sich die ganze Ebene, und alle Punkte rutschen mit, nicht nur einer."),
    mc("mat-bruecke", "matrix-abbildung", "paper", "bridge",
       "In einem Paper steht: *„The update matrix has low rank, so it only changes a few directions.“* Was ist gemeint?",
       [O("Die Änderungsmatrix hat einen niedrigen Rang und wirkt nur auf wenige Richtungen.", "Genau. *Low rank* heißt niedriger Rang: Die Matrix lässt nur wenige Richtungen durch. Das ist die Idee hinter LoRA.", ok=True),
        O("Die Matrix ist unwichtig und kann weg.", "*Low rank* heißt nicht unwichtig, sondern: wirkt nur in wenigen Richtungen."),
        O("Die Matrix ändert nur wenige Eingaben.", "Sie wirkt auf alle Eingaben, aber nur entlang weniger Richtungen.", mis="m-lokal")]),
    # --- speicher
    mc("sp-szenario-32b", "speicherbedarf", "spark", "transfer",
       "Ein Modell hat 32 Milliarden Parameter. Was geht auf deinem Spark mit 128 GB?",
       [O("Laufenlassen in bf16 geht (64 GB), volles Fine-Tuning nicht (rund 512 GB).", "Richtig. 32 × 2 Byte = 64 GB zum Laufenlassen. Volles Training braucht etwa 16 Byte pro Parameter, also rund 512 GB. Dafür gibt es LoRA (Kapitel 6).", ok=True),
        O("Beides geht, 32 GB sind weniger als 128 GB.", "32 Milliarden Parameter sind nicht 32 GB. Jeder Parameter braucht in bf16 zwei Byte.", mis="m-1byte"),
        O("Beides geht, Training braucht ja nicht mehr Speicher als Laufenlassen.", "Training braucht viel mehr: zu jedem Gewicht kommen ein Gradient und zwei Zahlen des Optimierers.", mis="m-training-gleich")]),
    mc("sp-quiz-7b", "speicherbedarf", "modelldatei", "prediction",
       "Wie groß ist die Datei eines Modells mit 7 Milliarden Parametern in bf16 ungefähr?",
       [O("Etwa 14 GB", "Richtig: 7 Milliarden × 2 Byte = 14 Milliarden Byte.", ok=True),
        O("Etwa 7 GB", "Das wäre ein Byte pro Parameter. bf16 braucht zwei.", mis="m-1byte"),
        O("Etwa 112 GB", "Das ist mit 16 gerechnet. Die 16 in bf16 sind Bits, also 2 Byte.", mis="m-bits-bytes")]),
    mc("sp-quiz-training", "speicherbedarf", "finetune", "diagnosis",
       "Ein Bekannter hat ein 8B-Modell auf seiner Grafikkarte mit 24 GB problemlos laufen lassen. Beim vollen Fine-Tuning bricht es sofort mit „out of memory“ ab. Woran liegt das?",
       [O("Training braucht pro Parameter zusätzlich Gradient und Optimierer-Zustand, zusammen etwa 16 statt 2 Byte.", "Genau. 8B × 16 Byte sind rund 128 GB, dazu kommen Aktivierungen. Zum Laufenlassen reichen 16 GB.", ok=True),
        O("Die Karte ist kaputt, dasselbe Modell braucht beim Training gleich viel.", "Training braucht ein Vielfaches: Für jedes Gewicht werden ein Gradient und zwei Zahlen des Optimierers gespeichert.", mis="m-training-gleich"),
        O("Er hat zu lange trainiert, der Speicher läuft langsam voll.", "Der Abbruch kommt sofort beim ersten Schritt, weil schon Gradienten und Optimierer-Zustand nicht passen.")]),
    mc("sp-quiz-unified", "speicherbedarf", "spark", "transfer",
       "Auf deinem Spark zeigt `nvidia-smi` beim Speicher nur „Not Supported“. Wie findest du heraus, wie viel Speicher dein Training belegt?",
       [O("Mit `free -h`, dem DGX Dashboard oder `torch.cuda.max_memory_allocated()` im Skript", "Richtig. CPU und GPU teilen sich den Speicher (*unified memory*), darum gibt es keinen getrennten Grafikspeicher, den `nvidia-smi` zählen könnte.", ok=True),
        O("Gar nicht, die GPU hat keinen eigenen Speicher, also braucht das Training keinen.", "Das Training braucht genauso Speicher, nur aus dem gemeinsamen Topf von 128 GB."),
        O("Indem ich die Dateigröße des Modells nachsehe", "Die Datei zeigt nur die Gewichte. Beim Training kommt viel mehr dazu.", mis="m-training-gleich")]),
    chain("sp-kette", "speicherbedarf", "spark",
          "Du willst schätzen, ob ein Modell auf deinen Spark passt. In welcher Reihenfolge gehst du vor?",
          ["Zahl der Parameter nachsehen, etwa 8B im Modellnamen.", "Entscheiden: nur laufen lassen oder voll trainieren?", "Byte pro Parameter wählen: 2 für bf16, rund 16 für volles Training.",
           "Malnehmen und mit den 128 GB vergleichen.", "Platz für Aktivierungen und den Rest des Systems lassen."]),
    explain("sp-erklaeren", "speicherbedarf", "finetune",
            "Erkläre einem Kollegen, warum ein Modell, das bequem auf deinen Spark passt, beim vollen Fine-Tuning trotzdem zu groß sein kann.",
            ["Beim Laufenlassen braucht man nur die Gewichte, in bf16 2 Byte pro Parameter.", "Beim Training kommen für jedes Gewicht Gradient und Optimierer-Zustand hinzu, zusammen etwa 16 Byte.", "Dazu kommen Aktivierungen, die mit Batchgröße und Textlänge wachsen."],
            "Zum Laufenlassen braucht man nur die Gewichte, in bf16 zwei Byte pro Parameter. Beim vollen Training speichert man zu jedem Gewicht zusätzlich seinen Gradienten und zwei Zahlen für AdamW, meist in fp32: zusammen etwa 16 Byte. Ein 8B-Modell braucht also 16 GB zum Laufen, aber rund 128 GB zum Trainieren, plus Aktivierungen."),
    mc("sp-bruecke", "speicherbedarf", "paper", "bridge",
       "In einer Anleitung steht: *„Full fine-tuning requires roughly 16 bytes per parameter with AdamW in mixed precision.“* Was heißt das für ein 4B-Modell?",
       [O("Etwa 64 GB für volles Training, ohne Aktivierungen", "Richtig: 4 Milliarden × 16 Byte = 64 GB. *Mixed precision* heißt: gerechnet wird in bf16, gespeichert in fp32.", ok=True),
        O("Etwa 8 GB, so viel wie zum Laufenlassen", "8 GB reichen zum Laufenlassen in bf16, nicht zum Training.", mis="m-training-gleich"),
        O("Etwa 16 GB, ein Byte pro Parameter mal 4", "Gemeint sind 16 Byte **pro Parameter**, nicht 16 GB insgesamt.", mis="m-1byte")]),
]
