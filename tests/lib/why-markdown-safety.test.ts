import { describe, expect, test } from '@jest/globals';
import {
  appendWhyPreview,
  acceptWhyNotes,
} from '@/lib/why-extraction-notes.js';

describe('WHY Markdown safety', () => {
  test('keeps balanced inline code, emphasis, and escaped characters', () => {
    const result = acceptWhyNotes(
      [
        {
          prNumber: 636,
          why: 'Fix `*, *::before, *::after` so **border tokens** work \\*as intended\\*.',
          confidence: 'high',
        },
      ],
      7,
    );
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0].why).toContain('`*, *::before, *::after`');
    expect(result.notes[0].why).toContain('**border tokens**');
  });

  test('rejects an unmatched inline-code delimiter', () => {
    const result = acceptWhyNotes(
      [
        {
          prNumber: 636,
          why: 'The selector `*, *::before is now fixed.',
          confidence: 'high',
        },
      ],
      7,
    );
    expect(result.notes).toHaveLength(0);
  });

  test('rejects a leaked partial bold label', () => {
    const result = acceptWhyNotes(
      [
        {
          prNumber: 638,
          why: 'Problem.** Several unused components were removed.',
          confidence: 'high',
        },
      ],
      7,
    );
    expect(result.notes).toHaveLength(0);
  });

  test('does not emit malformed notes in the PR preview', () => {
    const preview = appendWhyPreview(
      'Release notes',
      [
        {
          prNumber: 638,
          why: 'Problem.** Several unused components were removed.',
          confidence: 'high',
        },
      ],
      'Why',
    );
    expect(preview).toBe('Release notes');
    expect(preview).not.toContain('Problem.**');
  });
});
