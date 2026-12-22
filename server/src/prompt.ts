/**
 * Builds the image prompt for a coloring page.
 *
 * Image models take a single prompt string with no system role, so the rules a
 * printable coloring page needs are composed in front of whatever the kid asked
 * for. The rules exist because of how these pages actually get used: crayons on
 * paper from a home inkjet. Hence closed outlines (colour must not leak), no
 * grey or hatching (it reads as "already coloured in"), no big solid-black
 * areas (ink cost), and a wide margin (printers do not print edge to edge).
 */

export const DETAIL_LEVELS = ['toddler', 'kid', 'bigkid'] as const;
export const PAGE_STYLES = ['classic', 'cute', 'storybook', 'bold', 'pattern'] as const;
export const ORIENTATIONS = ['portrait', 'landscape', 'square'] as const;

export type DetailLevel = (typeof DETAIL_LEVELS)[number];
export type PageStyle = (typeof PAGE_STYLES)[number];
export type Orientation = (typeof ORIENTATIONS)[number];

export interface PromptOptions {
  subject: string;
  detail: DetailLevel;
  style: PageStyle;
  orientation: Orientation;
  /**
   * Drop the wholesome-subject steer at the `bigkid` level, so the request is
   * drawn as written. Off by default; set ALLOW_UNFILTERED_DETAIL=1 to enable.
   */
  unfilteredDetail?: boolean;
}

/** The non-negotiable rules that make a generated image usable as a colouring page. */
const CORE_RULES: readonly string[] = [
  'Draw pure black line art on a plain pure-white background — an uncoloured colouring-book page, ready to fill in.',
  'Every region must be left completely white and empty. Nothing in the drawing is pre-coloured, tinted, shaded or greyed.',
  'Draw every shape with clean, smooth, continuous outlines that fully close. No broken, sketchy, feathered or double lines — crayon must not be able to leak between regions.',
  'Use confident strokes of even weight. Outer contours are noticeably thicker than the interior detail lines.',
  'Absolutely no shading, hatching, cross-hatching, stippling, dot texture, noise, gradients, halftone, greyscale or drop shadows.',
  'Avoid large solid black areas — they are expensive to print at home. Small solid-black accents such as eye pupils are fine.',
  'No text, letters, numbers, words, captions, logos, signatures or watermarks anywhere in the image.',
  'Do not draw a border, frame, rectangle or decorative edge around the drawing. The artwork sits directly on the bare white page with nothing enclosing it.',
  'Keep the whole subject inside the frame, centred, with a generous white margin on all four sides. Nothing is cropped by the edge.',
  'Flat, simple 2D illustration. Not a photograph, not a 3D render, not painterly, no realistic lighting or perspective tricks.',
  'Keep every detail large and open enough to still be colourable after printing on letter paper — no hairline detail, no tiny enclosed slivers.',
];

/**
 * Complexity is described purely in visual terms — element count, line weight,
 * how much open area is left. Naming an audience ("for a child", "ages 2-4")
 * added nothing the model needed and reliably tripped provider safety
 * classifiers when it sat next to an arbitrary subject.
 */
const DETAIL_RULES: Record<DetailLevel, string> = {
  toddler:
    'Complexity: very simple. One clear main subject and at most two simple background shapes. Very thick chunky outlines. Huge, wide-open areas that are easy to colour inside. Almost no interior detail.',
  kid: 'Complexity: moderate. One clear main subject in a simple scene with a few supporting elements. Medium-thick outlines. Moderate interior detail, with plenty of large open areas left to colour.',
  bigkid:
    'Complexity: detailed. A richer scene with several elements and more interior detail, decorative patterns welcome. Lines stay clean and crisp, never sketchy, and regions stay big enough to colour comfortably.',
};

/**
 * A gentle steer on subject matter, applied at every level by default.
 *
 * An install can opt `bigkid` out of it (`unfilteredDetail`), so that the
 * request is passed through with nothing but colouring-book style instructions
 * on top and whatever is typed is what gets drawn. Then the provider's own
 * policy is the only limit.
 */
const TONE_RULE = 'Keep the subject friendly and wholesome — nothing scary, gory or upsetting.';

const STYLE_RULES: Record<PageStyle, string> = {
  classic:
    'Style: friendly classic cartoon with rounded, chunky, appealing shapes — the look of a traditional printed colouring book.',
  cute: 'Style: cute kawaii cartoon — chibi proportions, oversized happy eyes, soft rounded forms, cheerful and huggable.',
  storybook:
    'Style: gentle hand-drawn picture-book illustration with a warm, whimsical, slightly wobbly storybook line.',
  bold: 'Style: bold poster-like graphic art. Very thick uniform outlines, simplified silhouettes, minimal interior detail, striking shapes.',
  pattern:
    'Style: decorative pattern art — the subject is built from and surrounded by repeating doodle motifs, mandala-like shapes and zentangle line patterns, all drawn as outlines only.',
};

const ORIENTATION_RULES: Record<Orientation, string> = {
  portrait: 'Compose for a vertical portrait page, as printed on US Letter paper held upright.',
  landscape: 'Compose for a horizontal landscape page, as printed on US Letter paper turned sideways.',
  square: 'Compose for a square page.',
};

/** Hard cap on the free-text subject so a paste bomb cannot dominate the rules. */
export const MAX_SUBJECT_LENGTH = 600;

export class EmptySubjectError extends Error {
  constructor() {
    super('Tell me what to draw first.');
    this.name = 'EmptySubjectError';
  }
}

/**
 * Collapses whitespace and trims the kid's request to a sane length. The text is
 * intentionally left otherwise untouched: it is a drawing request, and the
 * provider's own safety filter is the backstop for anything unpleasant.
 */
export function normalizeSubject(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned === '') throw new EmptySubjectError();
  return cleaned.slice(0, MAX_SUBJECT_LENGTH);
}

export function buildColoringPagePrompt(options: PromptOptions): string {
  const subject = normalizeSubject(options.subject);

  const tone = options.detail === 'bigkid' && options.unfilteredDetail ? undefined : TONE_RULE;

  return [
    `Create a black-and-white line-art colouring page of: ${subject}`,
    '',
    DETAIL_RULES[options.detail],
    STYLE_RULES[options.style],
    ORIENTATION_RULES[options.orientation],
    '',
    'Rules for the drawing:',
    ...CORE_RULES.map((rule) => `- ${rule}`),
    ...(tone ? [`- ${tone}`] : []),
    '',
    'The finished image is nothing but crisp black outlines on white, ready to print and colour in.',
  ].join('\n');
}
