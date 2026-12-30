import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

import {
  acceptWhyNotes,
  appendWhyPreview,
} from '@/lib/why-extraction-notes.js';
import { applyWhyNotesToSection } from '@/utils/why-targets.js';
import type { PullRequestDetails } from '@/types/github.js';
import type { WhyTarget } from '@/types/why.js';
import { preprocessWhyPrBody } from '@/utils/why-preprocess.js';

const target: WhyTarget = {
  prNumber: 12,
  itemText: 'Restore draft release handling',
  sectionTitle: 'Fixed',
  author: 'alice',
};

function details(overrides: Partial<PullRequestDetails>): PullRequestDetails {
  return {
    number: 12,
    title: 'Restore draft release handling',
    body: '',
    author: 'alice',
    url: 'https://github.com/octo/repo/pull/12',
    ...overrides,
  };
}

describe('why-preprocess', () => {
  test.each([
    {
      prNumber: 629,
      itemText: 'Coerce nullish and predicateToRefine results to boolean',
      problem:
        "These wrappers returned the inner callback's raw value when the null/undefined short-circuit did not decide the result. A callback typed as `boolean` but returning a truthy or falsy non-boolean at runtime (common for JavaScript callers, `any`-typed code, or `(value) => value && value.length`) leaked that value through a function typed as a type predicate.",
      fix: [
        'Wrap the callback call with `!!` in each of the five functions in `src/core/nullish.ts` and in `predicateToRefine` in `src/core/predicate.ts`.',
        'This matches `define` (`!!fn(value)`) and `and` (`!!(...)`).',
      ].join(' '),
      expectedProblem:
        'leaked that value through a function typed as a type predicate',
    },
    {
      prNumber: 630,
      itemText: 'Accept cross-realm plain objects as fallback payloads',
      problem:
        "`isFallbackPayload` first calls `isPlainObject`, which accepts objects whose prototype is `null`, the current `Object.prototype`, or another realm's `Object.prototype`. It then ran a second check, `prototype !== null && prototype !== Object.prototype`, which compares against the current realm's `Object.prototype` only. That second check rejected every cross-realm plain object that `isPlainObject` had just accepted, so the fallback variant failed for payloads built in another context.",
      fix: 'Replace the identity check in `isFallbackPayload` with a check that the prototype has no keys beyond those on the native `Object.prototype`.',
      expectedProblem: 'rejected every cross-realm plain object',
    },
  ])(
    'retains the long Problem rationale for is-kit PR #$prNumber',
    ({ prNumber, itemText, problem, fix, expectedProblem }) => {
      const result = preprocessWhyPrBody(
        { ...target, prNumber, itemText },
        details({
          number: prNumber,
          title: itemText,
          body: [
            '## Description',
            '',
            '**Problem**',
            '',
            problem,
            '',
            '**Fix**',
            '',
            fix,
          ].join('\n'),
        }),
        { maxCharsPerPr: 800 },
      );

      expect(result.skippedReason).toBeUndefined();
      expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
      expect(result.item?.candidates.join('\n')).toContain(expectedProblem);
      expect(result.item?.candidates.join('\n')).toContain(fix.slice(0, 40));
    },
  );

  test('builds a trusted candidate from explicit why evidence', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Why',
          '',
          'Because draft releases can be created first and published later, the workflow must listen to the publish event.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toMatchObject({
      prNumber: 12,
      trustBucket: 'medium',
    });
    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'Because draft releases can be created first',
    );
  });

  test('builds a trusted candidate from a PR template why label block', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '**Why:**',
          '',
          'Because draft releases can be published later, the changelog workflow must run when publication happens.',
          '',
          'Implementation:',
          'Listen to the release published event.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'Because draft releases can be published later',
    );
    expect(result.item?.candidates.join('\n')).not.toContain(
      'Listen to the release published event',
    );
  });

  test('builds a trusted candidate from a bold why label with the colon outside', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '**Why**:',
          '',
          'Because draft releases can be published later, the changelog workflow must run when publication happens.',
          '',
          'Implementation:',
          'Listen to the release published event.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'Because draft releases can be published later',
    );
    expect(result.item?.candidates.join('\n')).not.toContain(
      'Listen to the release published event',
    );
  });

  test('keeps colon-ended rationale intro lines under why labels', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '**Why:**',
          '',
          'Because of the following:',
          '- draft releases can be published later',
          '- release notes need to be generated at publication time',
          '',
          'Implementation:',
          'Listen to release published events.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(candidates).toContain('Because of the following:');
    expect(candidates).toContain('draft releases can be published later');
    expect(candidates).not.toContain('Listen to release published events');
  });

  test.each(['Why?', '**Why?**', 'Why is this change needed?'])(
    'builds a trusted candidate from question-mark why label %s',
    (label) => {
      const result = preprocessWhyPrBody(
        target,
        details({
          body: [
            label,
            '',
            'Because draft releases can be published later, changelog generation must run at publication time.',
            '',
            'Implementation:',
            'Listen to release published events.',
          ].join('\n'),
        }),
        { maxCharsPerPr: 800 },
      );

      const candidates = result.item?.candidates.join('\n') ?? '';

      expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
      expect(candidates).toContain(
        'Because draft releases can be published later',
      );
      expect(candidates).not.toContain('Listen to release published events');
    },
  );

  test('keeps a nested why label after heading intro text', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Summary',
          '',
          'This updates the release workflow event handling.',
          '',
          '**Why:**',
          '',
          'Because draft releases can be published later, the changelog workflow must still run at publication time.',
          '',
          'Implementation:',
          'Listen to release published events.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(candidates).toContain(
      'Because draft releases can be published later',
    );
    expect(candidates).not.toContain('release workflow event handling');
    expect(candidates).not.toContain('Listen to release published events');
  });

  test('builds a trusted candidate from explicit WHY prose in Description', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Description',
          '',
          'This restores the release workflow event handling.',
          '',
          'WHY: Users need release notes when drafts are published.',
          '',
          '## Testing',
          'Verified manually.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBe(9);
    expect(candidates).toContain(
      'Users need release notes when drafts are published.',
    );
    expect(candidates).not.toContain('This restores the release workflow');
    expect(candidates).not.toContain('Verified manually');
  });

  test('builds a trusted candidate from rationale prose in Description', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Description',
          '',
          'Adds retries because GitHub returns 502.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBe(7);
    expect(result.item?.candidates).toContain(
      'Adds retries because GitHub returns 502.',
    );
  });

  test('credits concrete failure evidence in Problem without requiring because or why', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Problem',
          '',
          'The fallback rejected every cross-realm plain object accepted by the shared guard, so the documented fallback variant failed for valid payloads.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'rejected every cross-realm plain object',
    );
  });

  test('does not give a generic Problem implementation summary rationale credit', () => {
    const genericProblem = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Problem',
          '',
          'This change adds support for faster payload handling and updates the parser configuration.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );
    const genericDescription = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Description',
          '',
          'This change adds support for faster payload handling and updates the parser configuration.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(genericProblem.item?.trustScore).toBe(
      (genericDescription.item?.trustScore ?? 0) + 2,
    );
  });

  test('does not use a failure marker from an unrelated section as Problem rationale', () => {
    const genericProblem = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Problem',
          '',
          'This change adds support for faster payload handling and updates the parser configuration.',
          '',
          '## Implementation',
          '',
          'The optional fallback failed in an unrelated benchmark experiment.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );
    const problemOnly = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Problem',
          '',
          'This change adds support for faster payload handling and updates the parser configuration.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(genericProblem.item?.trustScore).toBe(problemOnly.item?.trustScore);
  });

  test('does not trust generic Description prose without rationale evidence', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Description',
          '',
          'This updates the release workflow event handling and related configuration.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
  });

  test('keeps inline why labels after container label blocks', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          'Summary:',
          'Restore release workflow event handling.',
          '',
          'Why: Because draft releases can be published later, changelog generation must run at publication time.',
          '',
          'Testing:',
          'Verified manually.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(candidates).toContain(
      'Because draft releases can be published later',
    );
    expect(candidates).not.toContain('Why: Because');
    expect(candidates).not.toContain('Verified manually');
  });

  test('preserves parent why text when nested template labels are placeholders', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Why',
          '',
          'Because draft releases can be published later, changelog generation must run on publication.',
          '',
          'Problem:',
          'N/A',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(candidates).toContain(
      'Because draft releases can be published later',
    );
    expect(candidates).not.toContain('N/A');
  });

  test('does not score placeholder why labels as structural trust', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '**Why:**',
          'N/A',
          '',
          '**Summary:**',
          'Fix release workflow so changelog generation runs reliably for publication.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore ?? 0).toBeLessThan(7);
    expect(result.item?.candidates.join('\n') ?? '').not.toContain('N/A');
  });

  test('does not fallback after a placeholder inline why label', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          'Why: N/A',
          '',
          'Implementation:',
          'Because this fixes a release workflow regression, changelog generation must rerun when drafts are published.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
    expect(result.skippedReason).toContain('no usable WHY candidate');
  });

  test.each([
    ['## Why?', 'Because draft releases need the publish event.'],
    [
      '## Why is this change needed?',
      'Because release operators publish drafts later and need changelog coverage at that point.',
    ],
    [
      '## ¿Por qué?',
      'Porque las versiones draft necesitan el evento de publicación.',
    ],
  ])('recognizes punctuated why heading %s', (heading, rationale) => {
    const result = preprocessWhyPrBody(
      target,
      details({ body: [heading, '', rationale].join('\n') }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates).toContain(rationale);
  });

  test('builds a trusted candidate from a collapsible summary section', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '<details>',
          '<summary>Why</summary>',
          '',
          'Because release maintainers need the changelog update to happen when a draft is published.',
          '</details>',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'Because release maintainers need the changelog update',
    );
  });

  test('skips placeholder-only why sections before provider input', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Why',
          '',
          '_No response_',
          '',
          '## Implementation',
          'None',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
    expect(result.skippedReason).toContain('no usable WHY candidate');
  });

  test('does not use the next template field when a why label is empty', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '**Why:**',
          '',
          'Implementation:',
          'Because this fixes the release event listener.',
          '',
          'Testing:',
          'Verified manually.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
    expect(result.skippedReason).toContain('no usable WHY candidate');
  });

  test.each(['**Implementation:**', '__Testing:__', '**Implementation**:'])(
    'does not boost summary text with empty why before bold template field %s',
    (templateLabel) => {
      const result = preprocessWhyPrBody(
        target,
        details({
          body: [
            '**Why:**',
            '',
            templateLabel,
            'Because this fixes the release event listener.',
            '',
            '**Summary:**',
            'Fix release workflow so changelog generation runs reliably for publication.',
          ].join('\n'),
        }),
        { maxCharsPerPr: 800 },
      );

      const candidates = result.item?.candidates.join('\n') ?? '';

      expect(result.item?.trustScore ?? 0).toBeLessThan(7);
      expect(candidates).toContain('Fix release workflow');
      expect(candidates).not.toContain('Because this fixes');
    },
  );

  test('does not use the next template field when a why heading is empty', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Why',
          '',
          'Implementation:',
          'Because this fixes the release event listener.',
          '',
          'Testing:',
          'Verified manually.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
    expect(result.skippedReason).toContain('no usable WHY candidate');
  });

  test('skips large bodies without target sections before provider input', () => {
    const result = preprocessWhyPrBody(
      target,
      details({ body: 'Implementation notes.\n'.repeat(500) }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(true);
    expect(result.skippedReason).toContain(
      'PR description too large without target section',
    );
  });

  test('keeps scanning fallback bodies after generic template labels', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          'Notes:',
          'Because this fixes a release workflow regression, changelog generation must rerun when drafts are published.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    const candidates = result.item?.candidates.join('\n') ?? '';

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(5);
    expect(candidates).toContain('Because this fixes');
    expect(candidates).not.toContain('Notes:');
  });

  test('allows non-English candidate bodies to reach provider judgment', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## 理由',
          '',
          'ドラフトリリースを後から公開する運用でも、公開時に changelog PR を作れるようにするため。',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.candidates.join('\n')).toContain(
      'ドラフトリリースを後から公開する運用',
    );
  });

  test('requires high confidence for non-English candidates without strong structure', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: 'ドラフトリリースを後から公開する運用でも、公開時に変更履歴 PR を作れるようにするため。利用者がリリース後に変更内容を確認できるようにする。',
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(result.item?.requiresHighConfidence).toBe(true);
  });

  test('normalizes localized section headings across languages', () => {
    const spanish = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Razón',
          '',
          'Porque las versiones draft se publican más tarde y necesitan el mismo flujo de changelog.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );
    const german = preprocessWhyPrBody(
      target,
      details({
        body: [
          '## Begründung',
          '',
          'Damit veröffentlichte Draft-Releases denselben Changelog-Pfad verwenden können.',
        ].join('\n'),
      }),
      { maxCharsPerPr: 800 },
    );

    expect(spanish.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(spanish.item?.candidates.join('\n')).toContain('versiones draft');
    expect(german.item?.trustScore).toBeGreaterThanOrEqual(7);
    expect(german.item?.requiresHighConfidence).toBe(false);
    expect(german.item?.candidates.join('\n')).toContain('Draft-Releases');
  });

  test('skips dependency update PRs even when a body exists', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        title: 'Bump vite from 5.0.0 to 5.1.0',
        body: '## Why\nBecause the dependency was released.',
      }),
      { maxCharsPerPr: 800 },
    );

    expect(result.item).toBeUndefined();
    expect(result.lowTrust).toBe(false);
    expect(result.skippedReason).toContain('automatic maintenance PR');
  });

  test('omits a rationale line that exceeds the candidate budget', () => {
    const result = preprocessWhyPrBody(
      target,
      details({
        body: '## Why\nBecause this crashes production unless the optional feature is disabled.',
      }),
      { maxCharsPerPr: 40 },
    );
    expect(result.item).toBeUndefined();
  });

  // Original problem statements from necoz-oss/is-kit.
  test.each([
    {
      prNumber: 636,
      title: 'fix(docs): use border token for default borders',
      rationale:
        '`*, *::before, *::after { border-color: rgb(var(--primary)); }` forced every default border to `--primary`, so editing `--border` had no effect.',
    },
    {
      prNumber: 638,
      title: 'refactor(docs): remove unused label, card parts and dark theme',
      rationale:
        'Several shadcn-generated pieces were never used. They add maintenance surface, a dependency, and a second set of colour tokens that can drift from `:root`.',
    },
  ])(
    'preserves the rationale from is-kit #$prNumber through rendering',
    ({ prNumber, title, rationale }) => {
      const url = `https://github.com/necoz-oss/is-kit/pull/${prNumber}`;
      const { item } = preprocessWhyPrBody(
        { ...target, prNumber, itemText: title },
        details({
          number: prNumber,
          title,
          url,
          body: readFileSync(
            new URL(`../fixtures/why/is-kit-${prNumber}.md`, import.meta.url),
            'utf8',
          ),
        }),
        { maxCharsPerPr: 800 },
      );
      expect(item?.candidates).toContain(rationale);
      if (!item) throw new Error('Missing WHY candidate');
      expect(item.trustScore).toBeGreaterThanOrEqual(7);

      const why = rationale;
      const { notes } = acceptWhyNotes(
        { items: [{ prNumber, why, confidence: 'high' }] },
        [item],
        'medium',
      );
      expect(notes[0]?.why).toBe(rationale);
      const section = `## [1.0.0] - 2026-06-14\n\n### Fixed\n\n- ${title} [#${prNumber}](${url}) by @alice`;
      expect(
        applyWhyNotesToSection(
          section,
          new Map([[prNumber, notes[0]]]),
          'Why',
          { owner: 'necoz-oss', repo: 'is-kit' },
        ),
      ).toContain(rationale);
      expect(appendWhyPreview('Release notes', notes, 'Why')).toContain(
        `- #${prNumber}: Why: ${rationale}`,
      );
    },
  );
});
