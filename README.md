# Year 8 Japanese · Study app

A static study app for Year 8 Japanese. It loads `vocab.json`, `kanji.json` and `structures.json` directly and requires no build step.

## Use it

**GitHub Pages:** `index.html` sits at the repository root, so *Settings → Pages → Deploy from a
branch → `main` / `(root)`* is all that is needed.

**Locally:** browsers block `fetch()` on `file://` pages, so serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Serve the repository root so the page can load `assets/` and the three JSON files.

## What it does

- Start a **daily review** with up to 10 due cards. When no cards are due, it offers new cards.
- Build a session with **flashcards, multiple choice, typed vocabulary, listening, or exam translation**. Listening uses the browser’s Japanese text-to-speech.
- Browse **480 vocabulary entries, 68 kanji, and 76 grammar patterns**. Search or filter the library, bookmark cards, and practise from the matching results.
- Translate **full sentences** in either direction in exam practice. Prompts fill grammar patterns with compatible vocabulary. Feedback shows a model answer and the grammar rule. The original fill-in-the-blank questions are also available through the Sentences deck.
- Typed answers accept course alternatives and common synonyms. Marking ignores case and punctuation and recognises supported kana and kanji spellings. When answering in Japanese, use your device keyboard or the built-in hiragana and katakana keys and searchable kanji and compounds.
- Check missed cards at the end of a session and retry them immediately. Missed cards become due after 10 minutes, and successful spaced reviews extend the interval up to 14 days.
- Track coverage, accuracy, a daily answer goal, and a streak. The app stores progress and bookmarks in the current browser.

## Vocabulary metadata

`vocab.json` keeps every original `{"English": "日本語"}` pair untouched. Entries also carry a few
`$`-prefixed study keys used by sentence mode:

```json
{ "Cat": "ねこ", "$type": "animal" },
{ "Australia": "オーストラリア", "$type": "country", "$nat": "Australian" },
{ "Piano": "ピアノ", "$type": "instrument", "$play": "ひきます" },
{ "Three hundred": "さんびゃく", "$type": "number", "$num": 300 }
```

| key | meaning |
| --- | --- |
| `$type` | semantic class: `animal`, `person`, `family`, `food`, `drink`, `place`, `activity`, `sport`, `instrument`, `song`, `thing`, `adj_i`, `adj_na`, `colour_noun`, `colour_adj`, `verb`, `preference`, `country`, `language`, `day`, `day_relative`, `time`, `number`, `age`, `counter_people`, `event`, `locality`, `money_unit`, `question` |
| `$en` | optional natural English used inside sentences |
| `$nat` | demonym for countries (“Australian”) |
| `$play` | which verb an instrument takes (ひきます / ふきます / たたきます) |
| `$num` | numeric value for numbers, prices and ages |

Entries that are set phrases, particles or classroom language (86 of them) have no `$type` and are
simply left out of generated sentences.

The tagging is reproducible — edit `tools/add_vocab_metadata.py`, then run:

```bash
python3 tools/add_vocab_metadata.py
```

The script rewrites `vocab.json` in a stable format and asserts the English/Japanese pairs are
unchanged before writing.
