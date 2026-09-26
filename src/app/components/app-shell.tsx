import type { ReactNode } from 'react';
import Link from 'next/link';
import { ThemeSelector } from './theme-selector';

export function AppShell({ children, active = 'books', subnav }: { children: ReactNode; active?: 'books' | 'brands' | 'maze'; subnav?: ReactNode }) {
  return (
    <div className="app-shell">
      <aside className={`sidebar ${subnav ? 'has-book-nav' : ''}`}>
        <Link href="/" className="brand-lockup">
          <span className="brand-mark">K</span>
          <span className="brand-name">KDP Studio</span>
        </Link>
        <nav className="nav" aria-label="Main navigation">
          <Link href="/" aria-current={active === 'books' && !subnav ? 'page' : undefined} className={`nav-link ${active === 'books' ? 'active' : ''}`}><span className="nav-icon" aria-hidden="true">▦</span><span>Books</span></Link>
          <Link href="/maze" aria-current={active === 'maze' ? 'page' : undefined} className={`nav-link ${active === 'maze' ? 'active' : ''}`}><span className="nav-icon" aria-hidden="true">▧</span><span>Maze</span></Link>
        </nav>
        {subnav}
        <div className="sidebar-tools">
          <nav className="nav" aria-label="Configuration">
            <Link href="/brands" aria-current={active === 'brands' ? 'page' : undefined} className={`nav-link ${active === 'brands' ? 'active' : ''}`}><span className="nav-icon" aria-hidden="true">✦</span><span>Brands</span></Link>
          </nav>
          <ThemeSelector />
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
