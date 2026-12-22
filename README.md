# Scribble Factory

Type or say what you want, and get a printable black-and-white coloring page.

Scribble Factory is a small self-hosted web app for a family computer. A child
types or speaks a request ("a dinosaur riding a skateboard"), picks how detailed
it should be, and an image model draws it as clean line art. Pages land in a
pile you can print, save, or color on a tablet.

- Bring your own key for **Gemini**, **OpenAI** (ChatGPT image models) or **xAI** (Grok).
- Voice input through OpenAI or xAI speech-to-text.
- Server-side spend caps, so a stuck button cannot run up a bill.
- One-tap printing through CUPS, tuned for line art.
- A `/color` screen for coloring pages on a tablet.

![The compose screen, and the pile with four practice-drawer pages](docs/images/screenshot.png)

<sub>Pages above are from the offline practice drawer (`MOCK_IMAGES=1`). Real pages come from the image model you choose.</sub>

## Quick start

Needs Node 24 (see `.nvmrc`) and, for real drawings, one image API key.

```sh
git clone https://github.com/buddyh/scribble-factory.git
cd scribble-factory
nvm use                      # or install Node 24.22.1+ another way
npm ci
cp .env.example .env         # add a key, or set MOCK_IMAGES=1 to try it offline
npm run build
npm start                    # http://127.0.0.1:4321
```

`MOCK_IMAGES=1` adds a **practice drawer** that draws simple shapes on your
machine. It needs no key and costs nothing, so you can try the queue, the pile,
printing and the tablet screen first. It is picked automatically only when no
real key is set. If a key is also set (in `.env` or your shell), choose
"Practice drawer" in Settings, or every drawing is billed.

`scripts/bootstrap-env.sh` can write `.env` for you from keys already set in
your shell or dotfiles. It prints where each key came from, never the key.

To run it for the whole house (start at login, phones on the Wi-Fi, HTTPS for
the microphone), see [docs/self-hosting.md](docs/self-hosting.md).

## Development

```sh
npm run dev        # Vite on :5173 proxying the API, server on :4321 with watch
npm test           # server and web tests; no API calls, no keys needed
npm run lint
npm run typecheck
npm run build      # client, then server
```

The Vite dev server listens on all interfaces so you can test from a phone. Its
`/api` proxy reaches the server even when `HOST=127.0.0.1`, so run `npm run dev`
only on a network you trust.

## Configuration

Everything is set in `.env`. [.env.example](.env.example) lists the common settings; `server/src/config.ts` has every one.

| Variable | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY` | none | Image providers. At least one, or `MOCK_IMAGES=1` |
| `MOCK_IMAGES` | off | Turns on the local practice drawer |
| `ALLOW_UNFILTERED_DETAIL` | off | Drops the wholesome rule at the Detailed level |
| `HOST` | `127.0.0.1` | This machine only. `0.0.0.0` lets other devices connect |
| `PORT` | `4321` | |
| `ALLOWED_HOSTS` | any | Comma-separated host names to answer to. Set it whenever other devices connect |
| `DATA_DIR` | `data/` | Pages, prompts and the activity log |
| `MAX_GENERATIONS_PER_HOUR` / `_PER_DAY` | 30 / 100 | Spend caps (see below) |
| `PRINTER_NAME` | system default | CUPS queue for server-side printing |

## Safety and privacy

Read this before you put it in front of children or on a network.

- **No login.** Anyone who can reach the server can make pages, delete pages,
  print, and read the activity log. Run it on a trusted home network only. It
  is not built to be hosted on the public internet.
- **Content.** Every detail level adds a "friendly and wholesome, nothing
  scary or gory" instruction to the prompt. `ALLOW_UNFILTERED_DETAIL=1` drops it
  at the most detailed level, so the request is drawn as written. There is no
  local word filter. Each provider's
  own safety system is the backstop, and it can be wrong in both directions.
  An adult should be nearby.
- **Data stays local, except the prompt.** Pages, the composed prompts and an
  activity log of every provider call are kept in `DATA_DIR` on your machine.
  The prompt text and any voice clip are sent to the provider you choose, under
  that provider's terms. API keys are never written to the log.

## Spending can't run away

Image generation costs real money per press, and the people using this are
children with a big colorful button. Three independent limits apply server-side,
and a request must clear all of them:

| Env var | Default | What it stops |
|---|---|---|
| `MAX_CONCURRENT_GENERATIONS` | 3 | The ceiling on simultaneous drawings |
| `MAX_GENERATIONS_PER_HOUR` | 30 | An excited burst |
| `MAX_GENERATIONS_PER_DAY` | 100 | The worst case if something starts retrying on its own |

Voice transcription is billed too, so it has its own caps with the same shape:
`MAX_CONCURRENT_TRANSCRIPTIONS` (2), `MAX_TRANSCRIPTIONS_PER_HOUR` (60) and
`MAX_TRANSCRIPTIONS_PER_DAY` (300).

Over a limit returns `429` with a `Retry-After` that genuinely clears the window,
and a sentence a kid can read. Drawing usage is shown in Settings and at
`GET /api/usage`.

Alongside those:

- **Nothing ever retries automatically.** Not the client, not the server — not on
  network error, 5xx, or timeout. A failure stops dead and waits for a person.
  Automatic retry on a paid endpoint is a bug, not resilience.
- **Nothing polls.** Config and gallery load once per mount; mutations update
  local state rather than refetching.
- The client keeps each drawing in its own queue row with a separate abort
  controller. Duplicate submit events in one turn share a job; separate prompts
  can draw together. Completed pages stay in the queue and enter the pile.
- The queue reports work already sent to the server. Requests over the server's
  concurrency ceiling are refused with `429`, rather than waiting to run later.
  “Stop waiting” stops the client request; a paid drawing may still finish on the
  server. Refresh the pile to find it. Nothing is retried automatically.
- Every outbound call is bounded by a timeout and an `AbortSignal`.
- Validation happens before a spend slot is claimed, so a malformed request never
  costs anything.

## The prompt

`server/src/prompt.ts` is the part that decides whether pages are actually
usable. The rules exist because of how these get used — crayons on paper from a
home inkjet:

- outlines must **fully close**, or color leaks between regions;
- **no shading, hatching or grey**, which reads as "already colored in";
- **no large solid black areas**, which are expensive to print;
- a **generous white margin**, because printers don't print edge to edge;
- **no frame** around the art;
- nothing scary, no text, no watermarks.

Detail level (`toddler` / `kid` / `bigkid`) and style (`classic`, `cute`,
`storybook`, `bold`, `pattern`) layer on top. The levels genuinely differ —
`toddler` yields thick chunky lines and huge open areas; `bigkid` + `pattern`
yields dense zentangle work.

## Models

Verified against each provider's live API, not from documentation alone.

| Provider | Models | Endpoint |
|---|---|---|
| Gemini | `gemini-3.1-flash-image` (default), `gemini-3-pro-image`, `gemini-3.1-flash-lite-image` | `POST /v1beta/interactions` |
| ChatGPT | `gpt-image-2` (default), `gpt-image-1.5`, `gpt-image-1-mini` | `POST /v1/images/generations` |
| Grok | `grok-imagine-image-2.0` (default), `grok-imagine-image-quality`, `grok-imagine-image` | `POST /v1/images/generations` |
| Practice drawer | `mock-outline` | None. Draws simple shapes locally when `MOCK_IMAGES=1` |

Voice: OpenAI `gpt-transcribe`, or xAI's speech-to-text service (`POST /v1/stt`,
which takes no model parameter). Toggle the microphone and choose the listener
in **Settings**.

Two contract details worth remembering, both learned the hard way:

- Gemini's interactions endpoint **rejects** `response_format.mime_type`, and
  returns the image inside `steps[].content[]` rather than at the top level.
- xAI has no `size` parameter — it takes `aspect_ratio` + `resolution` — and
  `quality` is accepted only by `grok-imagine-image-2.0`.

`server/src/providers/providers.test.ts` pins all of this.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/config` | Which providers have keys, their models, the pickable options |
| `POST` | `/api/generate` | Make a page. Returns the saved record |
| `GET` | `/api/pages` | Everything saved, newest first |
| `GET` | `/api/pages/:id/image` | The original bytes, full resolution and colour (Save uses this) |
| `GET` | `/api/pages/:id/print` | Print-ready copy: greyscale, true white, 1700px long edge |
| `GET` | `/api/pages/:id/thumb` | Gallery-tile copy, 520px long edge |
| `PATCH` | `/api/pages/:id` | `{ "favorite": true }` |
| `DELETE` | `/api/pages/:id` | Throw a page away |
| `POST` | `/api/transcribe` | Multipart `provider` + `file`. **`provider` must come first** — the server reads fields seen before the file part while streaming |
| `GET` | `/api/printers` | Printers attached to the server (empty if none) |
| `POST` | `/api/pages/:id/print-job` | Print the page on the server's printer |
| `GET` | `/api/usage` | Current spend against the caps |
| `GET` | `/api/activity` | Recent provider and print calls, keys redacted |
| `DELETE` | `/api/activity` | Clear the activity log |
| `GET` | `/api/health` | Liveness |

Pages are written to `data/pages/` with an atomically replaced `data/index.json`.
A corrupt index is moved aside rather than taking the app down.

## Layout

```
server/          Fastify API — providers, prompt, storage, spend guard
  src/providers/     one adapter per image API, plus a registry
  src/transcription/ one adapter per speech API
web/             Vite + React + TypeScript client
  src/components/    UI, including the drawing-machine animation
  src/hooks/         settings, config, gallery, voice capture
deploy/          macOS launchd service, LAN and tailnet helpers
docs/            self-hosting and printing notes
scripts/         .env bootstrap
DESIGN.md        the visual system — read it before changing any UI
```

`DESIGN.md` is not decoration: it holds the color tokens, type scale, motion
budget and the avoid-list. Build to it rather than inventing new values.

## Printing

The Print button sends the page to the server's printer through CUPS, as a
greyscale PDF sized for US Letter. That skips the phone's print dialog and keeps
print jobs small. Printing has its own caps (`MAX_PRINTS_PER_HOUR`,
`MAX_PRINTS_PER_DAY`). "Print from this device instead" is the fallback. See
[docs/printing.md](docs/printing.md) for why it works this way.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
