// @ts-nocheck
import { describe, expect, jest, test } from '@jest/globals';

const fetchPRInfo = jest.fn();
await jest.unstable_mockModule('@/lib/github.js', () => ({ fetchPRInfo }));

const { buildChangelogLlmOutput } = await import('@/utils/llm-output.js');
const { runWhyExtraction } = await import('@/lib/why-extraction.js');

function makeProvider(
  classifyChanges = jest.fn(async (changes) => ({
    assignments: Object.fromEntries(changes.map(({ id }) => [id, 'Fixed'])),
    diagnostics: [],
  })),
) {
  return {
    name: 'openai',
    modelName: 'mock-model',
    supports: {
      jsonMode: true,
      streaming: false,
      reasoning: false,
      maxOutputTokens: 1000,
    },
    generate: jest.fn(async () => {
      throw new Error('Release-note flow should not call generate');
    }),
    classifyChanges,
    extractWhyNotes: jest.fn(async ({ items }) => ({
      items: items.map((item) => ({
        changeId: item.changeId,
        why: 'test rationale',
      })),
      diagnostics: [],
    })),
  };
}

function buildParams(overrides = {}) {
  return {
    owner: 'necoz-oss',
    repo: 'is-kit',
    version: '1.18.3',
    date: '2026-12-29',
    releaseRef: 'v1.18.3',
    prevRef: 'v1.18.2',
    releaseBody: '',
    language: 'en',
    existingChangelog: '',
    commitList: [],
    prs: '',
    prMapBySha: {},
    titleToPr: {},
    pullRequestsBySha: {},
    changedFilesBySha: {},
    provider: makeProvider(),
    providerConfig: { apiKey: 'test', model: 'mock-model' },
    hasProviderKey: true,
    token: undefined,
    githubApiBase: 'https://api.github.com',
    noAi: false,
    requireProvider: false,
    failOnLlmError: false,
    ...overrides,
  };
}

function addPrEvidence(params, number, title, commits, filesBySha, author) {
  params.pullRequestsBySha = Object.fromEntries(
    commits.map((commit) => [
      commit.sha,
      [{ number, title, ...(author ? { author } : {}) }],
    ]),
  );
  params.changedFilesBySha = filesBySha;
  params.commitList = commits;
}

const pr599Title = 'docs(changelog): 1.18.1';
const pr674Title = 'Release: 1.18.2';

describe('release automation filtering through changelog generation', () => {
  test('removes excluded automation commits and PRs from model input and output', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const modelInputs = [];
    const provider = makeProvider();
    provider.generate = jest.fn(async (input) => {
      modelInputs.push(input);
      return {
        changes: Object.fromEntries(
          input.changes.map(({ id, category }) => [id, { category }]),
        ),
      };
    });
    const params = buildParams({
      releaseBody: '',
      customInstructions: 'Use concise wording.',
      provider,
      commitList: [
        { sha: 'automation-599', subject: 'docs(changelog): 1.18.1' },
        { sha: 'feature-700', subject: 'feat: add useful feature' },
      ],
      prs: '- docs(changelog): 1.18.1 (#599)\n- Add useful feature (#700)',
      prMapBySha: { 'automation-599': [599], 'feature-700': [700] },
      pullRequestsBySha: {
        'automation-599': [
          { number: 599, title: pr599Title, author: 'github-actions[bot]' },
        ],
        'feature-700': [
          { number: 700, title: 'feat: add useful feature', author: 'alice' },
        ],
      },
      changedFilesBySha: {
        'automation-599': ['CHANGELOG.md'],
        'feature-700': ['src/feature.ts'],
      },
    });

    const result = await buildChangelogLlmOutput(params);

    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(modelInputs[0].gitLog).not.toContain('docs(changelog): 1.18.1');
    expect(modelInputs[0].mergedPRs).not.toContain('#599');
    expect(modelInputs[0].changes.map(({ id }) => id)).toEqual(['pr:700']);
    expect(result.llm.new_section_markdown).toContain('add useful feature');
    expect(result.llm.new_section_markdown).not.toContain('1.18.1');
  });

  test.each([
    [599, pr599Title, 'docs(changelog): 1.18.1', 'CHANGELOG.md'],
    [674, pr674Title, 'chore(release): bump version to 1.18.2', 'package.json'],
  ])(
    'excludes release-only is-kit #%s after metadata enrichment',
    async (pr, title, subject, path) => {
      fetchPRInfo.mockResolvedValue({
        status: 'success',
        data: { number: pr, author: 'github-actions[bot]' },
      });
      const provider = makeProvider();
      const params = buildParams({
        releaseBody: `## What's Changed\n- ${title} in #${pr}`,
        provider,
      });
      addPrEvidence(params, pr, title, [{ sha: `commit-${pr}`, subject }], {
        [`commit-${pr}`]: [path],
      });

      const result = await buildChangelogLlmOutput(params);

      expect(fetchPRInfo).toHaveBeenCalledWith(
        'necoz-oss',
        'is-kit',
        pr,
        undefined,
        'https://api.github.com',
      );
      expect(provider.classifyChanges).not.toHaveBeenCalled();
      expect(result.outcome.kind).toBe('no-changes');
      expect(result.draft.changes).toEqual([]);
      expect(result.draft.excludedChanges).toMatchObject([
        {
          reason: 'release-automation',
          detail: `release-automation:pr:${pr}`,
          change: { pr },
        },
      ]);
      expect(result.llm.new_section_markdown).toBe('');
    },
  );

  test('resolves a missing PR number from title mapping before filtering', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const params = buildParams({
      releaseBody: `## What's Changed\n- ${pr599Title}`,
      titleToPr: { [pr599Title.toLowerCase()]: 599 },
    });
    addPrEvidence(
      params,
      599,
      pr599Title,
      [{ sha: 'commit-599', subject: pr599Title }],
      { 'commit-599': ['CHANGELOG.md'] },
    );

    const result = await buildChangelogLlmOutput(params);

    expect(fetchPRInfo).toHaveBeenCalledWith(
      'necoz-oss',
      'is-kit',
      599,
      undefined,
      'https://api.github.com',
    );
    expect(result.outcome.kind).toBe('no-changes');
    expect(result.draft.excludedChanges[0].change.id).toBe('release-note:0');
  });

  test('includes proven release automation when the opt-in is enabled', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const provider = makeProvider();
    const params = buildParams({
      releaseBody: `## What's Changed\n- ${pr599Title} in #599`,
      includeReleaseAutomation: true,
      provider,
    });
    addPrEvidence(
      params,
      599,
      pr599Title,
      [{ sha: 'commit-599', subject: pr599Title }],
      { 'commit-599': ['CHANGELOG.md'] },
    );

    const result = await buildChangelogLlmOutput(params);

    expect(result.draft.changes).toHaveLength(1);
    expect(result.draft.excludedChanges).toEqual([]);
    expect(provider.classifyChanges).toHaveBeenCalled();
  });

  test('filters a multi-commit automation PR before fallback expansion', async () => {
    const provider = makeProvider();
    const params = buildParams({ provider });
    addPrEvidence(
      params,
      599,
      pr599Title,
      [
        {
          sha: 'merge-599',
          subject: 'Merge pull request #599 from auto/changelog',
        },
        { sha: 'commit-599-a', subject: pr599Title },
        { sha: 'commit-599-b', subject: pr599Title },
      ],
      {
        'commit-599-a': ['CHANGELOG.md'],
        'commit-599-b': ['CHANGELOG.md'],
      },
      'github-actions[bot]',
    );

    const result = await buildChangelogLlmOutput(params);

    expect(provider.classifyChanges).not.toHaveBeenCalled();
    expect(result.outcome.kind).toBe('no-changes');
    expect(result.draft.excludedChanges).toHaveLength(3);
    expect(
      result.draft.excludedChanges.every(
        ({ reason }) => reason === 'release-automation',
      ),
    ).toBe(true);
    expect(result.draft.sourceChanges.map(({ id }) => id)).toEqual([
      'commit:merge-599',
      'commit:commit-599-a',
      'commit:commit-599-b',
    ]);
  });

  test.each([
    [
      'mixed automation PR',
      ['CHANGELOG.md', 'src/index.ts'],
      'github-actions[bot]',
    ],
    [
      'Dependabot dependency update',
      ['package.json', 'pnpm-lock.yaml'],
      'dependabot[bot]',
    ],
    [
      'Renovate dependency update',
      ['package.json', 'pnpm-lock.yaml'],
      'renovate[bot]',
    ],
  ])('retains the %s', async (_label, paths, author) => {
    const title =
      author === 'github-actions[bot]'
        ? pr599Title
        : 'chore(deps): update TypeScript';
    const subject =
      author === 'github-actions[bot]'
        ? pr599Title
        : 'chore(deps): update TypeScript';
    const provider = makeProvider();
    const params = buildParams({
      releaseBody: `## What's Changed\n- ${title} by @${author} in #700`,
      provider,
    });
    addPrEvidence(
      params,
      700,
      title,
      [{ sha: 'commit-700', subject }],
      { 'commit-700': paths },
      author,
    );

    const result = await buildChangelogLlmOutput(params);

    expect(result.draft.changes).toHaveLength(1);
    expect(provider.classifyChanges).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'pr:700' })],
      { throwOnError: true },
    );
  });

  test.each([
    [
      'missing author',
      { status: 'not-found', message: 'not found' },
      ['CHANGELOG.md'],
    ],
    [
      'missing changed-file metadata',
      { status: 'success', data: { author: 'github-actions[bot]' } },
      undefined,
    ],
  ])(
    'retains ambiguous release notes when metadata is %s',
    async (_label, lookup, paths) => {
      fetchPRInfo.mockResolvedValue(lookup);
      const provider = makeProvider();
      const params = buildParams({
        releaseBody: `## What's Changed\n- ${pr599Title} in #599`,
        provider,
      });
      addPrEvidence(
        params,
        599,
        pr599Title,
        [{ sha: 'commit-599', subject: pr599Title }],
        paths ? { 'commit-599': paths } : {},
      );

      const result = await buildChangelogLlmOutput(params);

      expect(result.draft.changes).toHaveLength(1);
      expect(provider.classifyChanges).toHaveBeenCalled();
      expect(result.llm.new_section_markdown).toContain('1.18.1');
    },
  );

  test('retains breaking changes even when title and files match a release PR', async () => {
    const provider = makeProvider();
    const params = buildParams({
      releaseBody: `## What's Changed\n- ${pr674Title} in #674`,
      provider,
    });
    addPrEvidence(
      params,
      674,
      pr674Title,
      [
        {
          sha: 'commit-674',
          subject: 'chore(release): bump version to 1.18.2',
          breaking: true,
        },
      ],
      { 'commit-674': ['package.json'] },
      'github-actions[bot]',
    );

    const result = await buildChangelogLlmOutput(params);

    expect(result.draft.changes).toHaveLength(1);
    expect(result.draft.changes[0].breaking).toBe(true);
    expect(result.draft.excludedChanges).toEqual([]);
    expect(provider.classifyChanges).toHaveBeenCalled();
  });

  test('does not send excluded entries to WHY extraction', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const provider = makeProvider();
    const params = buildParams({
      releaseBody: `## What's Changed\n- ${pr599Title} in #599`,
      provider,
    });
    addPrEvidence(
      params,
      599,
      pr599Title,
      [{ sha: 'commit-599', subject: pr599Title }],
      { 'commit-599': ['CHANGELOG.md'] },
    );
    const result = await buildChangelogLlmOutput(params);
    const whyOutput = await runWhyExtraction({
      cli: {
        why: true,
        whyEngine: 'llm',
        noAi: false,
        whyMaxPrs: 20,
        whyMaxCharsPerPr: 800,
        whyConfidence: 'medium',
        whyLabel: 'Why',
      },
      llm: result.llm,
      draft: result.draft,
      provider,
      hasProviderKey: true,
      owner: 'necoz-oss',
      repo: 'is-kit',
      githubApiBase: 'https://api.github.com',
      fetchPRDetails: jest.fn(),
      fetchIssueDetails: jest.fn(),
    });

    expect(provider.extractWhyNotes).not.toHaveBeenCalled();
    expect(whyOutput.diagnostics.targetsFound).toBe(0);
  });
});
