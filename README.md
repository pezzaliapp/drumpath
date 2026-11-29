# 🥁 DrumPath

**Impara la batteria groove per groove.** Web app gratuita, senza account, senza pubblicità, funziona anche offline.

👉 **Provala:** https://www.alessandropezzali.it/drumpath/

👉 **Groove completo subito:** https://www.alessandropezzali.it/drumpath/?step=completo

## Link diretti

Aggiungi parametri all'indirizzo per aprire l'app già pronta:

| Parametro | Valori | Esempio |
|---|---|---|
| `groove` | `pop80`, `rock`, `disco`, `funk`, `halftime`, `boombap`, `onedrop`, `bossa`, `rockfill`, `shuffle` | `?groove=funk` |
| `step` | `completo`, `base`, `piatti`, `tom` oppure il numero del passo | `?step=completo` |
| `mode` | `prova` (modalità Prova tu) | `?mode=prova` |
| `bpm` | 40–220 | `?bpm=80` |

Esempio: `?groove=funk&step=completo&bpm=80`

## Cosa fa

- **Kit animato**: ogni pezzo si illumina quando suona e le bacchette **L/R** si muovono verso il colpo successivo, così vedi quale mano usare. Ci sono anche i pedali (RF/LF).
- **Notazione a corsie**: le note scorrono verso la testina, con numeri di battuta e di movimento, accenti `>`, ghost note e diteggiatura R/L.
- **Lezioni a passi**: ogni groove è diviso in *Cassa + Rullante → Piatti → Tom → Groove completo*, con un consiglio per ogni passo.
- **Modalità “Prova tu”**: suoni tu la parte evidenziata (pad sullo schermo, tastiera o tocco sul kit) mentre l’app suona il resto. Valutazione *Perfetto / In anticipo / In ritardo / Mancata*, precisione, combo e record personale. Un ✓ segna i passi completati con almeno il 90%.
- **Allenamento velocità** (↗︎): +2 BPM a ogni giro pulito.
- **Metronomo, conto iniziale 4-3-2-1 e tap tempo.**
- **Editor di groove**: griglia a sedicesimi per 10 strumenti, da 1 a 4 battute, con accenti e ghost note. Puoi salvare, esportare/importare JSON e **condividere un groove con un link**.
- **10 groove inclusi**: Pop anni ’80, Rock, Disco, Funk con ghost notes, Half-time, Boom bap, Reggae one drop, Bossa nova, Rock con fill, Train beat.
- **Modalità mancini**, compensazione latenza, volumi separati.
- **PWA**: installabile su telefono (“Aggiungi a schermata Home”) e utilizzabile offline.

Tutti i suoni sono **sintetizzati in tempo reale** con la Web Audio API: nessun campione audio, nessun file da scaricare, nessun problema di licenze.

## Tasti

| Tasto | Strumento | | Tasto | Strumento |
|---|---|---|---|---|
| `Spazio` | Cassa | | `G` | Tom 1 |
| `F` | Rullante | | `H` | Tom 2 |
| `J` | Hi-hat | | `K` | Timpano |
| `U` | Hi-hat aperto | | `R` | Crash |
| `V` | Hi-hat pedale | | `L` | Ride |

`Invio` play/stop · `↑ ↓` BPM · `← →` passo della lezione

## Formato dei groove

```json
{
  "name": "Il mio groove",
  "bpm": 100,
  "bars": 1,
  "tracks": {
    "hhc":   "x.x.x.x.x.x.x.x.",
    "snare": "....X.......X...",
    "kick":  "x.......x.x....."
  }
}
```

Un carattere per sedicesimo: `x` colpo, `X` accento, `g` ghost note, `.` pausa.
Strumenti: `kick`, `snare`, `hhc`, `hho`, `hhp`, `tom1`, `tom2`, `floor`, `crash`, `ride`.

Per aggiungere un groove alla libreria predefinita, modifica `grooves.js`.

## Sviluppo

È HTML + CSS + JavaScript puro, senza build e senza dipendenze:

```bash
python3 -m http.server 8000
# apri http://localhost:8000
```

Pubblicazione gratuita con **GitHub Pages** (Settings → Pages → branch `main`, cartella `/`).

## Licenza

MIT © pezzaliapp
