import { describe, expect, it } from 'vitest';

import {
  buildColoringPagePrompt,
  DETAIL_LEVELS,
  EmptySubjectError,
  MAX_SUBJECT_LENGTH,
  normalizeSubject,
  ORIENTATIONS,
  PAGE_STYLES,
  type PromptOptions,
} from './prompt.ts';

const base: PromptOptions = {
  subject: 'a dinosaur riding a skateboard',
  detail: 'kid',
  style: 'classic',
  orientation: 'portrait',
};

describe('normalizeSubject', () => {
  it('collapses whitespace and trims', () => {
    expect(normalizeSubject('  a   happy \n cat  ')).toBe('a happy cat');
  });

  it('rejects a subject that is only whitespace', () => {
    expect(() => normalizeSubject('   \n\t ')).toThrow(EmptySubjectError);
  });

  it('caps the length so a paste cannot outweigh the rules', () => {
    const normalized = normalizeSubject('x'.repeat(MAX_SUBJECT_LENGTH * 2));
    expect(normalized).toHaveLength(MAX_SUBJECT_LENGTH);
  });
});

describe('buildColoringPagePrompt', () => {
  it('includes the subject', () => {
    expect(buildColoringPagePrompt(base)).toContain('a dinosaur riding a skateboard');
  });

  it.each([
    ['closed outlines', /fully close/i],
    ['no shading', /no shading, hatching/i],
    ['white background', /pure-white background/i],
    ['no solid black', /large solid black areas/i],
    ['no text', /No text, letters, numbers/i],
    ['print margin', /generous white margin/i],
    ['no frame', /Do not draw a border, frame, rectangle/i],
  ])('always states the %s rule', (_name, pattern) => {
    expect(buildColoringPagePrompt(base)).toMatch(pattern);
  });

  it('varies the complexity instruction by detail level', () => {
    const toddler = buildColoringPagePrompt({ ...base, detail: 'toddler' });
    const bigkid = buildColoringPagePrompt({ ...base, detail: 'bigkid' });

    expect(toddler).toContain('Complexity: very simple');
    expect(toddler).toContain('Very thick chunky outlines');
    expect(bigkid).toContain('Complexity: detailed');
    expect(toddler).not.toBe(bigkid);
  });

  it.each(
    DETAIL_LEVELS.flatMap((detail) =>
      PAGE_STYLES.flatMap((style) => ORIENTATIONS.map((orientation) => [detail, style, orientation] as const)),
    ),
  )(
    'never names an audience or an age (%s/%s/%s)',
    (detail, style, orientation) => {
      // Describing who the page is for added nothing the model needed and
      // reliably tripped provider safety classifiers next to a free-text
      // subject. Complexity is stated in visual terms instead.
      const prompt = buildColoringPagePrompt({ ...base, detail, style, orientation });
      expect(prompt).not.toMatch(/\b(child|children|kid|kids|toddler|ages?|year[- ]old)\b/i);
    },
  );

  it('adds a wholesome-subject steer at every level by default', () => {
    for (const detail of DETAIL_LEVELS) {
      expect(buildColoringPagePrompt({ ...base, detail })).toMatch(/friendly and wholesome/i);
    }
  });

  it('keeps the steer at the simpler levels even when unfiltered detail is on', () => {
    for (const detail of ['toddler', 'kid'] as const) {
      expect(buildColoringPagePrompt({ ...base, detail, unfilteredDetail: true })).toMatch(
        /friendly and wholesome/i,
      );
    }
  });

  it('leaves the subject entirely alone at the most detailed level when unfiltered detail is on', () => {
    // With ALLOW_UNFILTERED_DETAIL, `bigkid` is the pass-through setting:
    // colouring-book style instructions and nothing else.
    const prompt = buildColoringPagePrompt({ ...base, detail: 'bigkid', unfilteredDetail: true });

    expect(prompt).not.toMatch(/wholesome/i);
    expect(prompt).not.toMatch(/scary|gory|upsetting/i);
    // The physical printing rules still apply, because they always must.
    expect(prompt).toMatch(/fully close/);
    expect(prompt).toMatch(/no shading/i);
  });

  it('varies the style instruction', () => {
    expect(buildColoringPagePrompt({ ...base, style: 'cute' })).toContain('kawaii');
    expect(buildColoringPagePrompt({ ...base, style: 'pattern' })).toContain('zentangle');
  });

  it('states the page orientation', () => {
    expect(buildColoringPagePrompt({ ...base, orientation: 'landscape' })).toContain(
      'horizontal landscape page',
    );
    expect(buildColoringPagePrompt({ ...base, orientation: 'portrait' })).toContain(
      'vertical portrait page',
    );
  });

  it('propagates an empty subject as EmptySubjectError', () => {
    expect(() => buildColoringPagePrompt({ ...base, subject: '  ' })).toThrow(EmptySubjectError);
  });

  it('puts the subject before the rules so it is never buried', () => {
    const prompt = buildColoringPagePrompt(base);
    expect(prompt.indexOf('a dinosaur riding a skateboard')).toBeLessThan(
      prompt.indexOf('Rules for the drawing:'),
    );
  });
});
