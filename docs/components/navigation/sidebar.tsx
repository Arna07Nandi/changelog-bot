import Link from 'next/link';
import { DOCUMENTATION_VERSION } from '@/lib/versions';

type SidebarProps = {
  open: boolean;
  currentPage:
    'home' | 'introduction' | 'setup' | 'usage' | 'ai' | 'configuration';
  onNavigate: () => void;
};

const navigation = [
  { label: 'Introduction', href: '/introduction', page: 'introduction' },
  { label: 'Setup', href: '/setup', page: 'setup' },
  { label: 'Usage', href: '/usage', page: 'usage' },
  { label: 'AI & WHY', href: '/ai', page: 'ai' },
  { label: 'Configuration', href: '/configuration', page: 'configuration' },
];

export function Sidebar({ open, currentPage, onNavigate }: SidebarProps) {
  return (
    <aside
      id='docs-sidebar'
      className={`sidebar${open ? ' is-open' : ''}`}
      aria-label='Documentation'
      aria-hidden={!open}
      inert={!open}
    >
      <nav aria-label='Documentation navigation'>
        {navigation.map((item) => {
          if ('disabled' in item) {
            return (
              <span
                className='nav-item disabled'
                aria-disabled='true'
                key={item.label}
              >
                {item.label}
                <span className='soon'>Soon</span>
              </span>
            );
          }

          const isActive = currentPage === item.page;
          return (
            <Link
              className={`nav-item${isActive ? ' active' : ''}`}
              href={item.href}
              key={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={onNavigate}
            >
              <span className='nav-label'>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className='sidebar-footer'>
        <span className='status-dot' />
        <span>changelog-bot</span>
        <span className='version'>{DOCUMENTATION_VERSION}</span>
      </div>
    </aside>
  );
}
