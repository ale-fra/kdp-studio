'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/app-shell';

type BookSummary = {
  id: string;
  title: string;
  description: string | null;
  defaultVariantCount: number;
  lastActivityAt: string;
  progress: { subjectCount: number; selectedCount: number; candidateCount: number; attentionCount: number };
  exports: Array<{ id: string; version: number; includedCount: number; missingCount: number; createdAt: string }>;
};

const DEFAULT_DIRECTIONS = 'Senior-friendly adult coloring book line art. Clean black-and-white outlines, large comfortable coloring areas, minimal detail, generous white margins, no text or background clutter.';

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function HomePage() {
  const router = useRouter();
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [audience, setAudience] = useState('Senior-friendly adult coloring book');
  const [directions, setDirections] = useState(DEFAULT_DIRECTIONS);
  const [variants, setVariants] = useState(3);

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

  async function createBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, audience, globalDirections: directions, defaultVariantCount: variants }),
      });
      const payload = await response.json() as { id?: string; error?: string };
      if (!response.ok || !payload.id) throw new Error(payload.error || 'Book could not be created.');
      router.push(`/books/${payload.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Book could not be created.');
    } finally {
      setBusy(false);
    }
  }

  const visibleBooks = useMemo(() => books.filter((book) => book.title.toLowerCase().includes(search.toLowerCase())), [books, search]);
  const totals = useMemo(() => books.reduce((result, book) => ({
    books: result.books + 1,
    subjects: result.subjects + book.progress.subjectCount,
    selected: result.selected + book.progress.selectedCount,
    attention: result.attention + book.progress.attentionCount,
  }), { books: 0, subjects: 0, selected: 0, attention: 0 }), [books]);

  function handleReset() {
    setTitle('');
    setDescription('');
    setAudience('Senior-friendly adult coloring book');
    setDirections(DEFAULT_DIRECTIONS);
    setVariants(3);
    setError(null);
  }

  return (
    <AppShell>
      <div className="main-inner">
        <header className="page-header">
          <div>
            <div className="eyebrow">Workspace</div>
            <h1>Your books</h1>
            <p className="muted">Build, review and export your coloring-book image sets over time.</p>
          </div>
          <button className="button" type="button" onClick={() => { handleReset(); setShowCreate(true); }}>＋ New book</button>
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
              {!search ? <button className="button small" type="button" onClick={() => { handleReset(); setShowCreate(true); }}>Create a book</button> : null}
            </div>
          ) : (
            <div className="book-grid">
              {visibleBooks.map((book) => {
                const percent = book.progress.subjectCount ? Math.round((book.progress.selectedCount / book.progress.subjectCount) * 100) : 0;
                return <Link href={`/books/${book.id}`} className="book-card" key={book.id}>
                  <div className="row-between"><span className="status brand"><span className="status-dot" />Active</span><span className="micro">Updated {dateLabel(book.lastActivityAt)}</span></div>
                  <div className="book-card-title">{book.title}</div>
                  <p className="muted">{book.description || 'No description yet.'}</p>
                  <div className="book-card-footer"><div className="book-progress" style={{ flex: 1 }}><div className="progress-label"><span>{book.progress.selectedCount} of {book.progress.subjectCount} final</span><strong>{percent}%</strong></div><div className="progress-track"><span style={{ width: `${percent}%` }} /></div></div><span className="button secondary small">Open →</span></div>
                </Link>;
              })}
            </div>
          )}
        </section>
      </div>

      {showCreate ? <div className="modal-backdrop" role="presentation">
        <form className="modal stack" onSubmit={createBook}>
          <div className="modal-header"><div><div className="eyebrow">New book</div><h2>Create a persistent workspace</h2><p className="muted">You can add subjects today and continue another day.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setShowCreate(false)}>×</button></div>
          <div className="field"><label htmlFor="book-title">Book title</label><input id="book-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Easy Fall Coloring Book" required /></div>
          <div className="field"><label htmlFor="book-description">Description</label><input id="book-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="A calm collection of simple fall objects" /></div>
          <div className="field"><label htmlFor="book-audience">Audience</label><input id="book-audience" value={audience} onChange={(event) => setAudience(event.target.value)} placeholder="Senior-friendly adult coloring book" /></div>
          <div className="field"><label htmlFor="book-directions">General directions</label><textarea id="book-directions" value={directions} onChange={(event) => setDirections(event.target.value)} /><small>Applied when prompts are prepared. You can edit this later.</small></div>
          <div className="field"><label htmlFor="book-variants">Default variants</label><select id="book-variants" value={variants} onChange={(event) => setVariants(Number(event.target.value))}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'variant' : 'variants'}</option>)}</select></div>
          {error ? <div className="notice danger">{error}</div> : null}
          <div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setShowCreate(false)}>Cancel</button><button className="button" type="submit" disabled={busy}>{busy ? <><span className="spinner" />Creating…</> : 'Create book'}</button></div>
        </form>
      </div> : null}
    </AppShell>
  );
}
