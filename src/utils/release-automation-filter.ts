import type { CommitLite } from '@/types/commit.js';
import type { PullRef } from '@/types/github.js';
import type { ExcludedReleaseChange, ReleaseChange } from '@/types/release.js';

const AUTOMATION_AUTHOR = 'github-actions[bot]';
const CHANGELOG_PR_TITLE_RE =
  /^docs\(changelog\):\s*v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/i;
const RELEASE_PR_TITLE_RE = /^release:\s*v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/i;

type AutomationKind = 'changelog' | 'version-bump';

type AutomationEvidence = {
  commits: readonly CommitLite[];
  pullRequestsBySha: Readonly<Record<string, readonly PullRef[]>>;
  changedFilesBySha?: Readonly<Record<string, readonly string[]>>;
};

type AutomationCandidate = {
  kind: AutomationKind;
  version: string;
};

/**
 * Exclude proven release-only automation changes while updating their source ledger entries.
 * @param changes Parent-level release changes to filter.
 * @param sourceChanges Immutable identities captured before release transforms.
 * @param excludedChanges Existing exclusion ledger to preserve completeness.
 * @param evidence Associated commits, PR references, and changed paths.
 * @returns Changes retained for classification and rendering.
 */
export function excludeReleaseAutomationChanges(
  changes: readonly ReleaseChange[],
  sourceChanges: readonly ReleaseChange[],
  excludedChanges: ExcludedReleaseChange[],
  evidence: AutomationEvidence,
): ReleaseChange[] {
  return changes.filter((change) => {
    const candidate = getAutomationCandidate(change);
    if (!candidate || !hasReleaseOnlyEvidence(change, candidate, evidence)) {
      return true;
    }

    const sourceChange = sourceChanges.find(
      (source) => source.id === change.id,
    );
    if (sourceChange) {
      excludedChanges.push({
        change: sourceChange,
        reason: 'release-automation',
        detail: `release-automation:pr:${change.pr}`,
      });
      return false;
    }

    const associatedSourceChanges = sourceChanges.filter(
      (source) =>
        source.origin.kind === 'commit' &&
        evidence.pullRequestsBySha[source.origin.sha]?.some(
          (pullRequest) => pullRequest.number === change.pr,
        ),
    );
    if (associatedSourceChanges.length === 0) return true;

    // WHY: Commit fallback ledgers contain source commits instead of PR items, so
    // revise their existing collapse records rather than adding a non-source PR ID.
    for (const source of associatedSourceChanges) {
      const existingExclusion = excludedChanges.find(
        (excluded) => excluded.change.id === source.id,
      );
      if (existingExclusion) {
        existingExclusion.reason = 'release-automation';
        existingExclusion.detail = `release-automation:pr:${change.pr}`;
      } else {
        excludedChanges.push({
          change: source,
          reason: 'release-automation',
          detail: `release-automation:pr:${change.pr}`,
        });
      }
    }
    return false;
  });
}

function getAutomationCandidate(
  change: ReleaseChange,
): AutomationCandidate | null {
  if (
    !change.pr ||
    change.author?.toLowerCase() !== AUTOMATION_AUTHOR ||
    change.breaking
  ) {
    return null;
  }

  const title = (change.rawTitle ?? change.title).trim();
  const changelogTitleMatch = title.match(CHANGELOG_PR_TITLE_RE);
  if (changelogTitleMatch) {
    return { kind: 'changelog', version: changelogTitleMatch[1] };
  }

  const releaseTitleMatch = title.match(RELEASE_PR_TITLE_RE);
  return releaseTitleMatch
    ? { kind: 'version-bump', version: releaseTitleMatch[1] }
    : null;
}

function hasReleaseOnlyEvidence(
  change: ReleaseChange,
  candidate: AutomationCandidate,
  evidence: AutomationEvidence,
): boolean {
  if (!change.pr) return false;
  const pullRequestNumber = change.pr;
  const associatedCommits = evidence.commits.filter((commit) =>
    evidence.pullRequestsBySha[commit.sha]?.some(
      (pullRequest) => pullRequest.number === pullRequestNumber,
    ) ||
    // WHY: Release notes already provide a trusted PR number, author, and
    // release-shaped title. Match the exact local commit subject as a fallback
    // when GitHub's commit-to-PR mapping is rate-limited.
    hasMatchingReleaseSubject(commit, candidate, pullRequestNumber),
  );
  const contentCommits = associatedCommits.filter((commit) => {
    const changedFiles = evidence.changedFilesBySha?.[commit.sha];
    return !isEmptyMergeCommit(commit, changedFiles);
  });
  if (contentCommits.length === 0) return false;

  return contentCommits.every((commit) => {
    if (commit.breaking) return false;
    const changedFiles = evidence.changedFilesBySha?.[commit.sha];
    if (
      !changedFiles?.length ||
      !hasMatchingReleaseSubject(commit, candidate, pullRequestNumber)
    ) {
      return false;
    }
    return changedFiles.every((path) =>
      isAllowedReleasePath(path, candidate.kind),
    );
  });
}

function hasMatchingReleaseSubject(
  commit: CommitLite,
  candidate: AutomationCandidate,
  pullRequestNumber: number,
): boolean {
  const escapedVersion = candidate.version.replace(
    /[.*+?^${}()|[\]\\]/g,
    '\\$&',
  );
  const releaseSubject =
    candidate.kind === 'changelog'
      ? new RegExp(`^docs\\(changelog\\):\\s*v?${escapedVersion}$`, 'i')
      : new RegExp(
          `^(?:chore\\(release\\):\\s*bump version to\\s+v?|release:\\s*v?)${escapedVersion}$`,
          'i',
        );
  const subject = commit.subject
    .trim()
    .replace(new RegExp(`\\s+\\(#${pullRequestNumber}\\)$`), '');
  return releaseSubject.test(subject);
}

function isEmptyMergeCommit(
  commit: CommitLite,
  changedFiles: readonly string[] | undefined,
): boolean {
  return (
    /^Merge pull request #\d+ from\s+/i.test(commit.subject) &&
    !changedFiles?.length
  );
}

function isAllowedReleasePath(path: string, kind: AutomationKind): boolean {
  if (kind === 'changelog') {
    return /(?:^|\/)CHANGELOG\.md$/i.test(path);
  }
  return /(?:^|\/)(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/i.test(
    path,
  );
}
