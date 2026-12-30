import { excludeReleaseAutomationChanges } from '@/utils/release-automation-filter.js';
import type { CommitLite } from '@/types/commit.js';
import type { ReleaseChange } from '@/types/release.js';

const parentChange = (
  pr: number,
  title: string,
  author = 'github-actions[bot]',
  breaking = false,
): ReleaseChange => ({
  id: `pr:${pr}`,
  origin: { kind: 'pull-request', number: pr },
  title,
  rawTitle: title,
  author,
  pr,
  ...(breaking ? { breaking: true } : {}),
});

function filterWithEvidence(
  change: ReleaseChange,
  subject: string,
  changedFiles: string[],
  sourceChanges: ReleaseChange[] = [change],
  breaking = false,
) {
  const commit: CommitLite = {
    sha: 'commit-sha',
    subject,
    ...(breaking ? { breaking: true } : {}),
  };
  const excludedChanges = [];
  const retained = excludeReleaseAutomationChanges(
    [change],
    sourceChanges,
    excludedChanges,
    {
      commits: [commit],
      pullRequestsBySha: {
        [commit.sha]: [{ number: change.pr!, title: change.rawTitle }],
      },
      changedFilesBySha: { [commit.sha]: changedFiles },
    },
  );
  return { retained, excludedChanges };
}

describe('excludeReleaseAutomationChanges', () => {
  test.each([
    [599, 'docs(changelog): 1.18.1', 'docs(changelog): 1.18.1', 'CHANGELOG.md'],
    [
      674,
      'Release: 1.18.2',
      'chore(release): bump version to 1.18.2',
      'package.json',
    ],
  ])(
    'excludes release-only is-kit PR #%s with commit and path evidence',
    (pr, title, subject, path) => {
      const change = parentChange(pr, title);
      const { retained, excludedChanges } = filterWithEvidence(
        change,
        subject,
        [path],
      );

      expect(retained).toEqual([]);
      expect(excludedChanges).toMatchObject([
        {
          reason: 'release-automation',
          detail: `release-automation:pr:${pr}`,
          change: { id: `pr:${pr}` },
        },
      ]);
    },
  );

  test('preserves mixed PRs, dependencies, and a breaking automation change', () => {
    const mixedChange = parentChange(701, 'docs(changelog): 1.18.1');
    const mixed = filterWithEvidence(mixedChange, 'docs(changelog): 1.18.1', [
      'CHANGELOG.md',
      'src/index.ts',
    ]);
    expect(mixed.retained).toEqual([mixedChange]);

    const dependencyChange = parentChange(
      702,
      'chore(deps): update TypeScript',
      'dependabot[bot]',
    );
    expect(
      filterWithEvidence(dependencyChange, 'chore(deps): update TypeScript', [
        'package.json',
        'pnpm-lock.yaml',
      ]).retained,
    ).toEqual([dependencyChange]);

    const breakingChange = parentChange(
      703,
      'Release: 1.18.2',
      'github-actions[bot]',
      true,
    );
    expect(
      filterWithEvidence(
        breakingChange,
        'chore(release): bump version to 1.18.2',
        ['package.json'],
        [breakingChange],
        true,
      ).retained,
    ).toEqual([breakingChange]);
  });

  test.each([
    ['missing associated commits', [], {}, {}],
    [
      'missing changed-file metadata',
      [{ sha: 'commit-sha', subject: 'docs(changelog): 1.18.1' }],
      { 'commit-sha': [{ number: 599, title: 'docs(changelog): 1.18.1' }] },
      {},
    ],
  ])(
    'retains ambiguous changes when there is %s',
    (_label, commits, pullRequestsBySha, changedFilesBySha) => {
      const change = parentChange(599, 'docs(changelog): 1.18.1');
      expect(
        excludeReleaseAutomationChanges([change], [change], [], {
          commits,
          pullRequestsBySha,
          changedFilesBySha,
        }).map(({ id }) => id),
      ).toEqual([change.id]);
    },
  );

  test('updates existing source commit exclusions for commit fallback', () => {
    const parent = parentChange(674, 'Release: 1.18.2');
    const sourceChange: ReleaseChange = {
      id: 'commit:commit-sha',
      origin: { kind: 'commit', sha: 'commit-sha' },
      title: 'chore(release): 1.18.2',
      rawTitle: 'chore(release): 1.18.2',
    };
    const existingExclusion = {
      change: { ...sourceChange, pr: 674 },
      reason: 'collapsed-into-pr' as const,
      detail: 'Commit commit-sha collapsed into PR #674',
    };
    const excludedChanges = [existingExclusion];

    expect(
      excludeReleaseAutomationChanges(
        [parent],
        [sourceChange],
        excludedChanges,
        {
          commits: [
            {
              sha: 'commit-sha',
              subject: 'chore(release): bump version to 1.18.2',
            },
          ],
          pullRequestsBySha: {
            'commit-sha': [{ number: 674, title: parent.rawTitle }],
          },
          changedFilesBySha: { 'commit-sha': ['package.json'] },
        },
      ),
    ).toEqual([]);
    expect(excludedChanges).toMatchObject([
      {
        change: { id: 'commit:commit-sha' },
        reason: 'release-automation',
        detail: 'release-automation:pr:674',
      },
    ]);
  });
});
