'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/app-shell';

type BookSummary = {
  id: string;
  title: string;
  brand: { id: string; name: string } | null;
  defaultVariantCount: number;
  lastActivityAt: string;
  progress: { subjectCount: number; selectedCount: number; candidateCount: number; attentionCount: number };
  exports: Array<{ id: string; version: number; includedCount: number; missingCount: number; createdAt: string }>;
};

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function HomePage() {
  const router = useRouter();
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadBooks() {
    try {
      const response = await fetch('/api/books', { cache: 'no-store' });
      if (!response.ok) throw new Error('Books could not be loaded.');
      setBooks(await response.json() as BookSummary[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBooks().catch((cause) => setError(cause instanceof Error ? cause.message : 'Books could not be loaded.'));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const visibleBooks = useMemo(() => books.filter((book) => book.title.toLowerCase().includes(search.toLowerCase())), [books, search]);
  const totals = useMemo(() => books.reduce((result, book) => ({
    books: result.books + 1,
    subjects: result.subjects + book.progress.subjectCount,
    selected: result.selected + book.progress.selectedCount,
    attention: result.attention + book.progress.attentionCount,
  }), { books: 0, subjects: 0, selected: 0, attention: 0 }), [books]);

  return (
    <AppShell>
      <div className="main-inner">
        <header className="page-header">
          <div>
            <div className="eyebrow">Workspace</div>
            <h1>Your books</h1>
            <p className="muted">Build, review and export your coloring-book image sets over time.</p>
          </div>
          <button className="button" type="button" onClick={() => router.push('/books/new')}>＋ New book</button>
        </header>

        <section className="grid grid-4" style={{ marginBottom: 22 }}>
          <div className="metric"><span className="metric-value">{totals.books}</span><span className="metric-label">Active books</span></div>
          <div className="metric"><span className="metric-value">{totals.subjects}</span><span className="metric-label">Subjects in progress</span></div>
          <div className="metric success"><span className="metric-value">{totals.selected}</span><span className="metric-label">Final images selected</span></div>
          <div className="metric warning"><span className="metric-value">{totals.attention}</span><span className="metric-label">Need attention</span></div>
        </section>

        <section className="card card-pad">
          <div className="card-header compact">
            <div><h2>Continue working</h2><p className="muted">Open a book to add subjects, prepare prompts or review images.</p></div>
            <div className="search" style={{ width: 220 }}><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search books" aria-label="Search books" /></div>
          </div>
          {loading ? <div className="empty-state"><span className="spinner dark" /><p className="muted">Loading your books…</p></div> : error && !books.length ? <div className="notice danger">{error}</div> : visibleBooks.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">▦</div>
              <h3>{search ? 'No matching books' : 'Your workspace is ready'}</h3>
              <p className="muted">{search ? 'Try another title.' : 'Create your first book and start with as many subjects as you have today.'}</p>
              {!search ? <button className="button small" type="button" onClick={() => router.push('/books/new')}>Create a book</button> : null}
            </div>
          ) : (
            <div className="book-grid">
              {visibleBooks.map((book) => {
                const percent = book.progress.subjectCount ? Math.round((book.progress.selectedCount / book.progress.subjectCount) * 100) : 0;
                return <Link href={`/books/${book.id}`} className="book-card" key={book.id}>
                  <div className="row-between"><span className="status brand"><span className="status-dot" />Active</span><span className="micro">Updated {dateLabel(book.lastActivityAt)}</span></div>
                  <div className="book-card-title">{book.title}</div>
                  {book.brand ? <span className="status neutral" style={{ alignSelf: 'flex-start' }}>{book.brand.name}</span> : null}
                  <div className="book-card-footer"><div className="book-progress" style={{ flex: 1 }}><div className="progress-label"><span>{book.progress.selectedCount} of {book.progress.subjectCount} final</span><strong>{percent}%</strong></div><div className="progress-track"><span style={{ width: `${percent}%` }} /></div></div><span className="button secondary small">Open →</span></div>
                </Link>;
              })}
            </div>
          )}
        </section>
      </div>

    </AppShell>
  );
}
