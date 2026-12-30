import { describe, expect, jest, test } from '@jest/globals';
import type { fetchPRInfo as FetchPRInfo } from '@/lib/github.js';
import type { fetchPRDetails as FetchPRDetails } from '@/lib/github.js';
import type { EditorialOutput } from '@/schema/editorial.js';
import type { BuildChangelogLlmOutputParams } from '@/types/changelog-output.js';
import type { CommitLite } from '@/types/commit.js';
import type { PullRef } from '@/types/github.js';
import type { LLMInput } from '@/types/llm.js';
import type { Provider } from '@/types/provider.js';

const fetchPRInfo = jest.fn<FetchPRInfo>();
await jest.unstable_mockModule('@/lib/github.js', () => ({ fetchPRInfo }));

const { buildChangelogLlmOutput } = await import('@/utils/llm-output.js');
const { runWhyExtraction } = await import('@/lib/why-extraction.js');

function makeProvider(
  classifyChanges: Provider['classifyChanges'] = jest.fn(async (changes) => ({
    assignments: Object.fromEntries(changes.map(({ id }) => [id, 'Fixed'])),
    diagnostics: [],
  })),
): Provider {
  return {
    name: 'openai',
    modelName: 'mock-model',
    supports: {
      jsonMode: true,
      streaming: false,
      reasoning: false,
      maxOutputTokens: 1000,
    },
    generate: jest.fn(async (): Promise<EditorialOutput> => {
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

function makeModelProvider(modelInputs: LLMInput[]): Provider {
  const provider = makeProvider();
  provider.generate = jest.fn(
    async (input: LLMInput): Promise<EditorialOutput> => {
      modelInputs.push(input);
      return { changes: {} };
    },
  );
  return provider;
}

function buildParams(
  overrides: Partial<BuildChangelogLlmOutputParams> = {},
): BuildChangelogLlmOutputParams {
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

function addPrEvidence(
  params: BuildChangelogLlmOutputParams,
  number: number,
  title: string,
  commits: CommitLite[],
  filesBySha: Record<string, string[]>,
  author?: string,
): void {
  params.pullRequestsBySha = Object.fromEntries(
    commits.map((commit) => [
      commit.sha,
      [{ number, title, ...(author ? { author } : {}) } satisfies PullRef],
    ]),
  );
  params.changedFilesBySha = filesBySha;
  params.commitList = commits;
}

const pr599Title = 'docs(changelog): 1.18.1';
const pr674Title = 'Release: 1.18.2';

describe('release automation filtering through changelog generation', () => {
  test('removes excluded automation from all model fields and preserves release context', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const modelInputs: LLMInput[] = [];
    const provider = makeModelProvider(modelInputs);
    const releaseBody = [
      'This release includes a hand-written overview.',
      '',
      "## What's Changed",
      `- ${pr599Title} in #599 by @github-actions[bot]`,
      '- Add useful feature in #700 by @alice',
      '- Update dependency in #701 by @dependabot[bot]',
      '- Refresh generated clients in #702 by @renovate[bot]',
      '',
      '## Maintainer notes',
      'Keep this explanation for users.',
    ].join('\n');
    const params = buildParams({
      releaseBody,
      customInstructions: 'Use concise wording.',
      provider,
      commitList: [
        { sha: 'automation-599', subject: 'docs(changelog): 1.18.1' },
        { sha: 'feature-700', subject: 'feat: add useful feature' },
        { sha: 'dependabot-701', subject: 'chore(deps): update package' },
        {
          sha: 'renovate-702',
          subject: 'chore(deps): refresh generated clients',
        },
      ],
      prs: [
        `- ${pr599Title} (#599)`,
        '- Add useful feature (#700)',
        '- Update dependency (#701)',
        '- Refresh generated clients (#702)',
      ].join('\n'),
      prMapBySha: {
        'automation-599': [599],
        'feature-700': [700],
        'dependabot-701': [701],
        'renovate-702': [702],
      },
      pullRequestsBySha: {
        'automation-599': [
          { number: 599, title: pr599Title, author: 'github-actions[bot]' },
        ],
        'feature-700': [
          { number: 700, title: 'feat: add useful feature', author: 'alice' },
        ],
        'dependabot-701': [
          {
            number: 701,
            title: 'chore(deps): update package',
            author: 'dependabot[bot]',
          },
        ],
        'renovate-702': [
          {
            number: 702,
            title: 'chore(deps): refresh generated clients',
            author: 'renovate[bot]',
          },
        ],
      },
      changedFilesBySha: {
        'automation-599': ['CHANGELOG.md'],
        'feature-700': ['src/feature.ts'],
        'dependabot-701': ['package.json', 'pnpm-lock.yaml'],
        'renovate-702': ['package.json', 'pnpm-lock.yaml'],
      },
    });

    const result = await buildChangelogLlmOutput(params);

    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(modelInputs[0].gitLog).not.toContain('docs(changelog): 1.18.1');
    expect(modelInputs[0].mergedPRs).not.toContain('#599');
    expect(modelInputs[0].releaseBody).not.toContain('docs(changelog): 1.18.1');
    expect(modelInputs[0].releaseBody).toContain(
      'This release includes a hand-written overview.',
    );
    expect(modelInputs[0].releaseBody).toContain(
      'Keep this explanation for users.',
    );
    expect(modelInputs[0].changes?.map(({ id }) => id)).toEqual([
      'pr:700',
      'pr:701',
      'pr:702',
    ]);
    expect(modelInputs[0].gitLog).toContain('update package');
    expect(modelInputs[0].mergedPRs).toContain('#701');
    expect(modelInputs[0].mergedPRs).toContain('#702');
    expect(result.draft.sourceChanges).toHaveLength(4);
    expect(result.draft.excludedChanges).toMatchObject([
      { reason: 'release-automation', change: { id: 'pr:599' } },
    ]);
    expect(result.llm.new_section_markdown).toContain('Add useful feature');
    expect(result.llm.new_section_markdown).not.toContain('1.18.1');
    expect(result.llm.new_section_markdown).toContain('Update dependency');
    expect(result.llm.new_section_markdown).toContain('generated clients');

    const fetchedWhyPrs: number[] = [];
    const fetchPRDetails = jest.fn<FetchPRDetails>();
    fetchPRDetails.mockImplementation(async (_owner, _repo, prNumber) => {
      fetchedWhyPrs.push(prNumber);
      return {
        status: 'success',
        data: {
          number: prNumber,
          title: `PR ${prNumber}`,
          body: 'This change improves the project for its users.',
        },
      };
    });
    await runWhyExtraction({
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
      fetchPRDetails,
    });
    expect(fetchedWhyPrs).not.toContain(599);
    expect(
      provider.extractWhyNotes.mock.calls.flatMap(([input]) =>
        input.items.map(({ changeId }) => changeId),
      ),
    ).not.toContain('pr:599');
  });

  test('keeps automation in every model input field when explicitly included', async () => {
    fetchPRInfo.mockResolvedValue({
      status: 'success',
      data: { number: 599, author: 'github-actions[bot]' },
    });
    const modelInputs: LLMInput[] = [];
    const provider = makeModelProvider(modelInputs);
    const params = buildParams({
      releaseBody: `Manual overview.\n\n## What's Changed\n- ${pr599Title} in #599 by @github-actions[bot]`,
      customInstructions: 'Use concise wording.',
      includeReleaseAutomation: true,
      provider,
      commitList: [{ sha: 'automation-599', subject: pr599Title }],
      prs: `- ${pr599Title} (#599)`,
      prMapBySha: { 'automation-599': [599] },
      pullRequestsBySha: {
        'automation-599': [
          { number: 599, title: pr599Title, author: 'github-actions[bot]' },
        ],
      },
      changedFilesBySha: { 'automation-599': ['CHANGELOG.md'] },
    });

    const result = await buildChangelogLlmOutput(params);

    expect(modelInputs[0].releaseBody).toContain(pr599Title);
    expect(modelInputs[0].gitLog).toContain(pr599Title);
    expect(modelInputs[0].mergedPRs).toContain('#599');
    expect(modelInputs[0].changes?.map(({ id }) => id)).toContain('pr:599');
    expect(result.draft.excludedChanges).toEqual([]);
    expect(result.llm.new_section_markdown).toContain('1.18.1');
  });

  test('filters title-mapped release notes by their stable source identity', async () => {
    const modelInputs: LLMInput[] = [];
    const provider = makeModelProvider(modelInputs);
    const params = buildParams({
      releaseBody: `A manual introduction.\n\n## What's Changed\n- ${pr599Title} by @github-actions[bot]\n- ${pr599Title} by @github-actions[bot]\n- Add useful feature in #700 by @alice`,
      customInstructions: 'Use concise wording.',
      titleToPr: { [pr599Title.toLowerCase()]: 599 },
      provider,
      commitList: [
        { sha: 'automation-599', subject: pr599Title },
        { sha: 'feature-700', subject: 'feat: add useful feature' },
      ],
      prs: `- ${pr599Title} (#599)\n- Add useful feature (#700)`,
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

    expect(modelInputs[0].releaseBody).toContain('A manual introduction.');
    expect(modelInputs[0].releaseBody).not.toContain(pr599Title);
    expect(result.draft.sourceChanges[0].id).toBe('release-note:0');
    expect(result.draft.excludedChanges).toEqual(
      expect.arrayContaining([
        {
          reason: 'release-automation',
          change: expect.objectContaining({ id: 'release-note:0' }),
          detail: 'release-automation:pr:599',
        },
      ]),
    );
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

  test('keeps output identical across successful, partial, and rate-limited PR metadata', async () => {
    const outputs: string[] = [];
    for (const mappedPrNumbers of [[131, 132, 91], [131, 91], []]) {
      const releaseNotes = [
        'Release: 1.3.0 by @github-actions[bot] in #131',
        'Release: 1.4.0 by @github-actions[bot] in #132',
        'docs(changelog): v1.3.0 by @github-actions[bot] in #91',
      ].join('\n- ');
      const commits: CommitLite[] = [
        { sha: 'release-131', subject: 'Release: 1.3.0' },
        { sha: 'release-132', subject: 'Release: 1.4.0' },
        { sha: 'changelog-91', subject: 'docs(changelog): v1.3.0' },
      ];
      const prNumbers = [131, 132, 91];
      const pullRequestsBySha = Object.fromEntries(
        commits.flatMap((commit, index) => {
          const pr = prNumbers[index];
          return mappedPrNumbers.includes(pr)
            ? [[commit.sha, [{ number: pr, title: `Release: 1.${index + 3}.0` }]]]
            : [];
        }),
      );
      const params = buildParams({
        version: '1.4.0',
        releaseBody: `## What's Changed\n- ${releaseNotes}`,
        commitList: commits,
        pullRequestsBySha,
        changedFilesBySha: {
          'release-131': ['package.json', 'pnpm-lock.yaml'],
          'release-132': ['package.json', 'pnpm-lock.yaml'],
          'changelog-91': ['CHANGELOG.md'],
        },
      });

      const result = await buildChangelogLlmOutput(params);

      expect(result.draft.changes).toEqual([]);
      expect(
        result.draft.excludedChanges
          .filter(({ reason }) => reason === 'release-automation')
          .map(({ change }) => change.pr),
      ).toEqual([131, 132, 91]);
      outputs.push(result.llm.new_section_markdown);
    }
    expect(outputs[1]).toBe(outputs[0]);
    expect(outputs[2]).toBe(outputs[0]);
  });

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
