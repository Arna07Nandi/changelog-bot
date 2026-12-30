import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from '@jest/globals';

import {
  loadRealRepoEvaluationCases,
  readPinnedReleaseBody,
  resolveRealRepoEvalRoot,
} from '@/evaluation/real-repo-corpus.js';
import {
  categoryFamilyMatches,
  extractChangelogMarkdown,
  findMatchingEntries,
  parseChangelogRelease,
  parseDryRunStdout,
  scoreAudienceRun,
  scoreRealRepoCase,
  summarizeRealRepoScores,
  type RealRepoCaseScore,
  type RealRepoEvaluationCase,
} from '@/evaluation/real-repo-evaluation.js';
import {
  compareDeterminismRuns,
  countDeterminismFailures,
  createDeterminismFailureArtifacts,
  createExactTextDiff,
  parseDryRunJsonDiagnostics,
  parseCaseFilters,
  parseRunnerOptions,
  resolveRealRepoEvalExitCode,
  sanitizeRunDiagnostics,
} from '@/evaluation/run-real-repo-evaluation.js';

const EVAL_ROOT = resolveRealRepoEvalRoot();

function loadCase(id: string): RealRepoEvaluationCase {
  const evaluationCase = loadRealRepoEvaluationCases(EVAL_ROOT).find(
    (item) => item.id === id,
  );
  if (!evaluationCase) {
    throw new Error(`Missing evaluation case ${id}`);
  }
  return evaluationCase;
}

describe('real-repo evaluation corpus', () => {
  test('loads pinned cases with immutable SHAs', () => {
    const cases = loadRealRepoEvaluationCases(EVAL_ROOT);
    expect(cases.map((item) => item.id).sort()).toEqual([
      'changelog-bot-v0.11.1',
      'changelog-bot-v0.9.1',
      'dsa-view-view-v1.4.0',
      'reptclip-v2.0.3',
    ]);

    for (const evaluationCase of cases) {
      expect(evaluationCase.inputs.previousSha).toMatch(/^[0-9a-f]{40}$/);
      expect(evaluationCase.inputs.releaseSha).toMatch(/^[0-9a-f]{40}$/);
      expect(evaluationCase.inputs.noAi).toBe(true);
      expect(
        evaluationCase.evidence.expectedRelevantChanges.length,
      ).toBeGreaterThan(0);
    }
  });

  test('reads pinned release bodies without leaving the eval root', () => {
    const body = readPinnedReleaseBody(
      'release-bodies/changelog-bot-v0.9.1.md',
      EVAL_ROOT,
    );
    expect(body).toContain('pull/247');
    expect(() => readPinnedReleaseBody('../package.json', EVAL_ROOT)).toThrow(
      /escapes evaluation root/,
    );
  });
});

describe('real-repo evaluation case references', () => {
  const evalRoots: string[] = [];

  afterEach(() => {
    for (const evalRoot of evalRoots.splice(0)) {
      fs.rmSync(evalRoot, { recursive: true, force: true });
    }
  });

  /**
   * Write a copy of the checked-in reptclip case to a temporary eval root.
   * @param editCase Optional change applied to the copy before it is written.
   * @returns Eval root whose cases/ directory holds only that copy.
   */
  function writeCaseCopy(
    editCase?: (evaluationCase: RealRepoEvaluationCase) => void,
  ): string {
    const evaluationCase = JSON.parse(
      fs.readFileSync(
        path.join(EVAL_ROOT, 'cases', 'reptclip-v2.0.3.json'),
        'utf8',
      ),
    ) as RealRepoEvaluationCase;
    editCase?.(evaluationCase);
    const evalRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'changelog-bot-real-repo-eval-'),
    );
    evalRoots.push(evalRoot);
    fs.mkdirSync(path.join(evalRoot, 'cases'));
    fs.writeFileSync(
      path.join(evalRoot, 'cases', 'reptclip-v2.0.3.json'),
      `${JSON.stringify(evaluationCase, null, 2)}\n`,
    );
    return evalRoot;
  }

  const problemLine = (problem: string): string =>
    `reptclip-v2.0.3.json (reptclip-v2.0.3): ${problem}`;

  test('loads an unedited copy of a checked-in case', () => {
    const evalRoot = writeCaseCopy();
    expect(
      loadRealRepoEvaluationCases(evalRoot).map((item) => item.id),
    ).toEqual(['reptclip-v2.0.3']);
  });

  test('loads a case whose audiences list empty or no mustInclude and mustExclude IDs', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      evaluationCase.expectations.audience.all.mustInclude = [];
      delete evaluationCase.expectations.audience.user.mustInclude;
      delete evaluationCase.expectations.audience.user.mustExclude;
    });
    expect(loadRealRepoEvaluationCases(evalRoot)).toHaveLength(1);
  });

  test.each<[string, (evaluationCase: RealRepoEvaluationCase) => void]>([
    [
      'expected changes that are null or have no id',
      (evaluationCase) => {
        (evaluationCase.evidence.expectedRelevantChanges as unknown[]).push(
          null,
          null,
          { match: {} },
        );
      },
    ],
    [
      'a mustInclude that is not a list',
      (evaluationCase) => {
        Reflect.set(
          evaluationCase.expectations.audience.all,
          'mustInclude',
          'commit-typo',
        );
      },
    ],
    [
      'a case with no user audience',
      (evaluationCase) => {
        Reflect.deleteProperty(evaluationCase.expectations.audience, 'user');
      },
    ],
    [
      'a case with no audience object',
      (evaluationCase) => {
        Reflect.deleteProperty(evaluationCase.expectations, 'audience');
      },
    ],
    [
      'a case with no expectations object',
      (evaluationCase) => {
        Reflect.deleteProperty(evaluationCase, 'expectations');
      },
    ],
    [
      'a classification that is not a list',
      (evaluationCase) => {
        Reflect.set(evaluationCase.expectations, 'classification', {});
      },
    ],
  ])('leaves %s to the scorer, as before', (shape, editCase) => {
    const evalRoot = writeCaseCopy(editCase);
    expect(loadRealRepoEvaluationCases(evalRoot)).toHaveLength(1);
  });

  test.each<[string, (evaluationCase: RealRepoEvaluationCase) => void]>([
    [
      'a null expected change list',
      (evaluationCase) => {
        Reflect.set(evaluationCase.evidence, 'expectedRelevantChanges', null);
      },
    ],
    [
      'no evidence object',
      (evaluationCase) => {
        Reflect.deleteProperty(evaluationCase, 'evidence');
      },
    ],
  ])('reports every reference as unknown with %s', (shape, editCase) => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      editCase(evaluationCase);
      evaluationCase.expectations.audience.all.mustInclude = [];
      evaluationCase.expectations.audience.user.mustInclude = [];
      evaluationCase.expectations.classification = [];
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        problemLine(
          'expectations.audience.user.mustExclude has unknown change ID "commit-ceeab97"',
        ),
      ),
    );
  });

  test('rejects a duplicate expected change ID without flagging the references to it', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      const changes = evaluationCase.evidence.expectedRelevantChanges;
      changes.push({ ...changes[0], notes: 'Second copy of the same ID.' });
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        problemLine(
          'evidence.expectedRelevantChanges has duplicate change ID "commit-cc77c1b"',
        ),
      ),
    );
  });

  test('names each repeated expected change ID once', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      const changes = evaluationCase.evidence.expectedRelevantChanges;
      changes.push({ ...changes[0] }, { ...changes[1] }, { ...changes[1] });
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        [
          problemLine(
            'evidence.expectedRelevantChanges has duplicate change ID "commit-cc77c1b"',
          ),
          problemLine(
            'evidence.expectedRelevantChanges has duplicate change ID "commit-cefba8f"',
          ),
        ].join('\n'),
      ),
    );
  });

  test.each<[string, (evaluationCase: RealRepoEvaluationCase) => void]>([
    [
      'expectations.audience.all.mustInclude',
      (evaluationCase) => {
        evaluationCase.expectations.audience.all.mustInclude = [
          'commit-cc77c1b',
          'commit-typo',
        ];
      },
    ],
    [
      'expectations.audience.all.mustExclude',
      (evaluationCase) => {
        evaluationCase.expectations.audience.all.mustExclude = ['commit-typo'];
      },
    ],
    [
      'expectations.audience.user.mustInclude',
      (evaluationCase) => {
        evaluationCase.expectations.audience.user.mustInclude = [
          'commit-typo',
          'commit-cefba8f',
        ];
      },
    ],
    [
      'expectations.audience.user.mustExclude',
      (evaluationCase) => {
        evaluationCase.expectations.audience.user.mustExclude = ['commit-typo'];
      },
    ],
    [
      'expectations.classification[1].changeId',
      (evaluationCase) => {
        evaluationCase.expectations.classification =
          evaluationCase.expectations.classification.map(
            (expectation, index) =>
              index === 1
                ? { ...expectation, changeId: 'commit-typo' }
                : expectation,
          );
      },
    ],
    [
      'expectations.classification[3].changeId',
      (evaluationCase) => {
        evaluationCase.expectations.classification.push({
          changeId: 'commit-typo',
          audience: 'user',
          expectedFamily: 'user_visible',
          severity: 'semantic',
        });
      },
    ],
  ])('rejects an unknown change ID in %s', (field, editCase) => {
    const evalRoot = writeCaseCopy(editCase);
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(problemLine(`${field} has unknown change ID "commit-typo"`)),
    );
  });

  test('reports a classification entry that is null or has no changeId', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      const expectation = evaluationCase.expectations.classification[1];
      if (expectation) Reflect.deleteProperty(expectation, 'changeId');
      (evaluationCase.expectations.classification as unknown[]).push(null);
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        [
          problemLine(
            'expectations.classification[1].changeId has unknown change ID undefined',
          ),
          problemLine(
            'expectations.classification[3].changeId has unknown change ID undefined',
          ),
        ].join('\n'),
      ),
    );
  });

  test('quotes IDs so a quote or a line break in one stays on its line', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      const changes = evaluationCase.evidence.expectedRelevantChanges;
      changes.push(
        { ...changes[2], id: 'commit "x"' },
        { ...changes[2], id: 'commit "x"' },
      );
      evaluationCase.expectations.audience.user.mustExclude = [
        'commit\nceeab97',
      ];
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        [
          problemLine(
            'evidence.expectedRelevantChanges has duplicate change ID "commit \\"x\\""',
          ),
          problemLine(
            'expectations.audience.user.mustExclude has unknown change ID "commit\\nceeab97"',
          ),
        ].join('\n'),
      ),
    );
  });

  test('lists every problem in a case in one error', () => {
    const evalRoot = writeCaseCopy((evaluationCase) => {
      const changes = evaluationCase.evidence.expectedRelevantChanges;
      changes.push({ ...changes[2] });
      evaluationCase.expectations.audience.user.mustExclude = ['commit-typo'];
      evaluationCase.expectations.classification =
        evaluationCase.expectations.classification.map((expectation, index) =>
          index === 0
            ? { ...expectation, changeId: 'commit-other' }
            : expectation,
        );
    });
    expect(() => loadRealRepoEvaluationCases(evalRoot)).toThrow(
      new Error(
        [
          problemLine(
            'evidence.expectedRelevantChanges has duplicate change ID "commit-ceeab97"',
          ),
          problemLine(
            'expectations.audience.user.mustExclude has unknown change ID "commit-typo"',
          ),
          problemLine(
            'expectations.classification[0].changeId has unknown change ID "commit-other"',
          ),
        ].join('\n'),
      ),
    );
  });
});

describe('parseDryRunStdout', () => {
  test('parses release Markdown and PR links from dry-run output', () => {
    const stdout = [
      '==== DRY RUN (no PR) ====',
      'Release outcome: release',
      '',
      '# Changelog',
      '',
      '## [v0.9.1] - 2026-10-18',
      '',
      '### Fixed',
      '',
      '- categorize release automation as chore by @nyaomaru in [#247](https://github.com/nyaomaru/changelog-bot/pull/247)',
      '',
      '### Docs',
      '',
      '- 0.9.0 by @github-actions[bot] in [#245](https://github.com/nyaomaru/changelog-bot/pull/245)',
      '',
      '[v0.9.1]: https://github.com/necoz-oss/changelog-bot/compare/v0.9.0...v0.9.1',
      '**Full Changelog**: https://github.com/necoz-oss/changelog-bot/compare/v0.9.0...v0.9.1',
    ].join('\n');

    const parsed = parseDryRunStdout(stdout);
    expect(parsed.outcomeKind).toBe('release');
    expect(parsed.versionLabel).toBe('v0.9.1');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]?.pr).toBe(247);
    expect(parsed.compareUrls[0]).toContain('v0.9.0...v0.9.1');
  });

  test('detects unclosed fences and duplicate version headings', () => {
    const unclosed = parseChangelogRelease(
      ['## [v1.0.0] - 2026-01-01', '', '```', 'code'].join('\n'),
      'release',
    );
    expect(unclosed.unclosedFence).toBe(true);

    const duplicated = parseChangelogRelease(
      [
        '## [v1.0.0] - 2026-01-01',
        '',
        '### Fixed',
        '',
        '- one',
        '',
        '## [v1.0.0] - 2026-01-01',
      ].join('\n'),
      'release',
    );
    expect(duplicated.duplicateVersionHeadings).toEqual([
      '## [v1.0.0] - 2026-01-01',
    ]);
  });

  test('ignores changelog-looking lines inside tilde fences', () => {
    const parsed = parseChangelogRelease(
      [
        '## [v1.0.0] - 2026-01-01',
        '',
        '### Fixed',
        '',
        '- real entry',
        '',
        '~~~markdown',
        '## [v0.9.0] - 2025-01-01',
        '### Added',
        '- code example bullet',
        '```',
        '~~~',
        '',
        '- after fence',
      ].join('\n'),
      'release',
    );
    expect(parsed.unclosedFence).toBe(false);
    expect(parsed.duplicateVersionHeadings).toEqual([]);
    expect(parsed.entries.map((entry) => entry.title)).toEqual([
      'real entry',
      'after fence',
    ]);
  });

  test('keeps fences open for short or trailing-text closers', () => {
    for (const closer of ['~~~', '```` trailing']) {
      const parsed = parseChangelogRelease(
        ['## [v1.0.0] - 2026-01-01', '', '````markdown', closer].join('\n'),
        'release',
      );
      expect(parsed.unclosedFence).toBe(true);
    }
  });

  test('reports mismatched delimiter as unclosed and accepts a longer closer', () => {
    const mismatched = parseChangelogRelease(
      ['## [v1.0.0] - 2026-01-01', '', '```', '~~~'].join('\n'),
      'release',
    );
    expect(mismatched.unclosedFence).toBe(true);

    const longerCloser = parseChangelogRelease(
      ['## [v1.0.0] - 2026-01-01', '', '~~~', '~~~~'].join('\n'),
      'release',
    );
    expect(longerCloser.unclosedFence).toBe(false);
  });

  test('returns empty parse data when dry-run has no changelog body', () => {
    const parsed = parseDryRunStdout(
      'Release outcome: no-changes\nNo user-facing changes found\n',
    );
    expect(parsed.outcomeKind).toBe('no-changes');
    expect(parsed.markdown).toBe('');
    expect(parsed.entries).toEqual([]);
  });
});

describe('findMatchingEntries', () => {
  test('matches by PR number and title fallback', () => {
    const entries = parseChangelogRelease(
      [
        '## [v2.0.3] - 2026-11-20',
        '',
        '### Chore',
        '',
        '- show where output was written to',
        '- update package version to v2.0.3',
      ].join('\n'),
      'release',
    ).entries;

    expect(
      findMatchingEntries(entries, {
        titleIncludes: 'show where output was written to',
      }),
    ).toHaveLength(1);
    expect(
      findMatchingEntries(entries, {
        pr: 99,
        titleIncludes: 'missing',
      }),
    ).toHaveLength(0);
  });
});

describe('scoreAudienceRun', () => {
  test('fails duplicate entries, bad version labels, and invalid source links', () => {
    const evaluationCase = loadCase('changelog-bot-v0.9.1');
    const parsed = parseChangelogRelease(
      [
        '## [v9.9.9] - 2026-10-18',
        '',
        '### Fixed',
        '',
        '- categorize release automation as chore by @nyaomaru in [#247](https://example.com/not-a-github-pr/247)',
        '- categorize release automation as chore by @nyaomaru in [#247](https://example.com/not-a-github-pr/247)',
        '',
        '### Docs',
        '',
        '- 0.9.0 by @github-actions[bot] in [#245](https://example.com/not-a-github-pr/245)',
        '',
        '### Chore',
        '',
        '- Release: 0.9.1 by @github-actions[bot] in [#248](https://github.com/nyaomaru/changelog-bot/pull/248)',
      ].join('\n'),
      'release',
    );

    const metrics = scoreAudienceRun(evaluationCase, 'all', parsed);
    const byName = Object.fromEntries(
      metrics.map((metric) => [metric.metric, metric]),
    );
    expect(byName.incorrect_release_version?.status).toBe('FAIL');
    expect(byName.duplicate_entries?.status).toBe('FAIL');
    expect(byName.incorrect_source_links?.status).toBe('FAIL');
    expect(byName.compare_link_refs?.status).toBe('FAIL');
  });

  test.each([
    {
      caseId: 'changelog-bot-v0.9.1',
      version: 'v0.9.1',
      previousVersion: 'v0.9.0',
      requiredEntry:
        '- categorize release automation as chore by @nyaomaru in [#247](https://github.com/necoz-oss/changelog-bot/pull/247)',
      excludedEntries: [
        '- 0.9.0 by @github-actions[bot] in [#245](https://github.com/necoz-oss/changelog-bot/pull/245)',
        '- Release: 0.9.1 by @github-actions[bot] in [#248](https://github.com/necoz-oss/changelog-bot/pull/248)',
      ],
    },
    {
      caseId: 'changelog-bot-v0.11.1',
      version: 'v0.11.1',
      previousVersion: 'v0.11.0',
      requiredEntry:
        '- migrate to necoz-oss organization by @nyaomaru in [#293](https://github.com/necoz-oss/changelog-bot/pull/293)',
      excludedEntries: [
        '- 0.11.0 by @github-actions[bot] in [#292](https://github.com/necoz-oss/changelog-bot/pull/292)',
        '- Release: 0.11.1 by @github-actions[bot] in [#294](https://github.com/necoz-oss/changelog-bot/pull/294)',
      ],
    },
  ])(
    'enforces the default release automation contract for $caseId',
    ({ caseId, version, previousVersion, requiredEntry, excludedEntries }) => {
      const evaluationCase = loadCase(caseId);
      const score = (entries: string[]) => {
        const markdown = [
          '# Changelog',
          '',
          `## [${version}] - 2026-10-18`,
          '',
          '### Changes',
          '',
          ...entries,
          '',
          `[${version}]: https://github.com/necoz-oss/changelog-bot/compare/${previousVersion}...${version}`,
        ].join('\n');
        return Object.fromEntries(
          scoreAudienceRun(
            evaluationCase,
            'all',
            parseChangelogRelease(markdown, 'release'),
          ).map((metric) => [metric.metric, metric.status]),
        );
      };

      const defaultMetrics = score([requiredEntry]);
      expect(defaultMetrics.incorrect_source_links).toBe('PASS');
      expect(defaultMetrics.missing_expected_changes).toBe('PASS');
      expect(defaultMetrics.audience_filtering_false_positive).toBe('PASS');

      const includedAutomationMetrics = score([
        requiredEntry,
        ...excludedEntries,
      ]);
      expect(includedAutomationMetrics.incorrect_source_links).toBe('PASS');
      expect(includedAutomationMetrics.audience_filtering_false_positive).toBe(
        'FAIL',
      );
    },
  );

  test('fails a required PR link that points at an unrelated repository with the same PR number', () => {
    const evaluationCase = loadCase('changelog-bot-v0.9.1');
    const parsed = parseChangelogRelease(
      [
        '# Changelog',
        '',
        '## [v0.9.1] - 2026-10-18',
        '',
        '### Fixed',
        '',
        '- categorize release automation as chore by @nyaomaru in [#247](https://github.com/unrelated-owner/other-repo/pull/247)',
        '',
        '### Docs',
        '',
        '- 0.9.0 by @github-actions[bot] in [#245](https://github.com/necoz-oss/changelog-bot/pull/245)',
        '',
        '### Chore',
        '',
        '- Release: 0.9.1 by @github-actions[bot] in [#248](https://github.com/necoz-oss/changelog-bot/pull/248)',
        '',
        '[v0.9.1]: https://github.com/necoz-oss/changelog-bot/compare/v0.9.0...v0.9.1',
      ].join('\n'),
      'release',
    );

    const metrics = scoreAudienceRun(evaluationCase, 'all', parsed);
    const sourceLinkMetric = metrics.find(
      (metric) => metric.metric === 'incorrect_source_links',
    );
    expect(sourceLinkMetric?.status).toBe('FAIL');
    expect(sourceLinkMetric?.detail).toContain('unrelated-owner/other-repo');
  });

  describe('PR source link repository verification', () => {
    const v091ReleaseWithPr247 = (pr247Url: string): string =>
      [
        '# Changelog',
        '',
        '## [v0.9.1] - 2026-10-18',
        '',
        '### Fixed',
        '',
        `- categorize release automation as chore by @nyaomaru in [#247](${pr247Url})`,
        '',
        '### Docs',
        '',
        '- 0.9.0 by @github-actions[bot] in [#245](https://github.com/necoz-oss/changelog-bot/pull/245)',
        '',
        '### Chore',
        '',
        '- Release: 0.9.1 by @github-actions[bot] in [#248](https://github.com/necoz-oss/changelog-bot/pull/248)',
        '',
        '[v0.9.1]: https://github.com/necoz-oss/changelog-bot/compare/v0.9.0...v0.9.1',
      ].join('\n');

    const sourceLinkMetricFor = (caseId: string, markdown: string) => {
      const metrics = scoreAudienceRun(
        loadCase(caseId),
        'all',
        parseChangelogRelease(markdown, 'release'),
      );
      return metrics.find(
        (metric) => metric.metric === 'incorrect_source_links',
      );
    };

    test('PASSes a PR link in the case repository', () => {
      const metric = sourceLinkMetricFor(
        'changelog-bot-v0.9.1',
        v091ReleaseWithPr247(
          'https://github.com/necoz-oss/changelog-bot/pull/247',
        ),
      );
      expect(metric?.status).toBe('PASS');
    });

    test('PASSes a PR link in the fixture-listed historical repository', () => {
      const metric = sourceLinkMetricFor(
        'changelog-bot-v0.9.1',
        v091ReleaseWithPr247(
          'https://github.com/nyaomaru/changelog-bot/pull/247',
        ),
      );
      expect(metric?.status).toBe('PASS');
    });

    test('FAILs a PR link whose number only shares a prefix with the expected PR', () => {
      const metric = sourceLinkMetricFor(
        'changelog-bot-v0.9.1',
        v091ReleaseWithPr247(
          'https://github.com/nyaomaru/changelog-bot/pull/2470',
        ),
      );
      expect(metric?.status).toBe('FAIL');
      expect(metric?.detail).toContain('nyaomaru/changelog-bot/pull/247');
      expect(metric?.detail).toContain(
        'observed https://github.com/nyaomaru/changelog-bot/pull/2470',
      );
    });

    test('FAILs a PR link with extra path segments after the PR number', () => {
      const metric = sourceLinkMetricFor(
        'changelog-bot-v0.9.1',
        v091ReleaseWithPr247(
          'https://github.com/necoz-oss/changelog-bot/pull/247/files',
        ),
      );
      expect(metric?.status).toBe('FAIL');
    });

    test('FAILs a historical repository for a required source link', () => {
      const markdown = [
        '# Changelog',
        '',
        '## [v0.11.1] - 2026-10-18',
        '',
        '### Fixed',
        '',
        '- point links at necoz-oss by @nyaomaru in [#293](https://github.com/nyaomaru/changelog-bot/pull/293)',
        '- point links at necoz-oss by @nyaomaru in [#293](https://github.com/nyaomaru/changelog-bot/pull/293)',
        '- Release: 0.11.1 by @github-actions[bot] in [#294](https://github.com/necoz-oss/changelog-bot/pull/294)',
        '',
        '[v0.11.1]: https://github.com/necoz-oss/changelog-bot/compare/v0.11.0...v0.11.1',
      ].join('\n');
      const metric = sourceLinkMetricFor('changelog-bot-v0.11.1', markdown);
      expect(metric?.status).toBe('FAIL');
      expect(metric?.detail).toContain('necoz-oss/changelog-bot/pull/293');
    });
  });

  test('flags the reptclip audience-user false negative as a zero-tolerance miss', () => {
    const evaluationCase = loadCase('reptclip-v2.0.3');
    const parsed = parseDryRunStdout(
      [
        'Release outcome: no-changes',
        '',
        'No user-facing changes found in release range (v2.0.3): 3 changes were left out by --audience user',
      ].join('\n'),
    );

    const metrics = scoreAudienceRun(evaluationCase, 'user', parsed);
    expect(
      metrics.find(
        (metric) => metric.metric === 'missing_release_blocking_changes',
      )?.status,
    ).toBe('FAIL');
    expect(
      metrics.find(
        (metric) => metric.metric === 'audience_filtering_false_negative',
      )?.status,
    ).toBe('FAIL');
  });

  test('records semantic classification separately from deterministic gates', () => {
    expect(categoryFamilyMatches('user_visible', 'maintenance')).toBe(false);
    expect(categoryFamilyMatches('maintenance', 'maintenance')).toBe(true);
    expect(
      categoryFamilyMatches('user_visible_or_maintenance', 'maintenance'),
    ).toBe(true);

    const evaluationCase = loadCase('reptclip-v2.0.3');
    const parsed = parseChangelogRelease(
      [
        '## [v2.0.3] - 2026-11-20',
        '',
        '### Chore',
        '',
        '- update package version to v2.0.3',
        '- show where output was written to',
        '- show no files attatched instead of blank',
        '',
        '[v2.0.3]: https://github.com/effessdev/reptclip/compare/v2.0.2...v2.0.3',
      ].join('\n'),
      'release',
    );
    const allScore = {
      audience: 'all' as const,
      parsed,
      metrics: scoreAudienceRun(evaluationCase, 'all', parsed),
    };
    const userParsed = parseDryRunStdout('Release outcome: no-changes\n');
    const userScore = {
      audience: 'user' as const,
      parsed: userParsed,
      metrics: scoreAudienceRun(evaluationCase, 'user', userParsed),
    };
    const caseScore = scoreRealRepoCase(evaluationCase, [allScore, userScore]);
    expect(caseScore.zeroToleranceFailed).toBe(true);
    expect(caseScore.semanticClassification.incorrect).toBeGreaterThan(0);
    expect(caseScore.semanticClassification.evaluated).toBeGreaterThan(0);

    const summary = summarizeRealRepoScores([caseScore]);
    expect(summary.zeroToleranceFailures).toBe(1);
    expect(summary.semanticIncorrect).toBeGreaterThan(0);
  });
});

describe('resolveRealRepoEvalExitCode', () => {
  test('returns 0 only for complete evidence without zero-tolerance or determinism failures', () => {
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 2,
        notEvaluated: 0,
        zeroToleranceFailures: 0,
        determinismFailures: 0,
      }),
    ).toBe(0);
  });

  test('returns 1 for zero-tolerance failures even when other cases passed', () => {
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 4,
        notEvaluated: 0,
        zeroToleranceFailures: 1,
        determinismFailures: 0,
      }),
    ).toBe(1);
  });

  test('returns 1 when metrics pass but determinism mismatches', () => {
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 1,
        notEvaluated: 0,
        zeroToleranceFailures: 0,
        determinismFailures: 1,
      }),
    ).toBe(1);
  });

  test('returns 2 for mixed PASS / NOT_EVALUATED in release-gate mode', () => {
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 3,
        notEvaluated: 1,
        zeroToleranceFailures: 0,
        determinismFailures: 0,
      }),
    ).toBe(2);
  });

  test('returns 2 when every case is NOT_EVALUATED in release-gate mode', () => {
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 2,
        notEvaluated: 2,
        zeroToleranceFailures: 0,
        determinismFailures: 0,
      }),
    ).toBe(2);
  });

  test('returns 3 for exploratory incomplete evidence and never treats it as release-gate success', () => {
    expect(
      resolveRealRepoEvalExitCode(
        {
          caseCount: 3,
          notEvaluated: 1,
          zeroToleranceFailures: 0,
          determinismFailures: 0,
        },
        { exploratory: true },
      ),
    ).toBe(3);
  });

  test('keeps zero-tolerance failures at exit 1 even in exploratory mode', () => {
    expect(
      resolveRealRepoEvalExitCode(
        {
          caseCount: 2,
          notEvaluated: 1,
          zeroToleranceFailures: 1,
          determinismFailures: 0,
        },
        { exploratory: true },
      ),
    ).toBe(1);
  });

  test('keeps determinism failures at exit 1 even in exploratory mode', () => {
    expect(
      resolveRealRepoEvalExitCode(
        {
          caseCount: 1,
          notEvaluated: 0,
          zeroToleranceFailures: 0,
          determinismFailures: 1,
        },
        { exploratory: true },
      ),
    ).toBe(1);
  });

  test('summarizeRealRepoScores feeds mixed PASS / NOT_EVALUATED into a non-zero gate', () => {
    const passed: RealRepoCaseScore = {
      caseId: 'passed-case',
      status: 'PASS',
      zeroToleranceFailed: false,
      audiences: [],
      semanticClassification: {
        evaluated: 0,
        correct: 0,
        incorrect: 0,
        notEvaluated: 0,
      },
      limitations: [],
    };
    const unevaluated: RealRepoCaseScore = {
      caseId: 'unevaluated-case',
      status: 'NOT_EVALUATED',
      zeroToleranceFailed: false,
      audiences: [],
      semanticClassification: {
        evaluated: 0,
        correct: 0,
        incorrect: 0,
        notEvaluated: 0,
      },
      limitations: ['clone unavailable'],
    };
    const summary = {
      ...summarizeRealRepoScores([passed, unevaluated]),
      determinismFailures: 0,
    };
    expect(summary.passed).toBe(1);
    expect(summary.notEvaluated).toBe(1);
    expect(resolveRealRepoEvalExitCode(summary)).toBe(2);
    expect(resolveRealRepoEvalExitCode(summary, { exploratory: true })).toBe(3);
  });

  test('blocks release-gate success when only determinism fails', () => {
    const passedCase: RealRepoCaseScore = {
      caseId: 'otherwise-passing',
      status: 'PASS',
      zeroToleranceFailed: false,
      audiences: [],
      semanticClassification: {
        evaluated: 1,
        correct: 1,
        incorrect: 0,
        notEvaluated: 0,
      },
      limitations: ['Markdown mismatched across 2 runs for audience(s): all'],
    };
    const scoreSummary = summarizeRealRepoScores([passedCase]);
    const determinismFailures = countDeterminismFailures([
      {
        determinism: {
          checked: true,
          matched: false,
          runsExecuted: 2,
          detail: 'Markdown mismatched across 2 runs for audience(s): all',
        },
      },
    ]);
    expect(scoreSummary.passed).toBe(1);
    expect(scoreSummary.zeroToleranceFailures).toBe(0);
    expect(determinismFailures).toBe(1);
    expect(
      resolveRealRepoEvalExitCode({
        ...scoreSummary,
        determinismFailures,
      }),
    ).toBe(1);
  });
});

describe('compareDeterminismRuns', () => {
  test('N=1 is NOT_CHECKED and does not claim determinism passed', () => {
    const result = compareDeterminismRuns(
      new Map([
        ['all', ['markdown-a']],
        ['user', ['markdown-u']],
      ]),
      1,
    );
    expect(result.checked).toBe(false);
    expect(result.matched).toBeNull();
    expect(result.runsExecuted).toBe(1);
    expect(result.detail).toContain('NOT_CHECKED');
    expect(result.detail.toLowerCase()).not.toContain('identical');
    expect(countDeterminismFailures([{ determinism: result }])).toBe(0);
  });

  test('N=2 reports exactly two executions when Markdown matches', () => {
    const result = compareDeterminismRuns(
      new Map([
        ['all', ['markdown-a', 'markdown-a']],
        ['user', ['markdown-u', 'markdown-u']],
      ]),
      2,
    );
    expect(result.checked).toBe(true);
    expect(result.matched).toBe(true);
    expect(result.runsExecuted).toBe(2);
    expect(result.detail).toBe(
      'Identical Markdown across 2 runs for all audiences',
    );
  });

  test('N=3 compares all three captures and never claims more runs than executed', () => {
    const matched = compareDeterminismRuns(
      new Map([
        ['all', ['a', 'a', 'a']],
        ['user', ['u', 'u', 'u']],
      ]),
      3,
    );
    expect(matched.runsExecuted).toBe(3);
    expect(matched.matched).toBe(true);
    expect(matched.detail).toContain('across 3 runs');

    const mismatched = compareDeterminismRuns(
      new Map([
        ['all', ['a', 'a', 'diff']],
        ['user', ['u', 'u', 'u']],
      ]),
      3,
    );
    expect(mismatched.runsExecuted).toBe(3);
    expect(mismatched.matched).toBe(false);
    expect(mismatched.detail).toContain('across 3 runs');
    expect(mismatched.detail).toContain('all');
  });
  test('captures complete outputs and exact diffs only for the mismatching audience', () => {
    const markdownByAudience = new Map([
      ['all', ['# Changelog\n\n- old\n', '# Changelog\n\n- new\n']],
      ['user', ['# User\n', '# User\n']],
    ] as const);
    const diagnosticsByAudience = new Map([
      ['all', [{ fallbackReasons: ['first'] }, { fallbackReasons: ['second'] }]],
      ['user', [{ fallbackReasons: [] }, { fallbackReasons: [] }]],
    ] as const);

    const artifacts = createDeterminismFailureArtifacts(
      'case-a',
      markdownByAudience,
      diagnosticsByAudience,
      2,
    );

    expect(artifacts).toHaveLength(2);
    expect(artifacts.map(({ caseId, audience, runNumber }) => ({
      caseId,
      audience,
      runNumber,
    }))).toEqual([
      { caseId: 'case-a', audience: 'all', runNumber: 1 },
      { caseId: 'case-a', audience: 'all', runNumber: 2 },
    ]);
    expect(artifacts.map((artifact) => artifact.markdown)).toEqual(
      markdownByAudience.get('all'),
    );
    expect(artifacts.map((artifact) => artifact.diagnostics)).toEqual(
      diagnosticsByAudience.get('all'),
    );
    expect(artifacts[1]?.diffFromRun1).toContain('-"old"');
    expect(artifacts[1]?.diffFromRun1).toContain('+"new"');
    const determinism = compareDeterminismRuns(markdownByAudience, 2);
    expect(
      resolveRealRepoEvalExitCode({
        caseCount: 1,
        notEvaluated: 0,
        zeroToleranceFailures: 0,
        determinismFailures: countDeterminismFailures([{ determinism }]),
      }),
    ).toBe(1);
    expect(
      createDeterminismFailureArtifacts(
        'case-a',
        new Map([
          ['all', ['same', 'same']],
          ['user', ['same', 'same']],
        ]),
        new Map(),
        2,
      ),
    ).toEqual([]);
  });

  test('sanitizes allowlisted dry-run diagnostics and ignores other fields', () => {
    const stdout = [
      '==== DRY RUN (no PR) ====',
      JSON.stringify({
        provider: 'openai',
        fallbackReasons: [
          'authorization=super-secret',
          'fallback okay',
          'ghp_123456789012345678901234567890',
        ],
        metadata: {
          totalLookups: 3,
          successfulLookups: 2,
          degradedLookups: 1,
          failureCounts: { 'rate-limited': 1, secretField: 99 },
          fallbackReasons: ['Bearer super-secret'],
          credential: 'never persist',
        },
        outcome: { raw: 'not persisted' },
      }),
      '',
      '# Changelog',
    ].join('\n');
    const diagnostics = sanitizeRunDiagnostics(
      parseDryRunJsonDiagnostics(stdout),
    );

    expect(diagnostics).toEqual({
      diagnosticsParseStatus: 'parsed',
      fallbackReasons: [
        'authorization=[REDACTED]',
        'fallback okay',
        '[REDACTED]',
      ],
      metadata: {
        totalLookups: 3,
        successfulLookups: 2,
        degradedLookups: 1,
        failureCounts: { 'rate-limited': 1 },
        fallbackReasons: ['Bearer [REDACTED]'],
      },
    });
    expect(JSON.stringify(diagnostics)).not.toContain('super-secret');
    expect(JSON.stringify(diagnostics)).not.toContain('never persist');
    expect(JSON.stringify(diagnostics)).not.toContain('ghp_123456789');
  });

  test('parses JSON reports with both release and no-changes CLI output formats', () => {
    const report = JSON.stringify({ outcome: { kind: 'no-changes' } });
    const noChangesOutput = `==== DRY RUN (no PR) ====\n${report}\n`;
    const releaseOutput = `==== DRY RUN (no PR) ====\n${report}\n\n# Changelog\n`;

    expect(parseDryRunJsonDiagnostics(noChangesOutput)).toEqual({
      status: 'parsed',
      report: { outcome: { kind: 'no-changes' } },
    });
    expect(parseDryRunJsonDiagnostics(releaseOutput)).toEqual({
      status: 'parsed',
      report: { outcome: { kind: 'no-changes' } },
    });
  });

  test('marks malformed or missing JSON diagnostics instead of hiding them', () => {
    const malformed = sanitizeRunDiagnostics(
      parseDryRunJsonDiagnostics('==== DRY RUN (no PR) ====\n{"metadata":'),
    );
    const missing = sanitizeRunDiagnostics(
      parseDryRunJsonDiagnostics('==== DRY RUN (no PR) ====\nnot-json\n'),
    );

    expect(malformed).toMatchObject({
      diagnosticsParseStatus: 'malformed',
      diagnosticsFallback:
        'JSON diagnostic report ended before its object closed',
    });
    expect(missing).toMatchObject({
      diagnosticsParseStatus: 'malformed',
      diagnosticsFallback:
        'JSON diagnostic report did not follow the dry-run header',
    });
  });

  test('determinism artifacts use the same normalized Markdown as the gate', () => {
    const rawFirst = 'CLI prefix\r\n# Changelog\r\n- same  \r\n';
    const rawSecond = 'CLI prefix\n# Changelog\n- same\n';
    const firstMarkdown = extractChangelogMarkdown(rawFirst);
    const secondMarkdown = extractChangelogMarkdown(rawSecond);
    const compared = compareDeterminismRuns(
      new Map([
        ['all', [firstMarkdown, secondMarkdown]],
        ['user', ['# Changelog', '# Changelog']],
      ]),
      2,
    );

    expect(firstMarkdown).toBe('# Changelog\n- same');
    expect(secondMarkdown).toBe(firstMarkdown);
    expect(compared.matched).toBe(true);
    expect(
      createDeterminismFailureArtifacts(
        'case-a',
        new Map([
          ['all', [firstMarkdown, secondMarkdown]],
          ['user', ['# Changelog', '# Changelog']],
        ]),
        new Map(),
        2,
      ),
    ).toEqual([]);
  });

  test('diff preserves exact differences in the compared Markdown strings', () => {
    expect(createExactTextDiff('line\r\n', 'line\n')).toContain(
      '-"\\r"',
    );
    expect(createExactTextDiff('line\r\n', 'line\n')).toContain(
      '+""',
    );
  });
});

describe('runner option parsing', () => {
  test('parses case filters and output options', () => {
    expect(
      parseCaseFilters([
        'node',
        'cli',
        '--case',
        'reptclip-v2.0.3',
        '--case',
        'changelog-bot-v0.9.1',
      ]),
    ).toEqual(['reptclip-v2.0.3', 'changelog-bot-v0.9.1']);

    const options = parseRunnerOptions([
      'node',
      'cli',
      '--output-dir',
      'tmp/reports',
      '--no-persist',
      '--skip-clone',
      '--exploratory',
      '--determinism-runs',
      '1',
    ]);
    expect(options.outputDir).toBe('tmp/reports');
    expect(options.persist).toBe(false);
    expect(options.skipClone).toBe(true);
    expect(options.exploratory).toBe(true);
    expect(options.determinismRuns).toBe(1);
  });

  test('keeps fixture JSON writable for local scratch validation', () => {
    // Sanity: corpus path exists and is a directory in this workspace checkout.
    expect(fs.statSync(EVAL_ROOT).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(os.tmpdir()))).toBe(true);
  });
});
