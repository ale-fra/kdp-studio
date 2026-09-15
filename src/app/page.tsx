'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { bookSectionUrl, getBookHomeState, type BookSummary } from '@/lib/book-summary';
import { AppShell } from './components/app-shell';

type BookFilter = 'all' | 'active' | 'review' | 'attention' | 'exports';

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function HomePage() {
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BookFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let inFlight = false;
    let activeWork = false;

    async function refresh() {
      if (inFlight || controller.signal.aborted || document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      inFlight = true;
      try {
        const response = await fetch('/api/books', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Books could not be refreshed.');
        const nextBooks = await response.json() as BookSummary[];
        if (controller.signal.aborted) return;
        activeWork = nextBooks.some((book) => book.progress.activeSubjectCount > 0);
        setBooks(nextBooks);
        setError(null);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Books could not be refreshed.');
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(() => void refresh(), activeWork ? 5000 : 30000);
        }
      }
    }

    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    timer = setTimeout(() => void refresh(), 0);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refreshKey]);

  const visibleBooks = useMemo(() => books.filter((book) => {
    if (!book.title.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === 'active') return book.progress.activeSubjectCount > 0;
    if (filter === 'review') return book.progress.reviewSubjectCount > 0;
    if (filter === 'attention') return book.progress.attentionCount > 0;
    if (filter === 'exports') return book.exports.length > 0;
    return true;
  }), [books, search, filter]);
  const duplicateTitles = useMemo(() => {
    const counts = new Map<string, number>();
    books.forEach((book) => counts.set(book.title, (counts.get(book.title) || 0) + 1));
    return counts;
  }, [books]);
  const isFiltered = Boolean(search.trim()) || filter !== 'all';

  return <AppShell>
    <div className="main-inner home-inner">
      <header className="page-header home-header">
        <h1>Your books</h1>
        <Link className="button" href="/books/new">＋ New book</Link>
      </header>

      <div className="home-toolbar">
        <div className="search"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search books" aria-label="Search books" type="search" /></div>
        <select aria-label="Filter books" value={filter} onChange={(event) => setFilter(event.target.value as BookFilter)}>
          <option value="all">All books</option>
          <option value="active">In progress</option>
          <option value="review">Ready for review</option>
          <option value="attention">Need attention</option>
          <option value="exports">With exports</option>
        </select>
      </div>

      {error ? <div className="notice danger home-error" role="alert">
        <span>{error} {books.length ? 'Showing the last loaded books.' : 'Please try again.'}</span>
        <button className="button secondary small" type="button" onClick={() => setRefreshKey((key) => key + 1)}>Retry</button>
      </div> : null}
      {loading ? <div className="empty-state" role="status"><span className="spinner dark" /><p className="muted">Loading your books…</p></div> : !error || books.length ? (
        visibleBooks.length ? <section className="home-book-list" aria-label="Books by latest activity">
          {visibleBooks.map((book) => {
            const state = getBookHomeState(book);
            const latestExport = book.exports[0];
            const duplicate = (duplicateTitles.get(book.title) || 0) > 1;
            const actionUrl = bookSectionUrl(book.id, state.action.tab, state.action.filter);
            return <article className="home-book" key={book.id} aria-labelledby={`book-title-${book.id}`}>
              <Link className="home-book-preview" href={`/books/${book.id}`} tabIndex={-1} aria-hidden="true">
                {book.previewImageUrl ? <Image src={book.previewImageUrl} alt="" width={64} height={82} unoptimized /> : <span className="home-preview-placeholder">▤</span>}
              </Link>
              <div className="home-book-copy">
                <h2 id={`book-title-${book.id}`}><Link href={`/books/${book.id}`}>{book.title}</Link></h2>
                <p className="home-book-meta">
                  {book.brand ? <span>{book.brand.name}</span> : null}
                  <span>{duplicate ? 'Created' : 'Updated'} <time dateTime={duplicate ? book.createdAt : book.lastActivityAt}>{dateLabel(duplicate ? book.createdAt : book.lastActivityAt)}</time></span>
                </p>
                <div className="home-book-status">
                  <span className={`home-state ${state.tone}`}>{book.progress.activeSubjectCount > 0 ? <span className="status-dot" aria-hidden="true" /> : null}{state.label}</span>
                  <span className="home-book-detail">{book.progress.activeSubjectCount ? `${book.progress.readyCandidateCount} images ready to review` : `${book.progress.selectedCount}/${book.progress.subjectCount} final selections`}</span>
                  {book.progress.activeSubjectCount > 0 && book.progress.attentionCount > 0 ? <Link className="home-issue-link" href={bookSectionUrl(book.id, book.progress.promptErrorCount ? 'prompts' : 'review', book.progress.promptErrorCount ? undefined : 'attention')}>{book.progress.attentionCount} {book.progress.attentionCount === 1 ? 'subject needs' : 'subjects need'} attention</Link> : null}
                </div>
              </div>
              <div className="home-book-actions">
                <Link className={`button small ${book.progress.activeSubjectCount ? '' : 'secondary'}`} href={actionUrl}>{state.action.label} →</Link>
                {latestExport ? <a className="home-export-link" href={`/api/exports/${latestExport.id}/download`} title={`Download export v${latestExport.version} · ${dateLabel(latestExport.createdAt)} · ${latestExport.missingCount} subjects missing`}>
                  ↓ v{latestExport.version} · {latestExport.includedCount} {latestExport.exportMode === 'all' ? 'images' : 'finals'}{latestExport.missingCount ? ' · partial' : ''}
                </a> : <span className="home-book-meta">No exports yet</span>}
              </div>
            </article>;
          })}
        </section> : <div className="empty-state">
          <div className="empty-icon" aria-hidden="true">▦</div>
          <h2>{isFiltered ? 'No matching books' : 'Your workspace is ready'}</h2>
          <p className="muted">{isFiltered ? 'Try another title or filter.' : 'Create your first book with the subjects you have today.'}</p>
          {isFiltered ? <button className="button secondary small" type="button" onClick={() => { setSearch(''); setFilter('all'); }}>Show all books</button> : <Link className="button small" href="/books/new">Create a book</Link>}
        </div>
      ) : null}
      {books.length ? <p className="home-footnote">Most recent activity first{books.some((book) => book.progress.activeSubjectCount) ? ' · Progress updates automatically' : ''}</p> : null}
    </div>
  </AppShell>;
}
