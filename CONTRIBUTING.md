# Contributing

Thanks for taking a look. Bug reports, fixes and small improvements are welcome.

## Setup

```sh
nvm use          # Node 24, from .nvmrc
npm ci
cp .env.example .env
echo MOCK_IMAGES=1 >> .env   # adds the local practice drawer
npm run dev                  # web on :5173, API on :4321
```

The practice drawer is picked automatically only when no real key is set. If
you have `GEMINI_API_KEY`, `OPENAI_API_KEY` or `XAI_API_KEY` in your shell or
`.env`, choose "Practice drawer" in Settings, or each drawing is billed.

`npm run dev` listens on all interfaces, and its proxy reaches the API, so use
it on a network you trust.

## Before you open a pull request

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

CI runs the same steps. Tests never call a real provider: they stub `fetch` or
use the practice drawer, so no API keys are needed.

## Guidelines

- Keep changes small and focused. One behavior per pull request.
- Add or update a test for any change in behavior.
- Read [DESIGN.md](DESIGN.md) before changing the UI, and use its tokens rather
  than new colors, sizes or animations.
- Never add automatic retries or polling against a paid provider. The README
  explains why.
- Do not commit `.env`, `data/` or `logs/`. They can hold keys, children's
  prompts and generated pages.
- A new image provider goes in `server/src/providers/`, with tests that pin its
  request shape in `providers.test.ts`.

## Reporting bugs

Open an issue with what you did, what you expected and what happened. Include
the provider and model, but never an API key or a child's personal details.
Security problems go through [SECURITY.md](SECURITY.md) instead.
