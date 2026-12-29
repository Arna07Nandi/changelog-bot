import type { ExcludedReleaseChange, ReleaseChange } from '@/types/release.js';

const AUTOMATION_AUTHORS = new Set([
  'github-actions[bot]',
]);

/**
 * Recognize the release-only PR title forms emitted by release automation.
 * @param change Canonical release change to inspect.
 * @returns True when the title and author match a known automation entry.
 */
export function isReleaseAutomationChange(change: ReleaseChange): boolean {
  if (!change.pr || !change.author || !AUTOMATION_AUTHORS.has(change.author)) {
    return false;
  }

  const title = (change.rawTitle ?? change.title).trim();
  return (
    /^docs\(changelog\):\s*v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/i.test(title) ||
    /^release:\s*v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/i.test(title)
  );
}

/**
 * Exclude release bookkeeping while recording it in the source ledger.
 * @param changes Release changes to filter.
 * @param excludedChanges Collector for changes omitted by this policy.
 * @returns Changes that do not match the release automation policy.
 */
export function excludeReleaseAutomationChanges(
  changes: ReleaseChange[],
  excludedChanges: ExcludedReleaseChange[],
): ReleaseChange[] {
  return changes.filter((change) => {
    if (!isReleaseAutomationChange(change)) return true;
    excludedChanges.push({
      change,
      reason: 'release-automation',
      detail: `release-automation:pr:${change.pr}`,
    });
    return false;
  });
}
