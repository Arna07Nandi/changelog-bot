import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';

type DocumentationPage =
  'introduction' | 'setup' | 'usage' | 'ai' | 'configuration';

type PageNavigationProps = {
  currentPage: 'home' | DocumentationPage;
};

const pages: {
  id: DocumentationPage;
  href: string;
  label: string;
  description: string;
}[] = [
  {
    id: 'introduction',
    href: '/introduction',
    label: 'Introduction',
    description: 'Why a maintained changelog matters.',
  },
  {
    id: 'setup',
    href: '/setup',
    label: 'Setup',
    description: 'Choose a CLI or GitHub integration.',
  },
  {
    id: 'usage',
    href: '/usage',
    label: 'Usage',
    description: 'Preview, generate, and verify changes.',
  },
  {
    id: 'ai',
    href: '/ai',
    label: 'AI & WHY',
    description: 'Explore optional AI and WHY enrichment.',
  },
  {
    id: 'configuration',
    href: '/configuration',
    label: 'Configuration',
    description: 'Look up supported options and defaults.',
  },
];

function PageLinkCard({
  page,
  direction,
}: {
  page: (typeof pages)[number];
  direction: 'previous' | 'next';
}) {
  const title =
    direction === 'next' ? `Next: ${page.label}` : `Back: ${page.label}`;

  return (
    <Link
      href={page.href}
      className={`docs-page-link docs-page-link-${direction}`}
      aria-label={title}
    >
      <Card className='docs-page-link-card'>
        <CardHeader className='docs-page-link-header'>
          <div className='docs-page-link-heading'>
            <CardTitle className='docs-page-link-title'>{title}</CardTitle>
            <span className='docs-page-link-underline' aria-hidden='true' />
          </div>
          <p className='docs-page-link-description'>{page.description}</p>
        </CardHeader>
      </Card>
    </Link>
  );
}

export function PageNavigation({ currentPage }: PageNavigationProps) {
  const currentIndex = pages.findIndex((page) => page.id === currentPage);
  if (currentIndex < 0) return null;

  const previous = pages[currentIndex - 1];
  const next = pages[currentIndex + 1];

  return (
    <nav
      className='docs-page-navigation'
      aria-label='Documentation page navigation'
    >
      <div className='docs-page-navigation-grid'>
        {previous && <PageLinkCard page={previous} direction='previous' />}
        {next && <PageLinkCard page={next} direction='next' />}
      </div>
    </nav>
  );
}
