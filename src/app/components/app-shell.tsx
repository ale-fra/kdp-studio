import Link from 'next/link';
import { ThemeSelector } from './theme-selector';

export function AppShell({ children, active = 'books' }: { children: React.ReactNode; active?: 'books' | 'brands' }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand-lockup">
          <span className="brand-mark">K</span>
          <span className="brand-name">KDP Studio</span>
        </Link>
        <nav className="nav" aria-label="Main navigation">
          <Link href="/" aria-current={active === 'books' ? 'page' : undefined} className={`nav-link ${active === 'books' ? 'active' : ''}`}><span className="nav-icon" aria-hidden="true">▦</span><span>Books</span></Link>
        </nav>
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
