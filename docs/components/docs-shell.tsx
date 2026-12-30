'use client';

import { useState, type ReactNode } from 'react';
import { SiteHeader } from '@/components/navigation/site-header';
import { Sidebar } from '@/components/navigation/sidebar';
import { PageNavigation } from '@/components/navigation/page-navigation';

type DocsShellProps = {
  children: ReactNode;
  currentPage:
    'home' | 'introduction' | 'setup' | 'usage' | 'ai' | 'configuration';
};

export function DocsShell({ children, currentPage }: DocsShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className='site-frame'>
      <SiteHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <div className='page-layout'>
        <Sidebar
          open={sidebarOpen}
          currentPage={currentPage}
          onNavigate={() => setSidebarOpen(false)}
        />

        {sidebarOpen && (
          <button
            className='scrim'
            aria-label='Close navigation'
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <main
          className='main-content'
          id={currentPage === 'home' ? 'home' : undefined}
        >
          {children}
          <PageNavigation currentPage={currentPage} />
          <footer className='page-footer'>
            <a href='https://github.com/necoz-oss'>💚 by Necoz</a>
            <a href='https://github.com/necoz-oss/changelog-bot'>GitHub ↗</a>
          </footer>
        </main>
      </div>
    </div>
  );
}
