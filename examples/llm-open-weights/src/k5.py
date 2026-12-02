from common import O, mc, chain, explain, experiment, code

TOKENS = [{"id": "blau", "label": "blau", "logit": 4}, {"id": "grau", "label": "grau", "logit": 2.5}, {"id": "klar", "label": "klar", "logit": 2},
          {"id": "gruen", "label": "grün", "logit": 0.5}, {"id": "kaese", "label": "Käse", "logit": -1}]

CONCEPTS = [
    {
        "id": "loss", "title": "Der Loss misst Überraschung",
        "core": "Training prüft an jeder Stelle eines Textes, wie viel Wahrscheinlichkeit das Modell dem tatsächlich folgenden Token gegeben hat. Wenig Wahrscheinlichkeit heißt hoher Verlust: −ln p.",
        "prerequisites": ["logits"],
        "misconceptions": [
            {"id": "m-auswendig-speichern", "text": "Training legt die Texte im Modell ab wie in einem Archiv."},
            {"id": "m-binaer", "text": "Der Loss zählt nur, ob das wahrscheinlichste Token richtig war."},
        ],
        "bridge": {"terms": [{"bridge": "loss", "local": "Verlust"}, {"bridge": "cross-entropy", "local": "Kreuzentropie"}, {"bridge": "perplexity", "local": "Perplexität"}, {"bridge": "labels", "local": "Zieltokens"}],
                   "core": "The language-modeling loss is the cross-entropy: the negative log-probability of the actual next token, averaged over positions.",
                   "quotes": ["Perplexity is the exponential of the average cross-entropy loss."]},
    },
    {
        "id": "gradientenabstieg", "title": "Gradientenabstieg",
        "core": "Der Gradient sagt für jedes Gewicht, in welche Richtung eine kleine Änderung den Loss senkt. Ein Schritt verschiebt alle Gewichte gleichzeitig ein Stück. Die Lernrate bestimmt, wie weit.",
        "prerequisites": ["loss", "gewichte"],
        "misconceptions": [
            {"id": "m-zustaendiges-gewicht", "text": "Training sucht das eine zuständige Gewicht und ändert nur dieses."},
            {"id": "m-gross-schnell", "text": "Eine größere Lernrate führt immer schneller ans Ziel."},
            {"id": "m-direkt-ziel", "text": "Ein Trainingsschritt springt direkt zur besten Lösung."},
        ],
        "bridge": {"terms": [{"bridge": "gradient", "local": "Gradient"}, {"bridge": "learning rate", "local": "Lernrate"}, {"bridge": "backpropagation", "local": "Rückwärtsrechnung"}, {"bridge": "optimizer", "local": "Optimierer"}],
                   "core": "Gradient descent moves every parameter a small step against its gradient; the learning rate sets the step size.",
                   "quotes": ["A learning rate that is too high makes the loss diverge."]},
    },
    {
        "id": "vergessen", "title": "Fine-Tuning und Vergessen",
        "core": "Fine-Tuning trainiert ein fertiges Modell weiter. Es verschiebt dieselben Gewichte, die das alte Können tragen. Zu große oder zu viele Schritte überschreiben altes Können.",
        "prerequisites": ["gradientenabstieg"],
        "misconceptions": [
            {"id": "m-nur-hinzufuegen", "text": "Fine-Tuning fügt neues Wissen hinzu, ohne Bestehendes zu verändern."},
            {"id": "m-mehr-besser", "text": "Mehr Epochen machen das Modell immer besser."},
        ],
        "bridge": {"terms": [{"bridge": "fine-tuning", "local": "Feintuning"}, {"bridge": "catastrophic forgetting", "local": "katastrophales Vergessen"}, {"bridge": "epoch", "local": "Epoche"}, {"bridge": "overfitting", "local": "Überanpassung"}],
                   "core": "Fine-tuning continues training from pretrained weights; large or long updates cause catastrophic forgetting and overfitting.",
                   "quotes": ["Lower learning rates and fewer epochs reduce catastrophic forgetting."]},
    },
]

SKILLS = [
    {"id": "trainings-speicher", "title": "Speicher fürs Laufen und Trainieren", "concepts": ["vergessen", "gradientenabstieg"], "generator": {"module": "train-memory"},
     "errorRules": [
         {"id": "forgot-bytes", "text": "Das ist die Zahl der Parameter in Milliarden. Jeder braucht in bf16 noch 2 Byte.", "misconception": "m-1byte"},
         {"id": "fp32-weights", "text": "Du hast mit 4 Byte (fp32) gerechnet. Zum Laufenlassen nimmt man bf16, also 2 Byte."},
         {"id": "only-weights", "text": "Das reicht nur für die Gewichte in bf16. Beim Training kommen Gradient und zwei Zahlen des Optimierers dazu, alles meist in fp32.", "misconception": "m-training-gleich"},
         {"id": "forgot-optimizer", "text": "Da fehlt etwas. AdamW merkt sich pro Gewicht zwei Zahlen (je 4 Byte). Zusammen mit Gewicht und Gradient in fp32 sind das 16 Byte.", "misconception": "m-training-gleich"},
     ]},
]

LAB = """Lege `k5_finetune.py` an. Es trainiert Qwen3-0.6B **voll**: Jedes der 0,6 Milliarden Gewichte wird verändert. Auf dem Spark braucht das gut 10 GB und dauert wenige Minuten.

""" + code("k5_finetune.py")

LAB_RUNS = """Starte drei Läufe mit verschiedener Lernrate. Jeder Lauf beginnt wieder beim Originalmodell, weil das Skript nichts speichert.

```bash
LR=1e-5 python k5_finetune.py | tee lauf_1e-5.txt
LR=1e-4 python k5_finetune.py | tee lauf_1e-4.txt
LR=1e-3 python k5_finetune.py | tee lauf_1e-3.txt
```

Vergleiche in den drei Dateien: Wie schnell fällt der **Loss neu**? Was passiert mit dem **Loss alt** und mit der Antwort auf die Frankreich-Frage?"""

LAB_WATCH = """**Worauf du achten solltest:**

- Mit **1e-5** fällt der Loss langsam. Vielleicht kennt das Modell nach sechs Epochen erst einige Fakten. Altes Wissen bleibt fast unberührt.
- Mit **1e-4** lernt es die Fakten meist schnell. Beobachte den alten Loss: Steigt er schon?
- Mit **1e-3** wird es typischerweise wild: Der Loss springt, die Gradientennorm ist groß, und oft leidet auch „Die Hauptstadt von Frankreich ist“. Das ist **katastrophales Vergessen** (*catastrophic forgetting*).
- Fällt der Loss neu fast auf null, während die Antworten nur noch die Trainingssätze nachplappern, ist das **Überanpassung** (*overfitting*): 16 Sätze sind sehr wenig.
- Die letzte Zeile zeigt die Speicher-Spitze. Rechne nach: 0,6 Milliarden × 16 Byte ≈ 10 GB, plus Aktivierungen.

**Größer werden:** Mit `MODEL=Qwen/Qwen3-1.7B` brauchst du rund 27 GB, mit `Qwen/Qwen3-4B` rund 64 GB plus Aktivierungen. Ein 8B-Modell voll zu trainieren passt nicht mehr in 128 GB. Dafür kommt in Kapitel 6 LoRA.

Wenn der Speicher knapp wird, obwohl die Rechnung passt, leere den Datei-Cache von Linux (Kapitel 1)."""

CHAPTER = {
    "id": "k5", "title": "Lernen heißt Gewichte verschieben",
    "concepts": ["loss", "gradientenabstieg", "vergessen"], "skills": ["trainings-speicher"],
    "blocks": [
        {"id": "k5-loss", "type": "explanation", "title": "Wie überrascht war das Modell?", "concepts": ["loss"],
         "text": "Training braucht ein Maß dafür, wie gut das Modell gerade ist. Bei Sprachmodellen ist das einfach: Man nimmt einen echten Text und lässt das Modell an jeder Stelle das nächste Token vorhersagen. Das tatsächlich folgende Token ist die Lösung, das **Zieltoken** (*label*).\n\nDann schaut man, wie viel Wahrscheinlichkeit das Modell genau diesem Token gegeben hat. Der **Verlust** (*loss*) ist −ln p:\n\n- p = 100 %: Loss 0, keine Überraschung.\n- p = 50 %: Loss 0,69.\n- p = 1 %: Loss 4,6, große Überraschung.\n\nGemittelt über alle Stellen heißt das **Kreuzentropie** (*cross-entropy*). Es zählt also nicht nur, ob das beste Token stimmt, sondern wie viel Wahrscheinlichkeit auf dem richtigen lag. Rechnest du e hoch Loss, bekommst du die **Perplexität** (*perplexity*): Zwischen wie vielen Tokens schwankt das Modell gefühlt?",
         "figure": {"module": "softmax", "params": {"tokens": TOKENS, "context": "Im Text steht „Der Himmel ist blau“. Loss an dieser Stelle: −ln p(blau)", "fixed": ["temperature", "boost"]},
                    "sequence": [{"temperature": 1}], "caption": "Das Modell gibt „blau“ 72 %. Der Loss ist −ln 0,72 ≈ 0,33. Hätte es „Käse“ gestanden, wäre der Loss bei 5,6."}},
        {"id": "k5-gd", "type": "explanation", "title": "Bergab gehen", "concepts": ["gradientenabstieg"],
         "text": "Der Loss hängt von allen Gewichten ab. Man kann ihn sich als Landschaft vorstellen: Jede Stellung der Gewichte ist ein Ort, der Loss ist die Höhe. Training sucht ein Tal.\n\nDer **Gradient** (*gradient*) sagt für jedes einzelne Gewicht: Wenn ich dich ein bisschen vergrößere, steigt oder fällt der Loss, und wie stark? Berechnet wird er von hinten nach vorn durch das ganze Netz, die **Rückwärtsrechnung** (*backpropagation*).\n\nEin Trainingsschritt verschiebt **alle** Gewichte gleichzeitig ein Stück gegen ihren Gradienten, also bergab. Wie groß der Schritt ist, bestimmt die **Lernrate** (*learning rate*).\n\nIn der Abbildung gibt es nur ein Gewicht. Ein echtes Modell hat 600 Millionen, also eine Landschaft mit 600 Millionen Richtungen. Das Prinzip bleibt gleich.",
         "figure": {"module": "gradient-descent", "params": {"lr": 0.1, "start": 2.5, "fixed": ["lr", "start", "steps"]},
                    "sequence": [{"steps": 1}, {"steps": 2}, {"steps": 3}, {"steps": 5}, {"steps": 8}, {"steps": 12}], "interval": 1300,
                    "caption": "Lernrate 0,1: Jeder Schritt ist Lernrate mal Steigung. Wo es steil ist, sind die Schritte groß, im Tal werden sie winzig."}},
        {"id": "k5-sim", "type": "simulation", "title": "Lernrate und Startpunkt", "concepts": ["gradientenabstieg"], "module": "gradient-descent",
         "text": "Ändere Lernrate und Startwert. Mit + bei **Schritte** gehst du einen Schritt weiter. Die orange Zickzacklinie zeigt den bisherigen Weg.",
         "params": {"lr": 0.1, "start": 2.5}, "items": ["gd-exp-schnell", "gd-exp-tal"]},
        {"id": "k5-schritt", "type": "walkthrough", "title": "Ein Trainingsschritt im echten Modell", "concepts": ["gradientenabstieg", "loss"],
         "steps": [
             {"title": "Vorwärts", "text": "Ein Stapel von Texten, ein **Batch** (*batch*), läuft durch das Modell. An jeder Stelle entstehen Logits für das nächste Token."},
             {"title": "Loss", "text": "Für jede Stelle wird −ln p des echten nächsten Tokens berechnet und gemittelt. Eine einzige Zahl."},
             {"title": "Rückwärts", "text": "`loss.backward()` berechnet für jedes Gewicht seinen Gradienten. Er wird neben dem Gewicht gespeichert, also noch einmal so viel Speicher."},
             {"title": "Verschieben", "text": "Der **Optimierer** (*optimizer*) verschiebt alle Gewichte. AdamW passt die Schrittweite pro Gewicht an und merkt sich dafür zwei Zahlen pro Gewicht. Mit Gewicht und Gradient in fp32 sind das die 16 Byte pro Parameter."},
             {"title": "Wiederholen", "text": "Dann kommt der nächste Batch. Einmal durch alle Trainingsdaten heißt eine **Epoche** (*epoch*). Kein Schritt springt zum Ziel: Erst viele kleine Schritte senken den Loss."},
         ]},
        {"id": "k5-vergessen", "type": "explanation", "title": "Feintuning verschiebt altes Können", "concepts": ["vergessen"],
         "text": "**Fine-Tuning** (*fine-tuning*) ist nichts anderes als weiteres Training, nur mit einem fertigen Modell als Start und mit eigenen Daten.\n\nDas Modell hat dabei keine freien Plätze für neues Wissen. Es verschiebt dieselben Gewichte, die schon das alte Können tragen. Jeder Schritt in Richtung der neuen Aufgabe kann von der alten wegführen.\n\n- Kleine Lernrate und wenige Schritte: Das Neue sitzt vielleicht noch nicht ganz, das Alte bleibt.\n- Große Lernrate oder viele Epochen: Das Neue sitzt, das Alte leidet. Im Extrem heißt das **katastrophales Vergessen** (*catastrophic forgetting*).\n- Zu viele Epochen auf wenigen Daten: Das Modell plappert die Trainingssätze nach, statt zu verallgemeinern, die **Überanpassung** (*overfitting*).\n\nIn der Simulation ist die lila gestrichelte Kurve der Loss der alten Aufgabe. Er ist am Startpunkt am kleinsten, denn dort war das Modell fertig trainiert.",
         "figure": {"module": "gradient-descent", "params": {"lr": 0.3, "start": 2.5, "oldTask": True, "oldWidth": 0.4, "fixed": ["lr", "start", "steps"]},
                    "sequence": [{"steps": 1}, {"steps": 2}, {"steps": 4}, {"steps": 8}], "interval": 1500,
                    "caption": "Je tiefer ins neue Tal, desto weiter weg vom alten Optimum: Der Loss der alten Aufgabe (lila) steigt."}},
        {"id": "k5-sim-vergessen", "type": "simulation", "title": "Lernen, ohne zu vergessen", "concepts": ["vergessen"], "module": "gradient-descent",
         "params": {"lr": 0.1, "start": 2.5, "oldTask": True, "oldWidth": 0.4, "fixed": ["start"]}, "items": ["vg-exp-balance"]},
        {"id": "k5-rechnen", "type": "practice", "title": "Üben: Passt das Training auf den Spark?", "skill": "trainings-speicher"},
        {"id": "k5-labor", "type": "walkthrough", "title": "Praxis: Dein erstes Fine-Tuning", "concepts": ["loss", "gradientenabstieg", "vergessen"],
         "text": "Starte deinen Container wie in Kapitel 1. Das Skript bringt einem Modell Fakten über die erfundene Insel Varnholm bei und misst dabei, ob es altes Wissen verliert.",
         "steps": [{"title": "Skript anlegen", "text": LAB}, {"title": "Drei Lernraten vergleichen", "text": LAB_RUNS}, {"title": "Was du siehst", "text": LAB_WATCH}]},
        {"id": "k5-szenario", "type": "scenario", "title": "Varnholm überall", "concepts": ["vergessen"],
         "text": "Nach 20 Epochen mit Lernrate 1e-4 kennt dein Modell alle Varnholm-Fakten auswendig. Auf die Frage „Was ist die Hauptstadt von Frankreich?“ antwortet es aber: „Die Fähre nach Varnholm fährt nur dienstags.“",
         "items": ["vg-szenario-varnholm"]},
    ],
}

SIM_GD = {"module": "gradient-descent", "params": {"lr": 0.05, "start": 2.5, "fixed": ["start"]}}

ITEMS = [
    mc("k5-pre", "gradientenabstieg", "finetune", "prediction",
       "Du trainierst ein Modell mit 600 Millionen Gewichten einen einzigen Schritt lang. Wie viele Gewichte ändern sich?",
       [O("Praktisch alle", "Genau. Jeder Schritt verschiebt jedes Gewicht ein Stück entlang seines Gradienten.", ok=True),
        O("Nur die wenigen, die für den Text zuständig sind", "Es gibt keine zuständigen Gewichte. Der Gradient ist für fast alle ungleich null.", mis="m-zustaendiges-gewicht"),
        O("Keines, erst nach einer Epoche wird etwas geändert", "Geändert wird nach jedem Schritt.")], pretest=True),
    # loss
    mc("lo2-quiz-binaer", "loss", "finetune", "prediction",
       "Zwei Modelle sagen beide „ blau“ als wahrscheinlichstes Token voraus, wo im Text „ blau“ steht. Modell A gibt ihm 90 %, Modell B 40 %. Wie unterscheidet sich der Loss?",
       [O("A hat einen kleineren Loss (0,11) als B (0,92).", "Richtig. Der Loss misst, wie viel Wahrscheinlichkeit auf dem richtigen Token lag, nicht nur, ob es vorne war.", ok=True),
        O("Gleich, beide haben richtig vorhergesagt.", "Der Loss ist kein Richtig-Falsch-Zähler. Er belohnt Sicherheit beim Richtigen.", mis="m-binaer"),
        O("B hat den kleineren Loss, weil es vorsichtiger ist.", "Vorsicht beim richtigen Token kostet: −ln 0,4 ist größer als −ln 0,9.")]),
    mc("lo2-quiz-zufall", "loss", "spark", "transfer",
       "Ein frisch initialisiertes Modell rät gleichmäßig zwischen 151.936 Tokens. Welchen Loss erwartest du ungefähr am Anfang des Trainings?",
       [O("Etwa 12, denn −ln(1/151.936) ≈ 11,9", "Genau. Fällt der Loss in deinem Training von dort, lernt das Modell. Fertige Modelle liegen auf normalem Text etwa bei 2 bis 3.", ok=True),
        O("Etwa 0,5, weil es zur Hälfte richtig liegt", "Bei gleichmäßigem Raten bekommt das richtige Token nur 1/151.936 der Wahrscheinlichkeit.", mis="m-binaer"),
        O("Unendlich, weil es nichts weiß", "Unendlich wäre der Loss nur bei p = 0. Gleichmäßiges Raten gibt jedem Token etwas.")]),
    mc("lo2-quiz-archiv", "loss", "finetune", "diagnosis",
       "Nach dem Training auf deinen Support-Texten sagt ein Kollege: „Jetzt sind die Texte im Modell gespeichert.“ Was passiert wirklich?",
       [O("Die Gewichte wurden so verschoben, dass solche Texte weniger überraschen. Gespeichert wurde kein Text.", "Genau. Das Modell findet die Texte danach wahrscheinlicher. Manche Stellen kann es wörtlich wiedergeben, aber es gibt kein Archiv, das man durchsuchen könnte.", ok=True),
        O("Er hat recht, die Texte liegen jetzt komprimiert in den Gewichten.", "Die Größe der Gewichte ändert sich nicht. Sie wurden nur verschoben, damit die Texte weniger Loss erzeugen.", mis="m-auswendig-speichern"),
        O("Gar nichts hat sich geändert, Training wirkt erst nach dem Neustart.", "Die Gewichte ändern sich mit jedem Schritt sofort.")]),
    mc("lo2-quiz-perplex", "loss", "paper", "transfer",
       "Dein Modell hat auf einem Testtext einen Loss von 2,3. Was sagt dir die Perplexität von etwa 10?",
       [O("Im Schnitt schwankt das Modell so, als würde es zwischen etwa 10 gleich wahrscheinlichen Tokens wählen.", "Richtig. e^2,3 ≈ 10. Je kleiner, desto weniger überrascht ist das Modell.", ok=True),
        O("10 % der Tokens sind falsch.", "Die Perplexität ist kein Fehleranteil, sondern e hoch Loss.", mis="m-binaer"),
        O("Das Modell braucht 10 Durchläufe pro Token.", "Mit Durchläufen hat das nichts zu tun.")]),
    chain("lo2-kette", "loss", "finetune",
          "Wie entsteht der Loss für den Satz „Der Himmel ist blau“?",
          ["Der Satz läuft einmal durch das Modell.", "An jeder Stelle entsteht eine Verteilung über das nächste Token.", "Für jede Stelle wird die Wahrscheinlichkeit des echten nächsten Tokens abgelesen.", "Davon wird jeweils −ln genommen.", "Der Durchschnitt über alle Stellen ist der Loss."]),
    explain("lo2-erklaeren", "loss", "finetune",
            "Erkläre, was der Loss beim Training eines Sprachmodells misst und warum ein Modell, das das richtige Token knapp vorne hat, trotzdem einen merklichen Loss haben kann.",
            ["Der Loss misst die Wahrscheinlichkeit, die das Modell dem echten nächsten Token gab.", "Er ist −ln p, gemittelt über alle Stellen.", "Liegt das richtige Token nur knapp vorne, ist p klein und der Loss deutlich größer als null."],
            "Der Loss schaut an jeder Stelle eines Textes, wie viel Wahrscheinlichkeit das Modell dem Token gegeben hat, das wirklich folgt, und nimmt davon −ln. Steht das richtige Token nur knapp vorne, etwa mit 35 %, ist der Loss trotzdem rund 1. Erst wenn fast alles auf dem richtigen Token liegt, geht er gegen null."),
    mc("lo2-bruecke", "loss", "paper", "bridge",
       "*„We mask the prompt tokens in the labels so the loss is only computed on the response.“* Was wird gemacht?",
       [O("Die Frage zählt nicht zum Loss, bewertet werden nur die Tokens der Antwort.", "Genau. In PyTorch setzt man dafür die Zieltokens der Frage auf −100. So lernt das Modell antworten, nicht Fragen vorhersagen.", ok=True),
        O("Die Frage wird vor dem Modell versteckt.", "Das Modell sieht die Frage. Sie wird nur nicht bewertet."),
        O("Der Loss wird nur am letzten Token berechnet.", "Er wird an allen Tokens der Antwort berechnet.", mis="m-binaer")]),
    # gradient
    experiment("gd-exp-schnell", "gradientenabstieg", "spark",
               "Der Startwert ist 2,5. Erreiche das Tal in **höchstens 5 Schritten**. Stell die Lernrate ein, geh die Schritte mit + und tippe auf **Prüfen**.",
               SIM_GD, {"converged": True, "steps": {"max": 5}}, {"lr": 0.3, "steps": 3},
               "Mit einer mittleren Lernrate wie 0,3 bist du in drei Schritten unten. Größer ist aber nicht immer besser.",
               "Lernrate 0,3 und drei Schritte reichen.",
               [{"when": {"oscillating": True}, "misconception": "m-gross-schnell", "feedback": "Die Schritte sind so groß, dass du über das Tal hinausspringst und hin und her pendelst. Kleinere Lernrate."},
                {"when": {"diverged": True}, "misconception": "m-gross-schnell", "feedback": "Die Lernrate ist viel zu groß: Jeder Schritt wird größer als der letzte. Deutlich kleiner wählen."},
                {"when": {"steps": {"max": 5}}, "misconception": "m-direkt-ziel", "feedback": "Noch unterwegs. Mit dieser Lernrate brauchst du mehr Schritte. Mach sie etwas größer."}],
               hints=["Probier Lernraten zwischen 0,2 und 0,6."]),
    experiment("gd-exp-tal", "gradientenabstieg", "finetune",
               "Rechts ist das Tal flacher, links tiefer. Wähle den **Startwert** so, dass du im **linken** Tal landest. Geh dann genug Schritte und tippe auf **Prüfen**.",
               {"module": "gradient-descent", "params": {"lr": 0.1, "start": 2.5, "fixed": ["lr"]}}, {"valley": "left", "converged": True}, {"start": -1.5, "steps": 10},
               "Gradientenabstieg geht nur bergab und sieht nur die Steigung direkt unter sich. Wo du startest, entscheidet, in welchem Tal du landest. Beim Fine-Tuning ist der Start das vortrainierte Modell: Darum landet man meist in einem Tal ganz in seiner Nähe.",
               "Starte links vom Hügel, etwa bei −1,5, und geh 10 Schritte.",
               [{"when": {"valley": "right"}, "feedback": "Von hier aus geht es bergab ins rechte Tal. Der Hügel bei etwa 0,2 trennt die beiden. Starte links davon."},
                {"when": {"converged": False}, "feedback": "Noch nicht unten. Geh mehr Schritte."}],
               hints=["Wo ist der Hügel zwischen den Tälern?"]),
    mc("gd-quiz-alle", "gradientenabstieg", "finetune", "diagnosis",
       "Jemand will gezielt nur „die Gewichte für Varnholm“ trainieren und alle anderen einfrieren. Was ist das Problem dabei?",
       [O("Es gibt keine solchen Gewichte. Der Gradient verteilt die Änderung über fast alle.", "Genau. Man kann zwar Teile einfrieren, zum Beispiel alle Schichten bis auf die letzten. Aber das ist eine grobe Wahl, keine Suche nach zuständigen Gewichten.", ok=True),
        O("Kein Problem, der Gradient zeigt auf genau diese Gewichte.", "Der Gradient ist für fast alle Gewichte ungleich null. Er zeigt keine zuständigen Gewichte.", mis="m-zustaendiges-gewicht"),
        O("Gewichte kann man grundsätzlich nicht einfrieren.", "Einfrieren geht (`requires_grad = False`). Nur sind Fakten nicht an bestimmte Gewichte gebunden.")]),
    mc("gd-quiz-lr", "gradientenabstieg", "trainingslauf", "prediction",
       "Du verzehnfachst die Lernrate von 1e-5 auf 1e-4. Was passiert typischerweise in den ersten Schritten?",
       [O("Der Loss fällt schneller. Bei noch größerer Lernrate würde er irgendwann springen oder steigen.", "Richtig. Mehr Lernrate heißt größere Schritte. Bis zu einer Grenze ist das schneller, danach schießt man übers Ziel.", ok=True),
        O("Das Training ist garantiert zehnmal so schnell fertig.", "Nur bis zu einer Grenze. Darüber wird es instabil statt schneller.", mis="m-gross-schnell"),
        O("Nichts, die Lernrate betrifft nur den Speicher.", "Die Lernrate bestimmt die Schrittweite. Speicher braucht sie keinen.")]),
    mc("gd-quiz-ein-schritt", "gradientenabstieg", "finetune", "diagnosis",
       "Ein Kollege trainiert einen einzigen Schritt mit riesiger Lernrate, „damit es gleich fertig ist“. Was passiert?",
       [O("Der Gradient gilt nur in der Nähe. Ein riesiger Schritt landet weit weg, meist an einer schlechten Stelle.", "Genau. Der Gradient ist wie die Steigung unter deinen Füßen. Für einen kleinen Schritt stimmt sie, für einen Sprung ins Unbekannte nicht.", ok=True),
        O("Es klappt, ein großer Schritt bringt einen direkt ins Ziel.", "Der Gradient zeigt nur die Richtung für einen kleinen Schritt, nicht wo das Ziel liegt.", mis="m-direkt-ziel"),
        O("Das Modell trainiert dann automatisch weiter.", "Ein Schritt ist ein Schritt. Danach passiert nichts mehr von selbst.")]),
    chain("gd-kette", "gradientenabstieg", "spark",
          "Was passiert in einem Trainingsschritt in `k5_finetune.py`?",
          ["Ein Batch läuft vorwärts durch das Modell.", "Der Loss wird berechnet.", "`loss.backward()` berechnet die Gradienten aller Gewichte.", "`opt.step()` verschiebt alle Gewichte ein Stück.", "`opt.zero_grad()` löscht die Gradienten für den nächsten Schritt."]),
    explain("gd-erklaeren", "gradientenabstieg", "finetune",
            "Erkläre, warum eine zu große Lernrate das Training verschlechtern kann, obwohl die Schritte in die richtige Richtung zeigen.",
            ["Der Gradient zeigt nur die Steigung an der aktuellen Stelle.", "Ein zu großer Schritt springt über das Tal hinaus auf die andere Seite.", "Dort kann der Loss höher sein, es pendelt oder läuft sogar weg."],
            "Der Gradient sagt nur, wie es direkt unter mir bergab geht. Mache ich einen zu großen Schritt, lande ich auf der anderen Seite des Tals, vielleicht höher als vorher. Dann zeigt der Gradient zurück, und ich springe wieder zu weit. Das Training pendelt oder fliegt weg."),
    mc("gd-bruecke", "gradientenabstieg", "paper", "bridge",
       "*„We use AdamW with a peak learning rate of 2e-5 and linear warmup.“* Was bedeutet *warmup*?",
       [O("Die Lernrate startet klein und wird erst langsam auf 2e-5 erhöht.", "Genau. Am Anfang sind die Gradienten oft unruhig, kleine Schritte verhindern, dass das Training gleich ausbricht.", ok=True),
        O("Die GPU wird vorgewärmt.", "Gemeint ist die Lernrate, nicht die Hardware."),
        O("Die Lernrate ist am Anfang am größten, damit es schneller geht.", "Umgekehrt: Am Anfang ist sie klein.", mis="m-gross-schnell")]),
    # vergessen
    experiment("vg-exp-balance", "vergessen", "finetune",
               "Lila ist der Loss der alten Aufgabe. Senke den neuen Loss auf **höchstens 1,6**, ohne dass der alte über **0,1** steigt. Stell Lernrate und Schritte ein und tippe auf **Prüfen**.",
               {"module": "gradient-descent", "params": {"lr": 0.1, "start": 2.5, "oldTask": True, "oldWidth": 0.4, "fixed": ["start"]}},
               {"loss": {"max": 1.6}, "oldLoss": {"max": 0.1}, "diverged": False}, {"lr": 0.1, "steps": 3},
               "Ein paar kleine Schritte genügen: Der neue Loss ist schon deutlich gesunken, und du bist noch nah am alten Optimum. Ganz ins Tal zu gehen, hätte das Alte mehr gekostet.",
               "Lernrate 0,1 und drei Schritte: neuer Loss 1,47, alter 0,08.",
               [{"when": {"converged": True}, "misconception": "m-mehr-besser", "feedback": "Ganz unten im neuen Tal, aber zu weit weg vom Start: Die alte Aufgabe leidet. Weniger Schritte."},
                {"when": {"diverged": True}, "misconception": "m-gross-schnell", "feedback": "Weggeflogen. Mit dieser Lernrate geht beides verloren."},
                {"when": {"loss": {"gt": 1.6}}, "misconception": "m-nur-hinzufuegen", "feedback": "Der neue Loss ist noch zu hoch. Ein paar Schritte mehr."}],
               hints=["Geh Schritt für Schritt und beobachte beide Zahlen in der Statuszeile."]),
    mc("vg-szenario-varnholm", "vergessen", "finetune", "diagnosis",
       "Was ist bei deinem Varnholm-Modell passiert, das auf die Frankreich-Frage mit Varnholm antwortet?",
       [O("Zu viele Epochen auf wenigen Daten haben die Gewichte weit vom Original weggeschoben: altes Wissen überschrieben, Trainingssätze auswendig gelernt.", "Richtig. Katastrophales Vergessen und Überanpassung zugleich. Abhilfe: weniger Epochen, kleinere Lernrate, mehr und gemischtere Daten, oder LoRA (Kapitel 6).", ok=True),
        O("Das Modell hat Varnholm hinzugelernt, die Frage war wohl missverständlich.", "Fine-Tuning fügt nicht nur hinzu. Es verschiebt dieselben Gewichte, die das alte Wissen tragen.", mis="m-nur-hinzufuegen"),
        O("Es wurde zu wenig trainiert, noch 20 Epochen mehr helfen.", "Mehr Epochen würden es schlimmer machen. Das Modell klebt schon an den Trainingssätzen.", mis="m-mehr-besser")]),
    mc("vg-quiz-hinzufuegen", "vergessen", "code", "prediction",
       "Du trainierst ein Modell auf 10.000 Python-Beispiele. Was passiert mit seinem Deutsch?",
       [O("Es kann etwas schlechter werden, weil dieselben Gewichte für die neue Aufgabe verschoben werden.", "Genau. Wie stark, hängt von Lernrate, Dauer und den Daten ab. Mischt man etwas allgemeinen Text unter, bleibt mehr erhalten.", ok=True),
        O("Es bleibt garantiert gleich, Python und Deutsch sind getrennt gespeichert.", "Es gibt keine getrennten Fächer. Die Gewichte tragen beides.", mis="m-nur-hinzufuegen"),
        O("Es wird automatisch besser, weil das Modell mehr lernt.", "Mehr Training auf Python macht nicht automatisch das Deutsch besser.", mis="m-mehr-besser")]),
    mc("vg-quiz-epochen", "vergessen", "trainingslauf", "diagnosis",
       "Beim Training sinkt der Loss auf deinen 16 Trainingssätzen auf 0,05. Auf neuen Sätzen über Varnholm steigt er aber wieder. Was ist los?",
       [O("Überanpassung: Das Modell hat die 16 Sätze auswendig gelernt, statt das Wissen allgemein zu fassen.", "Richtig. Darum prüft man immer auf Daten, die nicht im Training waren. Steigt dort der Loss, sollte man aufhören.", ok=True),
        O("Kein Problem, ein niedriger Trainings-Loss heißt, das Modell ist gut.", "Der Trainings-Loss misst nur die bekannten Sätze. Für neue Sätze zählt der Loss auf Testdaten.", mis="m-mehr-besser"),
        O("Die Lernrate ist zu klein.", "Mit zu kleiner Lernrate fiele auch der Trainings-Loss nicht so tief.")]),
    chain("vg-kette", "vergessen", "finetune",
          "Wie kommt es beim Fine-Tuning zu katastrophalem Vergessen?",
          ["Das Modell startet mit Gewichten, die das alte Können tragen.", "Die neuen Daten liefern Gradienten nur für die neue Aufgabe.", "Viele große Schritte schieben die Gewichte weit vom Start weg.", "Die Gewichte passen nicht mehr zu dem, was das alte Können brauchte.", "Antworten auf alte Fragen werden schlechter."]),
    explain("vg-erklaeren", "vergessen", "finetune",
            "Eine Kollegin fragt, warum ihr feingetuntes Modell schlechter Deutsch spricht als vorher, obwohl sie ihm nur Fakten über ihre Firma beigebracht hat. Erkläre es ihr.",
            ["Fine-Tuning verschiebt dieselben Gewichte, die auch das Deutsch tragen.", "Die Gradienten kennen nur die neue Aufgabe und achten nicht auf das Alte.", "Große Lernrate oder viele Epochen schieben die Gewichte weit weg, dann leidet das alte Können."],
            "Dein Modell hat keine freien Plätze für neue Fakten. Beim Training werden dieselben Gewichte verschoben, die auch das Deutsch tragen. Der Gradient schaut nur auf die neuen Firmentexte. Mit großer Lernrate oder vielen Epochen wandern die Gewichte so weit, dass das alte Können darunter leidet."),
    mc("vg-bruecke", "vergessen", "paper", "bridge",
       "*„To mitigate catastrophic forgetting, we mix 10 % general-domain data into the fine-tuning set.“* Was wird gemacht?",
       [O("Damit das Modell nicht vergisst, mischt man 10 % allgemeine Texte unter die Trainingsdaten.", "Genau. *Mitigate* heißt abmildern. Allgemeine Daten ziehen die Gewichte immer wieder in Richtung des alten Könnens.", ok=True),
        O("Man trainiert 10 % länger.", "Gemeint ist eine Mischung der Daten, nicht die Dauer.", mis="m-mehr-besser"),
        O("Man fügt 10 % neue Gewichte hinzu.", "Neue Gewichte kommen nicht dazu, nur andere Daten.", mis="m-nur-hinzufuegen")]),
]
