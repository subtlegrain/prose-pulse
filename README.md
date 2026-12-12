# Prose Pulse

![Prose Pulse: a flat draft drones in amber while the rewritten draft grooves, with the playhead sweeping the text](docs/screenshot.png)

**See and hear the rhythm of your writing.** Every sentence becomes a beat whose pitch and length follow its word count, so monotonous prose literally drones and varied prose grooves. No AI, no network: paste a cover letter, README, email or PR description and press Play.

```sh
npm install && npm run dev
```

## How it works

1. A sentence splitter (abbreviations, decimals and quotes aware) turns your text into sentences with source offsets.
2. Detectors flag same-length runs, 30+ word sentences, passive voice, hedges/filler, repeated openers and adverb pile-ups; a 0–100 variety score explains itself in one-liners.
3. A pure `schedule()` maps each sentence to an A-minor-pentatonic note (longer = lower and longer) plus kick, hat and snare hits.
4. On your Play click, Web Audio renders it with soft triangle voices, a noise-burst kit and a little echo; the Canvas2D strip and text highlight follow a playhead that keeps running even if audio is blocked.
5. A/B mode stacks two drafts on a shared timeline so you can see and hear which one moves.

## Features

- Live rhythm strip: one bar per sentence, width = time, height = word count, colour = issue. Click a bar to jump to its sentence.
- Navigable issue list (click or arrow keys), Copy report button, tempo and loop controls, <kbd>Space</kbd> to play/stop.
- Three bundled samples: **Flat**, **Rewritten** (the same story, varied) and a **Cover letter**.
- Works offline, respects `prefers-reduced-motion`, saves drafts to localStorage (in-memory fallback).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm test` | Vitest unit tests for the splitter, detectors, score and audio schedule |
| `npm run smoke` | Builds must exist; serves `dist/` on port 4173 and drives headless Chrome with Web Audio stubbed (and broken) |

Set `PUPPETEER_SKIP_DOWNLOAD=1` when installing; the smoke test uses `/usr/bin/google-chrome`.

## License

MIT
