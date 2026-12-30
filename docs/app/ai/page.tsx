import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeBlock } from '@/components/code/code-block';
import { CopyButton } from '@/components/code/copy-button';
import { DocsShell } from '@/components/docs-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ACTION_VERSION,
  CLI_VERSION,
  DOCUMENTATION_VERSION,
} from '@/lib/versions';

export const metadata: Metadata = {
  title: 'AI & WHY | changelog-bot docs',
  description:
    'Configure optional AI providers and opt-in WHY extraction in changelog-bot.',
};

const releaseName = 'Unreleased';

const providers = [
  {
    name: 'OpenAI',
    identifier: 'openai',
    keyVariable: 'OPENAI_API_KEY',
    modelVariable: 'OPENAI_MODEL',
    model: 'gpt-4o-mini',
  },
  {
    name: 'Anthropic (Claude)',
    identifier: 'anthropic',
    keyVariable: 'ANTHROPIC_API_KEY',
    modelVariable: 'ANTHROPIC_MODEL',
    model: 'claude-3-5-sonnet-20240620',
  },
  {
    name: 'Google (Gemini)',
    identifier: 'gemini',
    keyVariable: 'GEMINI_API_KEY',
    modelVariable: 'GEMINI_MODEL',
    model: 'gemini-3.5-flash',
  },
  {
    name: 'xAI (Grok)',
    identifier: 'xai',
    keyVariable: 'XAI_API_KEY',
    modelVariable: 'XAI_MODEL',
    model: 'grok-4.7',
  },
].map((provider) => ({
  ...provider,
  credentialCommand: `export ${provider.keyVariable}="paste-your-api-key-here"`,
  previewCommand: [
    `pnpm dlx @nyaomaru/changelog-bot@${CLI_VERSION} \\`,
    `  --provider ${provider.identifier} \\`,
    '  --release-tag HEAD \\',
    `  --release-name ${releaseName} \\`,
    '  --dry-run',
  ].join('\n'),
}));

const whyCliExample = [
  `pnpm dlx @nyaomaru/changelog-bot@${CLI_VERSION} \\`,
  '  --provider openai \\',
  '  --release-tag HEAD \\',
  `  --release-name ${releaseName} \\`,
  '  --why \\',
  '  --why-confidence medium \\',
  '  --dry-run',
].join('\n');

const whyActionExample = [
  `- uses: necoz-oss/changelog-bot@v${ACTION_VERSION}`,
  '  with:',
  `    npm-version: ${CLI_VERSION}`,
  '    provider: openai',
  '    why: "true"',
  '    why-confidence: medium',
  '  env:',
  '    OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}',
].join('\n');

const jevCredentialCommand =
  'export TYPESAFE_API_KEY="paste-your-typesafe-api-key-here"';

const jevExample = [
  `pnpm dlx @nyaomaru/changelog-bot@${CLI_VERSION} \\`,
  '  --why --why-engine jev \\',
  '  --release-tag HEAD \\',
  `  --release-name ${releaseName} \\`,
  '  --dry-run',
].join('\n');

const actionWorkflow = [
  'name: Update changelog',
  'on:',
  '  release:',
  '    types: [published]',
  'permissions:',
  '  contents: write',
  '  pull-requests: write',
  'jobs:',
  '  changelog:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '        with:',
  '          fetch-depth: 0',
  `      - uses: necoz-oss/changelog-bot@v${ACTION_VERSION}`,
  '        with:',
  `          npm-version: ${CLI_VERSION}`,
  '          release-tag: ${{ github.event.release.tag_name }}',
  '          release-name: ${{ github.event.release.tag_name }}',
  '          provider: openai',
  '          why: "true"',
  '          why-confidence: medium',
  '        env:',
  '          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
  '          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}',
].join('\n');

function ProviderCard({
  name,
  identifier,
  keyVariable,
  modelVariable,
  model,
  credentialCommand,
  previewCommand,
}: (typeof providers)[number]) {
  return (
    <Card className='ai-provider-card'>
      <CardHeader className='ai-provider-header'>
        <CardTitle className='ai-provider-title'>{name}</CardTitle>
      </CardHeader>
      <CardContent className='ai-provider-content'>
        <p>
          Provider <code>{identifier}</code>. Set the required{' '}
          <code>{keyVariable}</code> key before using AI enrichment.
        </p>
        <p>
          Optional model override: <code>{modelVariable}</code>. The{' '}
          {DOCUMENTATION_VERSION} default is <code>{model}</code>.
        </p>
        <div className='ai-provider-examples'>
          <CodeExample
            title='Set provider key'
            code={credentialCommand}
            language='bash'
            ariaLabel={`Copy ${name} API key setup`}
          />
          <CodeExample
            title='Run AI preview'
            code={previewCommand}
            language='bash'
            ariaLabel={`Copy ${name} preview command`}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function CodeExample({
  title,
  code,
  language,
  ariaLabel,
}: {
  title: string;
  code: string;
  language: string;
  ariaLabel: string;
}) {
  return (
    <Card className='ai-code-card'>
      <CardHeader className='code-card-header'>
        <CardTitle className='code-card-title'>{title}</CardTitle>
      </CardHeader>
      <CardContent className='ai-workflow-content'>
        <div className='code-tabs-frame flex w-full overflow-hidden border-t text-sm'>
          <CodeBlock
            code={code}
            language={language}
            className='ai-workflow-block min-w-0 flex-1 border-0 rounded-none'
          />
          <div className='code-tabs-actions flex w-16 shrink-0 items-start justify-end p-2'>
            <CopyButton text={code} aria-label={ariaLabel} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AiPage() {
  return (
    <DocsShell currentPage='ai'>
      <header className='ai-page-header'>
        <h2>AI &amp; WHY</h2>
        <p className='section-description'>
          Generate release entries without an AI service, then add optional
          enrichment where it helps.
        </p>
      </header>

      <section className='ai-section' aria-labelledby='ai-optional-title'>
        <div className='section-heading'>
          <h2 id='ai-optional-title'>AI is optional</h2>
        </div>
        <p className='section-description'>
          changelog-bot can build release entries from Git history and release
          notes without an AI credential. A provider can help classify changes
          and refine changelog prose. If no provider key is available, the bot
          uses release notes when possible or deterministic heuristics; provider
          errors fall back by default.
        </p>
        <ul className='ai-list'>
          <li>
            Use <code>--no-ai</code> to skip provider calls, including WHY
            extraction.
          </li>
          <li>
            Use <code>--require-provider</code> to fail when the selected
            provider key is missing, or <code>--fail-on-llm-error</code> to fail
            on provider errors instead of falling back.
          </li>
        </ul>
      </section>

      <section className='ai-section' aria-labelledby='providers-title'>
        <div className='section-heading'>
          <h2 id='providers-title'>Supported AI providers</h2>
        </div>
        <p className='section-description'>
          Set the required provider key in its own step, then copy and run the
          separate preview command. Model overrides are optional; the{' '}
          {DOCUMENTATION_VERSION} defaults are shown in each card.
        </p>
        <div className='ai-provider-grid'>
          {providers.map((provider) => (
            <ProviderCard key={provider.identifier} {...provider} />
          ))}
        </div>
      </section>

      <section className='ai-section' aria-labelledby='why-title'>
        <div className='section-heading'>
          <h2 id='why-title'>WHY extraction</h2>
        </div>
        <p className='section-description'>
          A changelog item says <strong>what</strong> changed. An optional WHY
          note adds a short, evidence-based reason from the pull request or a
          linked issue. This example is from the project&apos;s published v0.6.0
          changelog:
        </p>
        <Card className='ai-example-card'>
          <CardHeader className='ai-example-header'>
            <CardTitle className='ai-example-title'>
              Real changelog example
            </CardTitle>
          </CardHeader>
          <CardContent className='ai-example-content'>
            <CodeBlock
              code={[
                '- add opt-in WHY extraction by @nyaomaru in [#138](https://github.com/nyaomaru/changelog-bot/pull/138)',
                '  - Why: Make release notes clearer by explaining why the change was needed.',
              ].join('\n')}
              language='markdown'
              className='ai-workflow-block'
            />
            <p>
              The first line is the change. The indented note gives the stated
              reason; it is added only when supported by clear evidence.
            </p>
          </CardContent>
        </Card>
        <p className='ai-note'>
          WHY is disabled by default and is available for Added, Changed, Fixed,
          and Breaking Changes entries. Enable it from the CLI or Action:
        </p>
        <div className='ai-example-grid'>
          <CodeExample
            title='CLI'
            code={whyCliExample}
            language='bash'
            ariaLabel='Copy CLI WHY example'
          />
          <CodeExample
            title='GitHub Action step'
            code={whyActionExample}
            language='yaml'
            ariaLabel='Copy GitHub Action WHY example'
          />
        </div>
      </section>

      <section className='ai-section' aria-labelledby='why-engines-title'>
        <div className='section-heading'>
          <h2 id='why-engines-title'>WHY engines</h2>
        </div>
        <div className='ai-example-grid'>
          <Card className='ai-example-card'>
            <CardHeader className='ai-example-header'>
              <CardTitle className='ai-example-title'>LLM</CardTitle>
            </CardHeader>
            <CardContent className='ai-example-content'>
              <p>
                The default, stable WHY engine. It uses the selected provider (
                <code>--provider</code>) to extract a concise reason from
                trusted PR and issue evidence.
              </p>
              <p>
                Choose it explicitly with <code>--why-engine llm</code>, or
                configure <code>whyEngine: &quot;llm&quot;</code>.
              </p>
            </CardContent>
          </Card>
          <Card className='ai-example-card'>
            <CardHeader className='ai-example-header'>
              <CardTitle className='ai-example-title'>
                Jev · experimental
              </CardTitle>
            </CardHeader>
            <CardContent className='ai-example-content'>
              <p>
                Jev is a separate WHY engine, not a general changelog provider.
                It selects explicit, relevant rationale from existing PR text
                instead of generating new prose. Its thresholds and integration
                may change.
              </p>
              <p>
                It requires <code>TYPESAFE_API_KEY</code>. The normal
                <code> --provider </code> can still be used for changelog
                generation.
              </p>
            </CardContent>
          </Card>
        </div>
        <p className='ai-note'>
          Jev needs <code>TYPESAFE_API_KEY</code>. A provider key is optional
          for changelog enrichment; set one when you want that service to run
          alongside Jev.
        </p>
        <div className='ai-example-grid'>
          <CodeExample
            title='Set Jev API key'
            code={jevCredentialCommand}
            language='bash'
            ariaLabel='Copy Jev API key setup'
          />
          <CodeExample
            title='Preview with Jev'
            code={jevExample}
            language='bash'
            ariaLabel='Copy Jev preview command'
          />
        </div>
      </section>

      <section className='ai-section' aria-labelledby='action-title'>
        <div className='section-heading'>
          <h2 id='action-title'>GitHub Actions integration</h2>
        </div>
        <p className='section-description'>
          Store the provider key in repository Actions secrets, then map it to
          the Action&apos;s environment. The workflow below generates a WHY
          enriched changelog PR when a release is published.
        </p>
        <Card className='ai-workflow-card'>
          <CardHeader className='code-card-header'>
            <CardTitle className='code-card-title'>
              .github/workflows/changelog.yml
            </CardTitle>
          </CardHeader>
          <CardContent className='ai-workflow-content'>
            <div className='code-tabs-frame flex w-full overflow-hidden border-t text-sm'>
              <CodeBlock
                code={actionWorkflow}
                language='yaml'
                className='ai-workflow-block min-w-0 flex-1 border-0 rounded-none'
              />
              <div className='code-tabs-actions flex w-16 shrink-0 items-start justify-end p-2'>
                <CopyButton
                  text={actionWorkflow}
                  aria-label='Copy AI and WHY GitHub workflow'
                />
              </div>
            </div>
          </CardContent>
        </Card>
        <p className='ai-note'>
          Add <code>OPENAI_API_KEY</code> under repository Settings → Secrets
          and variables → Actions. Do not write secret values in the workflow
          file.
        </p>
      </section>

      <section className='ai-section' aria-labelledby='reliability-title'>
        <div className='section-heading'>
          <h2 id='reliability-title'>Reliability and limitations</h2>
        </div>
        <ul className='ai-list'>
          <li>
            WHY uses a minimum confidence of <code>medium</code> by default; set{' '}
            <code>--why-confidence</code> to <code>low</code>,{' '}
            <code>medium</code>, or <code>high</code> to adjust it.
          </li>
          <li>
            Notes can be omitted when evidence is missing, vague, unrelated, or
            below local trust checks. Automated and dependency update PRs are
            filtered heuristically.
          </li>
          <li>
            Provider errors skip WHY notes by default. Add{' '}
            <code>--fail-on-llm-error</code> to make provider failures fail the
            run.
          </li>
          <li>
            Validation reduces unsupported notes but cannot prove a paraphrase
            is accurate. Review generated explanations before publishing.
          </li>
        </ul>
        <p className='ai-note'>
          See the <Link href='/configuration'>Configuration reference</Link> for
          all provider, WHY, and fallback options.
        </p>
      </section>
    </DocsShell>
  );
}
