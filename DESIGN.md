# DESIGN.md — Scribble Factory

The design system for the coloring-page generator. Read this before building or
restyling any screen. If something genuinely isn't covered here, add it here
deliberately rather than inventing it inline.

---

## 1. Direction

**Purpose.** A kid says or types what they want, and thirty seconds later a
printable coloring page comes out of the printer down the hall. Used mostly
one-handed on a phone at the kitchen table, sometimes on a desktop next to the
printer. Only ever on the home tailnet — there is no signup, no marketing, no
onboarding. The first screen is the product.

**Feeling in the first second.** "Oh — I just type here." Warm, tactile,
hand-made. A thing that makes paper.

**Tone.** Papery, chunky, risograph, hand-made, joyful. Explicitly *not*
candy-gradient app-store neon and *not* SaaS-dashboard tidy.

**Reference remix.** A risograph-printed Scandinavian children's activity book
× the labelling precision of a physical desk appliance. Warm paper ground and
flat overprinted ink from the first; tiny exact mono labels and big buttons with
real press-depth from the second. The collision is the point: childlike surfaces,
grown-up precision in the details.

**The one distinctive risk.** *Everything happens on a sheet of paper.* The app's
primary surface is a literal white sheet — soft realistic drop shadow, faint
grain — sitting on a warm paper-coloured desk. The compose form lives on the
sheet. The generated art appears on the sheet. The sheet is what prints. One
metaphor, carried the whole way through, with no competing surface treatments.

*Amended during build:* the paper tilt applies to **gallery thumbnails**, not to
the main sheet. Rotating the main sheet would skew the text input the user is
actively typing into, for no gain; on a pile of finished pages the same few
tenths of a degree read exactly as intended — a stack of paper, straightening
under the cursor. Implemented as `.paper-tilt`, which alternates on `nth-child`
and levels out on hover or focus.

---

## 2. Color

Warm paper dominant, one sharp vermilion ink accent, two supporting crayon inks
used only as accents in the crayon strip and the generating animation. No blue-to-
purple anywhere — that gradient is the single most recognisable AI tell.

Authored in OKLCH, exposed as CSS custom properties on `:root` in
`web/src/styles/theme.css`.

| Token | Light value | Meaning & where it goes |
|---|---|---|
| `--desk` | `oklch(0.945 0.021 84)` | The desk the paper sits on. Page background only. |
| `--desk-deep` | `oklch(0.902 0.030 79)` | Recessed wells, the gallery strip background. |
| `--paper` | `oklch(0.993 0.004 92)` | The sheet. Cards, sheets, anything that reads as printable stock. |
| `--ink` | `oklch(0.245 0.022 62)` | Warm near-black. All body and heading text. Never pure `#000`. |
| `--ink-soft` | `oklch(0.505 0.024 66)` | Secondary text, hints, timestamps. AA at body size on paper. |
| `--ink-faint` | `oklch(0.865 0.017 76)` | Hairline rules, dividers, disabled outlines. Never text. |
| `--accent` | `oklch(0.601 0.198 30)` | **Vermilion.** Primary action only — the Draw button, active selections, the recording pulse. Never body text, never a large flat fill. |
| `--accent-deep` | `oklch(0.478 0.171 30)` | Pressed state and accent text on paper (AA-safe for small text). |
| `--accent-wash` | `oklch(0.947 0.032 40)` | Tint behind a selected option chip. |
| `--crayon-teal` | `oklch(0.641 0.108 205)` | Accent ink #2. Crayon strip + animation only. |
| `--crayon-marigold` | `oklch(0.806 0.142 79)` | Accent ink #3. Crayon strip + animation only. |
| `--good` | `oklch(0.556 0.107 155)` | Saved/confirmed states. |

**Dark mode** (`prefers-color-scheme: dark`) is a *night desk*, not an inverted
app: the desk goes deep warm brown-black, and **the paper stays paper**. A sheet
that turns dark grey breaks the one metaphor the design has. Only `--desk`,
`--desk-deep`, and the on-desk text tokens change.

**Contrast.** `--ink` on `--paper` ≈ 13:1. `--ink-soft` on `--paper` ≈ 5.1:1.
White on `--accent` ≈ 4.6:1. `--accent-deep` on `--paper` ≈ 7.3:1. All AA.
`--ink-faint` is decoration and never carries text.

---

## 3. Type

| Role | Family | Usage |
|---|---|---|
| Display | **Fredoka Variable** 600–700 | Headings, the Draw button, big numbers. Tracking `-0.02em`, tight leading. Chunky and rounded — a fat marker. |
| Body / UI | **Nunito Variable** 400/700 | Everything readable: inputs, hints, gallery captions, errors. |
| Micro-label | `ui-monospace, SFMono-Regular, Menlo, monospace` 500 | Tiny uppercase eyebrows and metadata (`STYLE`, `GEMINI · 3.1 FLASH`). `0.6875rem`, tracking `0.14em`. The desk-appliance detail. |

Both webfonts ship from `@fontsource-variable/*` and are bundled — the tailnet
has no internet route, so nothing may load from a CDN.

**Extremes, deliberately.** The scale jumps hard: micro-label `11px` → body
`16px` → the hero prompt `clamp(1.5rem, 5vw, 2.25rem)` → the page title
`clamp(2.5rem, 9vw, 4.5rem)`. No gentle 1.25× steps, no 400-vs-600 mush — text
is either 400 body or 700 display.

**Signature type move.** Uppercase mono eyebrows sitting under a hand-drawn
wobbly underline, above every display heading.

---

## 4. Space, shape, motion

- **Base unit 4px.** Spacing uses 4/8/12/16/24/32/48/64. Nothing in between.
- **Radius.** `--r-sm 10px` chips · `--r-md 18px` controls and inputs ·
  `--r-lg 28px` the sheet and panels. Chunky, because everything is a soft
  object. Nothing sharp, nothing pill-shaped except the crayon strip.
- **Elevation.** Exactly two shadows: `--shadow-sheet` (the paper, layered and
  soft) and `--shadow-press` (a 3px solid offset under buttons that collapses on
  `:active`, so a tap feels physical). No third shadow, no glassmorphism, no
  blur-backdrop.
- **Motion budget — small everywhere except one place.** Micro-interactions
  120–180ms, transform/opacity only. The single big motion moment is the
  generating sequence, which is the whole point of the app and earns its length.
  Everything respects `prefers-reduced-motion: reduce`, which collapses the
  generating sequence to a static sheet plus its status line.

**Signature elements.** (1) The paper sheet. (2) Hand-drawn wobbly SVG strokes —
used *only* for eyebrow underlines and the recording ring, never as a general
border treatment.

---

## 5. Avoid → use instead

| Avoid | Use instead |
|---|---|
| Inter / Roboto / system as the headline voice | Fredoka display + Nunito body |
| Indigo / violet / purple, or any blue→purple gradient | Vermilion ink on warm paper |
| Stock Tailwind palette | The OKLCH tokens above, only |
| Centered hero over three feature cards | One sheet, one input, gallery strip beneath |
| Glassmorphism, blurred translucent panels | Flat paper planes with one real shadow |
| Emoji as UI icons | Inline SVG line icons drawn to match the coloring-page look |
| Generic spinner during generation | The drawing-machine sequence (a pencil actually drawing) |
| A settings page on its own route | A sheet that slides over, because the app is one screen |
| Even, timid grays | Warm ink ramp tinted toward the paper hue |

---

## 6. Layout

One screen, mobile-first, and the same document reflows on desktop — no separate
desktop design.

- **Phone (<720px):** desk fills the viewport. Sheet is full-bleed-ish with 16px
  desk margin. Compose controls stack. Gallery is a horizontal scroll strip.
- **Desktop (≥720px):** sheet caps at `min(56rem, 92vw)` and centers. Options sit
  in a row. Gallery becomes a 2–4 column grid.
- **Print:** `@media print` hides the entire desk, UI, and gallery, and prints
  only the sheet's image at full width on one portrait US-Letter page with a
  12mm margin. This is a first-class output, not an afterthought.
