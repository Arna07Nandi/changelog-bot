import { describe, expect, test } from '@jest/globals';
import {
  acceptWhyNotes,
  appendWhyPreview,
} from '@/lib/why-extraction-notes.js';
import type {
  WhyExtractionItem,
  WhyExtractionOutput,
  WhyNote,
} from '@/types/why.js';

function input(prNumber: number): WhyExtractionItem {
  return {
    prNumber,
    itemText: 'Update border styling',
    sectionTitle: 'Features',
    title: 'Fix border styling',
    candidates: ['The border token was not applied correctly.'],
    trustScore: 9,
    trustBucket: 'high' as WhyExtractionItem['trustBucket'],
    requiresHighConfidence: false,
  };
}

function output(prNumber: number, why: string): WhyExtractionOutput {
  return {
    items: [{ prNumber, why, confidence: 'high' }],
  };
}

function note(prNumber: number, why: string): WhyNote {
  return {
    prNumber,
    why,
    confidence: 'high',
    sectionTitle: 'Features',
    trustScore: 9,
    trustBucket: 'high' as WhyNote['trustBucket'],
  };
}

describe('WHY Markdown safety', () => {
  test.each([
    'Keep snake_case identifiers.',
    'Compute a * b exactly.',
    'Match `[` literally.',
    'Match ``[`foo`` literally.',
    'Escape \\[ and \\* literally.',
    'See [`[`](docs/a_(b)) for details.',
  ])('preserves %s', (why) => {
    expect(
      acceptWhyNotes(output(636, why), [input(636)], 'medium').notes[0]?.why,
    ).toBe(why);
  });

  test.each([
    'Missing ``close`',
    'Wrong `width``',
    'Open [label',
    '[link](open',
    '[escaped\\]',
  ])('rejects %s', (why) => {
    expect(
      acceptWhyNotes(output(636, why), [input(636)], 'medium').notes,
    ).toHaveLength(0);
  });

  test('keeps balanced inline code, emphasis, and escaped characters', () => {
    const why =
      'Fix `*, *::before, *::after` so **border tokens** work \\\\*as intended\\\\*.';
    const result = acceptWhyNotes(output(636, why), [input(636)], 'medium');

    expect(result.notes).toHaveLength(1);
    expect(result.notes[0].why).toContain('`*, *::before, *::after`');
    expect(result.notes[0].why).toContain('**border tokens**');
    expect(result.notes[0].why).toContain('\\\\*as intended\\\\*');
  });

  test('rejects an unmatched inline-code delimiter', () => {
    const result = acceptWhyNotes(
      output(636, 'The selector `*, *::before is now fixed.'),
      [input(636)],
      'medium',
    );

    expect(result.notes).toHaveLength(0);
  });

  test('rejects a leaked partial bold label', () => {
    const result = acceptWhyNotes(
      output(638, 'Problem.** Several unused components were removed.'),
      [input(638)],
      'medium',
    );

    expect(result.notes).toHaveLength(0);
  });

  test('does not emit malformed notes in the PR preview', () => {
    const preview = appendWhyPreview(
      'Release notes',
      [note(638, 'Problem.** Several unused components were removed.')],
      'Why',
    );

    expect(preview).toBe('Release notes');
    expect(preview).not.toContain('Problem.**');
  });

  test('preserves valid formatting in the PR preview', () => {
    const preview = appendWhyPreview(
      'Release notes',
      [note(636, 'Fix `*, *::before, *::after` and **border tokens**.')],
      'Why',
    );

    expect(preview).toContain('`*, *::before, *::after`');
    expect(preview).toContain('**border tokens**');
  });
});
