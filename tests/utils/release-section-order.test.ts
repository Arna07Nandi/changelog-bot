import { describe, expect, test } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

import { SECTION_ORDER } from '@/constants/changelog.js';
import type { ReleaseChange } from '@/types/release.js';
import { buildReleaseDraft } from '@/utils/release-draft.js';
import { alignIntroHeadings } from '@/utils/release-markdown.js';
import { parseReleaseNotes } from '@/utils/release-notes.js';
import { buildSectionFromRelease } from '@/utils/release-section.js';

const WHATS_CHANGED = [
  "## What's Changed",
  '- feat: add audience option by @alice in https://github.com/acme/tool/pull/10',
  '',
].join('\n');
const FULL_CHANGELOG =
  '**Full Changelog**: https://github.com/acme/tool/compare/v1.1.0...v1.2.0';
const ADDED = [
  '### Added',
  '',
  '- add audience option by @alice in [#10](https://github.com/acme/tool/pull/10)',
  '',
];
const HIGHLIGHTS = ['### Highlights', '', 'Faster startup.', ''];
const UPGRADE_NOTES = ['### Upgrade notes', '', 'Run the migration.', ''];

function render(releaseBody: string): string {
  return buildSectionFromRelease(
    buildReleaseDraft({
      version: '1.2.0',
      date: '2026-12-04',
      releaseBody,
      commitList: [],
      owner: 'acme',
      repo: 'tool',
    }),
  );
}

function expected(...blocks: string[][]): string {
  return [
    '## [v1.2.0] - 2026-12-04',
    '',
    ...blocks.flat(),
    FULL_CHANGELOG,
    '',
  ].join('\n');
}

describe('authored release-note sections around the categories', () => {
  test('renders authors ending in connector words and preserves title endings', () => {
    const body = [
      "## What's Changed",
      '- feat: add robin entry by @robin in #201',
      '- feat: add robin URL entry by @robin in https://github.com/acme/tool/pull/207',
      '- feat: add martin entry by @martin in https://github.com/acme/tool/pull/202',
      '- feat: add martin reference entry by @martin in #208',
      '- feat: add ruby entry by @ruby in #203',
      '- feat: add ruby URL entry by @ruby in https://github.com/acme/tool/pull/209',
      '- feat: keep sign in',
      '- feat: keep stand by',
      '- feat: keep login #210',
      '- feat: keep standby #211',
      '- feat: mention @alice in the guide #206',
    ].join('\n');

    expect(render(body)).toBe(
      [
        '## [v1.2.0] - 2026-12-04',
        '',
        '### Added',
        '',
        '- add robin entry by @robin in [#201](https://github.com/acme/tool/pull/201)',
        '- add robin URL entry by @robin in [#207](https://github.com/acme/tool/pull/207)',
        '- add martin entry by @martin in [#202](https://github.com/acme/tool/pull/202)',
        '- add martin reference entry by @martin in [#208](https://github.com/acme/tool/pull/208)',
        '- add ruby entry by @ruby in [#203](https://github.com/acme/tool/pull/203)',
        '- add ruby URL entry by @ruby in [#209](https://github.com/acme/tool/pull/209)',
        '- keep sign in',
        '- keep stand by',
        '- keep login in [#210](https://github.com/acme/tool/pull/210)',
        '- keep standby in [#211](https://github.com/acme/tool/pull/211)',
        '- mention @alice in the guide in [#206](https://github.com/acme/tool/pull/206)',
        '',
      ].join('\n'),
    );
  });

  test('renders pinned scoped dependency entries without changing package names or duplicating authors', () => {
    const body = [
      "## What's Changed",
      '- chore(deps): bump @hookform/resolvers from 5.9.1 to 6.0.0 by @dependabot[bot] in https://github.com/acme/tool/pull/114',
      '- chore(deps): bump @hookform/resolvers from 6.0.2 to 7.0.3 by @dependabot[bot] in https://github.com/acme/tool/pull/123',
      '- chore(deps-dev): bump @testing-library/jest-dom from 7.0.1 to 8.0.0 by @dependabot[bot] in https://github.com/acme/tool/pull/129',
    ].join('\n');

    expect(render(body)).toBe(
      [
        '## [v1.2.0] - 2026-12-04',
        '',
        '### Chore',
        '',
        '- bump @hookform/resolvers from 5.9.1 to 6.0.0 by @dependabot[bot] in [#114](https://github.com/acme/tool/pull/114)',
        '- bump @hookform/resolvers from 6.0.2 to 7.0.3 by @dependabot[bot] in [#123](https://github.com/acme/tool/pull/123)',
        '- bump @testing-library/jest-dom from 7.0.1 to 8.0.0 by @dependabot[bot] in [#129](https://github.com/acme/tool/pull/129)',
        '',
      ].join('\n'),
    );
  });

  test("renders sections written above What's Changed before the categories", () => {
    const body = [
      '## Highlights',
      'Faster startup.',
      '',
      WHATS_CHANGED,
      FULL_CHANGELOG,
    ];
    expect(render(body.join('\n'))).toBe(expected(HIGHLIGHTS, ADDED));
  });

  test("keeps sections written below What's Changed after the categories", () => {
    const body = [
      WHATS_CHANGED,
      '## Upgrade notes',
      'Run the migration.',
      '',
      FULL_CHANGELOG,
    ];
    expect(render(body.join('\n'))).toBe(expected(ADDED, UPGRADE_NOTES));
  });

  test("splits sections written on both sides of What's Changed", () => {
    const body = [
      '## Highlights',
      'Faster startup.',
      '',
      WHATS_CHANGED,
      '## Upgrade notes',
      'Run the migration.',
      '',
      FULL_CHANGELOG,
    ];
    expect(render(body.join('\n'))).toBe(
      expected(HIGHLIGHTS, ADDED, UPGRADE_NOTES),
    );
  });

  test("records the side of What's Changed each section was written on", () => {
    const parsed = parseReleaseNotes(
      [
        '## Highlights',
        'Faster startup.',
        '',
        WHATS_CHANGED,
        '## Upgrade notes',
        'Run the migration.',
      ].join('\n'),
    );
    expect(parsed.sections).toEqual([
      { heading: 'Highlights', body: 'Faster startup.', placement: 'before' },
      {
        heading: 'Upgrade notes',
        body: 'Run the migration.',
        placement: 'after',
      },
    ]);
  });

  test("keeps the current order when the notes have no What's Changed heading", () => {
    const parsed = parseReleaseNotes('## Notes\nHand-written.\n');
    expect(parsed.sections).toEqual([
      { heading: 'Notes', body: 'Hand-written.' },
    ]);

    const changes: ReleaseChange[] = [
      {
        id: 'pr:10',
        origin: { kind: 'pull-request', number: 10 },
        title: 'add audience option',
        pr: 10,
        url: 'https://github.com/acme/tool/pull/10',
      },
    ];
    const section = buildSectionFromRelease({
      version: '1.2.0',
      date: '2026-12-04',
      changes,
      assignments: { 'pr:10': 'Added' },
      sections: parsed.sections,
    });
    expect(section).toBe(
      [
        '## [v1.2.0] - 2026-12-04',
        '',
        '### Added',
        '',
        '- add audience option in [#10](https://github.com/acme/tool/pull/10)',
        '',
        '### Notes',
        '',
        'Hand-written.',
        '',
      ].join('\n'),
    );
  });
});

describe('SafePaste v0.1.0 release notes', () => {
  const body = fs.readFileSync(
    path.resolve(process.cwd(), 'tests/fixtures/safe-paste-v0.1.0-release.txt'),
    'utf8',
  );
  const sourceHeadings = body
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => `### ${line.slice('## '.length)}`);
  const changesAt = sourceHeadings.indexOf("### What's Changed");
  const title = body.split('\n').find((line) => line.startsWith('# ')) ?? '';
  const renderSafePaste = (): string =>
    buildSectionFromRelease(
      buildReleaseDraft({
        version: '0.1.0',
        date: '2026-12-02',
        releaseBody: body,
        commitList: [],
        owner: 'necoz-oss',
        repo: 'safe-paste',
      }),
    );

  test("has six authored sections before What's Changed and New Contributors after it", () => {
    expect(title).toContain('SafePaste v0.1.0');
    expect(changesAt).toBe(6);
    expect(sourceHeadings.slice(changesAt + 1)).toEqual([
      '### New Contributors',
    ]);
  });

  test('puts the title and authored overview before the categories and the contributors after them', () => {
    const section = renderSafePaste();
    const headings = section.match(/^#{2,6} .+$/gm) ?? [];
    const authored = sourceHeadings.slice(0, changesAt);

    expect(headings.slice(0, 2 + authored.length)).toEqual([
      '## [v0.1.0] - 2026-12-02',
      `### ${title.slice('# '.length)}`,
      ...authored,
    ]);
    const categories = headings.slice(2 + authored.length, -1);
    expect(categories.length).toBeGreaterThan(0);
    expect(
      categories.every((heading) =>
        SECTION_ORDER.some((category) => heading === `### ${category}`),
      ),
    ).toBe(true);
    expect(headings.at(-1)).toBe('### New Contributors');
    expect(section.trimEnd()).toMatch(
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/necoz-oss\/safe-paste\/commits\/v0\.1\.0$/,
    );
  });

  test('renders the same section every time', () => {
    expect(renderSafePaste()).toBe(renderSafePaste());
  });
});

describe('alignIntroHeadings', () => {
  test('moves the top intro heading to H3 and keeps nested levels below it', () => {
    expect(alignIntroHeadings('# Title\n\n## Part\n\nText.')).toBe(
      '### Title\n\n#### Part\n\nText.',
    );
  });

  test('lifts an intro that starts deeper than H3', () => {
    expect(alignIntroHeadings('#### Note\n\nText.')).toBe('### Note\n\nText.');
  });

  test('leaves headings inside fenced code and intros without headings alone', () => {
    expect(alignIntroHeadings('# Title\n\n```md\n# not a heading\n```')).toBe(
      '### Title\n\n```md\n# not a heading\n```',
    );
    expect(alignIntroHeadings('Just text.')).toBe('Just text.');
  });
});
