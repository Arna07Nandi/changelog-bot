import { describe, expect, test } from '@jest/globals';

import { acceptWhyNotes } from '@/lib/why-extraction-notes.js';
import { preprocessWhyPrBody } from '@/utils/why-preprocess.js';
import { applyWhyNotesToSection } from '@/utils/why-targets.js';
import type { PullRequestDetails } from '@/types/github.js';
import type { WhyExtractionOutput, WhyTarget } from '@/types/why.js';

const target: WhyTarget = {
  prNumber: 633,
  itemText: 'Remove unused failing color tokens',
  sectionTitle: 'Changed',
  author: 'AlirezaFereydoni',
};

function details(body: string): PullRequestDetails {
  return {
    number: 633,
    title: 'fix(docs): remove unused failing color tokens',
    body,
    author: 'AlirezaFereydoni',
    url: 'https://github.com/necoz-oss/is-kit/pull/633',
  };
}

const originalDescription = [
  '## Summary',
  '',
  'Remove unused `:root` color tokens whose pairs fail WCAG contrast, plus an unmapped hover token. `--destructive` stays, because the copy button uses it.',
  '',
  '## Description',
  '',
  '**Problem:** Several `:root` tokens are unusable as defined:',
  '- `--primary-foreground` (white) on `--primary` (`124 170 74`): 2.73:1',
  '- `--secondary-foreground` (`133 170 85`) on `--secondary` (white): 2.67:1',
  '- `--destructive-foreground` (`133 170 85`) on `--destructive` (`239 68 68`): 1.41:1',
  '- `--primary-hover` is defined but has no `@theme inline` mapping, so no utility can use it.',
  '',
  '**Evidence:** Grep of `docs/` (app, components, lib) for `primary-foreground`, `secondary-foreground`, `bg-secondary`, `destructive`, `primary-hover`:',
  '- `primary-foreground`, `destructive-foreground`, `primary-hover`: no uses outside `globals.css`.',
  '- `destructive`: used by `components/code/copy-button.tsx` for the failed state, so it is kept.',
  '- `secondary`: no uses as a color. The remaining `secondary` hits are an unrelated `secondary` text prop in the hero section and the dictionary.',
  '',
  '**Fix:** Delete the five unused tokens from `:root` and their four `--color-*` mappings from `@theme inline`.',
  '',
  '**Visual impact:** None.',
  '',
  '## Related issue',
  '',
  'None',
].join('\n');

function preprocess(body: string) {
  return preprocessWhyPrBody(target, details(body), { maxCharsPerPr: 800 });
}

describe('WHY extraction retains structured evidence context', () => {
  test('preserves the is-kit #633 contrast measurements with their problem statement', () => {
    const result = preprocess(originalDescription);
    expect(result.item?.candidates).toHaveLength(5);
    expect(
      result.item?.candidates.reduce(
        (sum, candidate) => sum + candidate.length,
        0,
      ),
    ).toBe(656);
    const evidence = result.item?.candidates.filter((candidate) =>
      candidate.includes('2.73:1'),
    );

    expect(result.skippedReason).toBeUndefined();
    expect(result.item?.candidates[0]).toContain('Remove unused');
    expect(evidence).toHaveLength(1);
    expect(evidence?.[0]).toContain(
      'Several `:root` tokens are unusable as defined',
    );
    expect(
      result.item?.candidates.some(
        (candidate) =>
          candidate.includes('2.67:1') &&
          candidate.includes('Several `:root` tokens'),
      ),
    ).toBe(true);
    expect(
      result.item?.candidates.some(
        (candidate) =>
          candidate.includes('1.41:1') &&
          candidate.includes('Several `:root` tokens'),
      ),
    ).toBe(true);
    expect(result.item?.trustScore).toBe(13);
    expect(evidence?.[0]?.length).toBeLessThanOrEqual(240);
  });

  test('adds context to structured measurements only when the lead-in states a rationale', () => {
    const body = [
      '## Description',
      '',
      'Problem: the documented color pairs fail the contrast requirement:',
      '- Primary pair measures 2.73:1.',
      '- Secondary pair measures 2.67:1.',
    ].join('\n');
    const result = preprocess(body);

    expect(result.item?.candidates).toContain(
      'the documented color pairs fail the contrast requirement: Primary pair measures 2.73:1.',
    );
    expect(result.item?.candidates).toContain(
      'the documented color pairs fail the contrast requirement: Secondary pair measures 2.67:1.',
    );
  });

  test('does not make structured evidence provider-eligible without explanatory context', () => {
    const result = preprocess(
      [
        '## Description',
        '',
        '| Pair | Ratio |',
        '| --- | ---: |',
        '| A | 2.73:1 |',
      ].join('\n'),
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
  });

  test('does not create a candidate from an isolated heading', () => {
    const result = preprocess(['## Why', '', '## Fix'].join('\n'));

    expect(result.item).toBeUndefined();
    expect(result.skippedReason).toContain('no usable WHY candidate');
  });

  test('keeps implementation-only lists and tables below the local trust gate', () => {
    const cases = [
      [
        '## Description',
        '',
        'Implementation steps:',
        '- Remove token A.',
        '- Remove token B.',
      ].join('\n'),
      [
        '## Rationale',
        '',
        '| Token | Action |',
        '| --- | --- |',
        '| A | Delete |',
      ].join('\n'),
    ];

    for (const body of cases) {
      const result = preprocess(body);
      expect(result.item).toBeUndefined();
      expect(result.lowTrust).toBe(true);
    }
  });

  test('does not attach implementation rows to a problem statement across a blank line', () => {
    const result = preprocess(
      [
        '## Problem',
        '',
        'The current setup is difficult to maintain because routine configuration edits require repeated manual review.',
        '',
        '- Update dependencies.',
        '- Replace the configuration.',
      ].join('\n'),
    );

    expect(result.item?.candidates).toContain(
      'The current setup is difficult to maintain because routine configuration edits require repeated manual review.',
    );
    expect(
      result.item?.candidates.some(
        (candidate) =>
          candidate.includes('Update dependencies.') ||
          candidate.includes('Replace the configuration.'),
      ),
    ).toBe(false);
    expect(result.item?.candidates).toHaveLength(1);
  });

  test('omits context-dependent rows when pairing would exceed 240 characters', () => {
    const dependentRow =
      'This happens only for values accepted by the first check, and the later guard rejects them unless their prototype belongs to the current realm.';
    const result = preprocess(
      [
        '## Problem',
        '',
        'The first validation step accepts an object that has already been checked and documented as a plain payload:',
        `- ${dependentRow}`,
      ].join('\n'),
    );
    const standalone = result.item?.candidates.find((candidate) =>
      candidate.includes(dependentRow),
    );

    expect(dependentRow.length).toBeLessThan(240);
    expect(
      `The first validation step accepts an object that has already been checked and documented as a plain payload: ${dependentRow}`
        .length,
    ).toBeGreaterThan(240);
    expect(standalone).toBeUndefined();
  });

  test('omits malformed rows when the contextual candidate cannot be safely preserved', () => {
    const dependentRow =
      'This result occurs only for values with foreign prototypes.';
    const result = preprocess(
      [
        '## Problem',
        '',
        'The [source reports a validation failure for this case:',
        `- ${dependentRow}`,
      ].join('\n'),
    );

    expect(
      result.item?.candidates.find((candidate) =>
        candidate.includes(dependentRow),
      ),
    ).toBeUndefined();
  });

  test('drops oversized or malformed evidence instead of clipping or forwarding it', () => {
    const oversized = preprocess(
      [
        '## Description',
        '',
        'Problem: this issue needs explanation:',
        `- ${'measurement '.repeat(30)} 2.73:1`,
      ].join('\n'),
    );
    const malformed = preprocess(
      [
        '## Description',
        '',
        'Problem: the source evidence is malformed:',
        '- The [measurement 2.73:1 lacks a closing destination.',
      ].join('\n'),
    );

    expect(
      oversized.item?.candidates.some((candidate) =>
        candidate.includes('2.73:1'),
      ),
    ).toBe(false);
    expect(
      malformed.item?.candidates.some((candidate) =>
        candidate.includes('2.73:1'),
      ),
    ).toBe(false);
    expect(
      malformed.item?.candidates.every(
        (candidate) => !candidate.includes('[measurement'),
      ),
    ).toBe(true);
  });

  test('carries accepted provider output through changelog rendering', () => {
    const result = preprocess(originalDescription);
    expect(result.item).toBeDefined();
    if (!result.item) return;

    const mockedProviderOutput: WhyExtractionOutput = {
      items: [
        {
          prNumber: 633,
          why: 'Several color-token pairs fail WCAG contrast at 2.73:1, 2.67:1, and 1.41:1.',
          confidence: 'medium',
        },
      ],
    };
    const accepted = acceptWhyNotes(
      mockedProviderOutput,
      [result.item],
      'medium',
    );
    const rendered = applyWhyNotesToSection(
      '### Changed\n\n- Remove unused failing color tokens [#633](https://github.com/necoz-oss/is-kit/pull/633)\n',
      new Map(accepted.notes.map((note) => [note.prNumber, note])),
      'Why',
      { owner: 'necoz-oss', repo: 'is-kit' },
    );

    expect(accepted.notes).toHaveLength(1);
    expect(rendered).toContain(
      '  - Why: Several color-token pairs fail WCAG contrast',
    );
  });
});
