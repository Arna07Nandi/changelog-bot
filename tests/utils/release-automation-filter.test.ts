import { excludeReleaseAutomationChanges } from '@/utils/release-automation-filter.js';
import type { ReleaseChange } from '@/types/release.js';

const change = (
  id: string,
  title: string,
  author = 'github-actions[bot]',
): ReleaseChange => ({
  id: `pr:${id}` as ReleaseChange['id'],
  origin: { kind: 'pull-request', number: Number(id) },
  title,
  rawTitle: title,
  author,
  pr: Number(id),
});

describe('excludeReleaseAutomationChanges', () => {
  test.each([
    ['599', 'docs(changelog): 1.18.1'],
    ['674', 'Release: 1.18.2'],
  ])('excludes observed generated PR %s before enrichment', (pr, title) => {
    const excludedChanges = [];

    const retained = excludeReleaseAutomationChanges(
      [change(pr, title)],
      excludedChanges,
    );

    expect(retained).toEqual([]);
    expect(excludedChanges).toMatchObject([
      {
        reason: 'release-automation',
        detail: `release-automation:pr:${pr}`,
        change: { id: `pr:${pr}` },
      },
    ]);
  });

  test('preserves product, documentation, and dependency changes', () => {
    const changes = [
      change('701', 'docs: clarify the Quick Start'),
      change('702', 'fix: preserve runtime validation behavior'),
      change('703', 'chore(deps): update TypeScript', 'dependabot[bot]'),
      change('704', 'Release: 1.18.2', 'release-manager'),
    ];
    const excludedChanges = [];

    expect(excludeReleaseAutomationChanges(changes, excludedChanges)).toEqual(
      changes,
    );
    expect(excludedChanges).toEqual([]);
  });
});
