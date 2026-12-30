import { describe, expect, test } from '@jest/globals';

import { MAX_WHY_CANDIDATE_LINE_LENGTH } from '@/constants/why.js';
import { buildWhyCandidateSnippets } from '@/utils/why-candidates.js';

function candidates(line: string): string[] {
  return buildWhyCandidateSnippets([], line, 2000, true);
}

describe('buildWhyCandidateSnippets long Markdown candidates', () => {
  test('splits complete sentences around inline code and links without changing source text', () => {
    const first =
      'The callback returned a raw value because `check("a.  b", value)` preserved the caller result.';
    const second =
      'The [related report](https://example.test/issues/17?query=a.b) confirms this caused a type predicate contract violation for consumers relying on the documented result contract.';
    const output = candidates(`${first} ${second}`);

    expect(output).toEqual([first, second]);
  });

  test('does not split sentence-like punctuation inside a multiple-backtick code span', () => {
    const output = candidates(
      'The parser preserves ``call("first. Second", value)`` as one token and then rejects the invalid payload instead of returning it as an accepted record.',
    );

    expect(output.join(' ')).toContain('``call("first. Second", value)``');
    expect(
      output.every(
        (candidate) => candidate.length <= MAX_WHY_CANDIDATE_LINE_LENGTH,
      ),
    ).toBe(true);
  });

  test('does not split sentence-like punctuation in a link destination', () => {
    const output = candidates(
      'The report at [first. Second linked issue](https://example.test/path.with.dot/next "first. Second title") shows that the fallback branch rejected values from another realm and returned an incorrect result.',
    );

    expect(output.join(' ')).toContain('[first. Second linked issue]');
    expect(output.join(' ')).toContain('"first. Second title"');
    expect(
      output.every(
        (candidate) => candidate.length <= MAX_WHY_CANDIDATE_LINE_LENGTH,
      ),
    ).toBe(true);
  });

  test('omits a long sentence with no safe sentence boundary', () => {
    const output = candidates(
      `The callback returned an invalid result ${'after '.repeat(50)}the caller observed a broken contract`,
    );
    expect(output).toEqual([]);
  });

  test.each(['e.g.', 'client.fetchValue', 'v2.4.1', 'A.'])(
    'does not mistake %s for a sentence boundary',
    (identifier) => {
      const text = `The ${identifier} parser handles an input shape that was previously rejected. ${'Additional context '.repeat(5)}The complete fallback now returns the expected value.`;
      const output = candidates(text);

      expect(output.join(' ')).toContain(identifier);
      expect(
        output.every(
          (candidate) => candidate.length <= MAX_WHY_CANDIDATE_LINE_LENGTH,
        ),
      ).toBe(true);
    },
  );

  test('keeps a qualification and its negation with the preceding evidence', () => {
    const text = `The value is not accepted in this branch. However, that behavior occurs only for cross-realm objects and must remain supported. ${'Additional context '.repeat(7)}The fallback now accepts those objects.`;
    const output = candidates(text);

    expect(output[0]).toContain('not accepted');
    expect(output[0]).toContain('However, that behavior occurs only');
    expect(output.join(' ')).toContain('must remain supported');
    expect(output.join(' ')).toContain(
      'The fallback now accepts those objects.',
    );
  });

  test('omits a long Markdown fragment when splitting would leave emphasis unbalanced', () => {
    const output = candidates(
      `The **important condition. ${'related detail '.repeat(22)}The predicate is rejected** after validation. ${'Additional context '.repeat(8)}`,
    );

    expect(output).toEqual([]);
  });

  test('omits malformed Markdown instead of returning a fragment', () => {
    const output = candidates(
      `The [broken. Link remains open ${'without a destination '.repeat(12)}and cannot be safely split into evidence.`,
    );

    expect(output).toEqual([]);
  });
});
