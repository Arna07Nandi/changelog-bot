'use client';

import Link from 'next/link';

type SiteHeaderProps = {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
};

export function SiteHeader({ sidebarOpen, onToggleSidebar }: SiteHeaderProps) {
  return (
    <header className='topbar'>
      <div className='topbar-inner'>
        <div className='topbar-start'>
          <button
            className='sidebar-toggle icon-button'
            type='button'
            aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            aria-expanded={sidebarOpen}
            aria-controls='docs-sidebar'
            onClick={onToggleSidebar}
          >
            <span className='hamburger' aria-hidden='true'>
              <span />
              <span />
              <span />
            </span>
          </button>
          <h1 className='site-title'>
            <Link className='brand' href='/' aria-label='changelog-bot home'>
              <img src='/ChangelogBot_logo_02.png' alt='changelog-bot' />
            </Link>
          </h1>
        </div>
        <div className='topbar-links'>
          <a href='https://github.com/necoz-oss/changelog-bot'>GitHub</a>
        </div>
      </div>
    </header>
  );
}
