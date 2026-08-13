import Link from 'next/link';

export function AppShell({ children, active = 'books' }: { children: React.ReactNode; active?: 'books' | 'exports' | 'brands' }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand-lockup">
          <span className="brand-mark">K</span>
          <span><span className="brand-name">KDP Studio</span><span className="brand-sub">Image production workspace</span></span>
        </Link>
        <div className="nav-label">Workspace</div>
        <nav className="nav" aria-label="Main navigation">
          <Link href="/" className={`nav-link ${active === 'books' ? 'active' : ''}`}><span className="nav-icon">▦</span><span>Books</span></Link>
          <Link href="/" className={`nav-link ${active === 'exports' ? 'active' : ''}`}><span className="nav-icon">⇩</span><span>Exports</span></Link>
          <Link href="/brands" className={`nav-link ${active === 'brands' ? 'active' : ''}`}><span className="nav-icon">✦</span><span>Brands</span></Link>
        </nav>
        <div className="sidebar-foot">Private workspace<br />Images stay on your configured storage.</div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
