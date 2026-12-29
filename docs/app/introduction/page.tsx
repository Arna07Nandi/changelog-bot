import type { Metadata } from 'next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DocsShell } from '@/components/docs-shell';

export const metadata: Metadata = {
  title: 'Introduction | changelog-bot docs',
  description:
    'Learn how a maintained changelog preserves project history for people and AI tools.',
};

const benefits = [
  {
    title: 'Reduce Maintenance Cost',
    description:
      'Keep CHANGELOG.md updated across releases without repetitive manual editing.',
  },
  {
    title: 'Reduce Change Risk',
    description:
      'Make dependency updates from Dependabot and Renovate easier to spot and review.',
  },
  {
    title: 'Preserve Project Knowledge',
    description:
      'Record what changed and, when supported by evidence, why it changed.',
  },
  {
    title: 'Help AI Understand Your Project',
    description:
      'Give coding assistants historical context about changes, fixes, and decisions.',
  },
  {
    title: 'Improve Transparency',
    description:
      'Help developers, users, and contributors follow how the project evolves.',
  },
];

const projectContext = [
  {
    title: 'Source code',
    description: 'Shows how the project works in its current state.',
  },
  {
    title: 'CHANGELOG.md',
    description: 'Records how the project reached that state across releases.',
  },
];

const dependencyBenefits = [
  'Review dependency changes across releases.',
  'Find when a particular dependency was updated.',
  'Refer to recorded updates while investigating a regression.',
  'Make relevant updates easier to notice during release review.',
];

const conventionalLimits = [
  'A commit title can say what changed without explaining why.',
  'Several commits can belong to one user-facing change.',
  'Contributors may use different commit conventions.',
];

const workflowSources = ['Git history', 'Pull requests', 'Release notes'];

function ValueCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Card className='intro-value-card'>
      <CardHeader className='intro-value-card-header'>
        <CardTitle className='intro-value-card-title'>{title}</CardTitle>
      </CardHeader>
      <CardContent className='intro-value-card-content'>
        <p>{description}</p>
      </CardContent>
    </Card>
  );
}

export default function IntroductionPage() {
  return (
    <DocsShell currentPage='introduction'>
      <header className='intro-page-header'>
        <h2>Why changelog-bot?</h2>
        <p className='section-description'>
          <strong>A changelog is more than a release summary.</strong> A
          well-maintained changelog helps people and AI understand how a project
          evolves over time.
        </p>
      </header>

      <section
        className='intro-section'
        aria-labelledby='changelog-matters-title'
      >
        <div className='section-heading'>
          <h2 id='changelog-matters-title'>Why CHANGELOG.md matters</h2>
        </div>
        <div className='intro-value-grid'>
          {benefits.map((benefit) => (
            <ValueCard key={benefit.title} {...benefit} />
          ))}
        </div>
      </section>

      <section
        className='intro-section'
        aria-labelledby='dependency-history-title'
      >
        <div className='section-heading'>
          <h2 id='dependency-history-title'>Dependency change history</h2>
        </div>
        <p className='section-description'>
          Actively maintained projects may receive frequent automated updates.
          When those changes are included in a release&apos;s Git and pull
          request history, changelog-bot can group them into the release record.
        </p>
        <ul className='intro-limitations'>
          {dependencyBenefits.map((benefit) => (
            <li key={benefit}>{benefit}</li>
          ))}
        </ul>
        <p className='intro-support-note'>
          This history helps people review updates; it does not identify
          vulnerabilities, breaking changes, or compatibility risks.
        </p>
      </section>

      <section
        className='intro-section'
        aria-labelledby='project-knowledge-title'
      >
        <div className='section-heading'>
          <h2 id='project-knowledge-title'>Project knowledge in the AI era</h2>
        </div>
        <p className='section-description'>
          Source code describes the current implementation. A changelog keeps a
          record of how it evolved, which can give AI coding assistants useful
          context alongside the code. It cannot guarantee that an assistant
          understands that history correctly.
        </p>
        <div className='intro-context-grid'>
          {projectContext.map((item) => (
            <ValueCard key={item.title} {...item} />
          ))}
        </div>
        <p className='intro-support-note'>
          Optional WHY notes can preserve relevant rationale from pull request
          evidence when it is clear enough to include.
        </p>
      </section>

      <section className='intro-section' aria-labelledby='workflow-title'>
        <div className='section-heading'>
          <h2 id='workflow-title'>
            Commit messages don&apos;t always tell the whole story
          </h2>
        </div>
        <p className='section-description'>
          Conventional changelog generators depend on consistent commit
          messages, which may omit user-facing context or the reason behind a
          change.
        </p>
        <ul className='intro-limitations'>
          {conventionalLimits.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
        <p className='intro-support-note'>
          changelog-bot prepares structured release entries from Git history,
          pull requests, and release notes. Dependency updates stay visible;
          optional AI enrichment and WHY notes can add context. A pull request
          leaves the final review and merge with your team.
        </p>
        <ol className='intro-workflow' aria-label='Changelog-bot workflow'>
          <li className='intro-workflow-card intro-workflow-sources'>
            {workflowSources.join(' + ')}
          </li>
          <li className='intro-workflow-card intro-workflow-bot'>
            changelog-bot
          </li>
          <li className='intro-workflow-card'>Changelog PR</li>
          <li className='intro-workflow-card'>Human review</li>
        </ol>
        <p className='intro-workflow-note'>
          Generation is deterministic-first. AI enrichment is optional, and WHY
          notes are opt-in.
        </p>
      </section>

      <section className='intro-closing' aria-label='Summary'>
        <h2>
          Maintaining your project&apos;s history should be a natural part of
          your release workflow, not another manual task.
        </h2>
      </section>
    </DocsShell>
  );
}
