'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '@/lib/client-api';
import { ImageModelBadge } from '../components/image-models';

export type MazeBook = { id: string; title: string };
type Source = { id: string; name: string; model: string | null; variantNumber: number; final: boolean; imageUrl: string };
type SavedMaze = { id: string; bookId: string; title: string; book: { title: string }; imageUrl: string; versions: { version: number; sourceName: string; createdAt: string }[] };

export async function mazeJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal });
  const payload = await response.json();
  if (!response.ok) throw new Error(apiErrorMessage(payload, 'The maze workspace could not be loaded.'));
  return payload as T;
}

function usePaged<T>(url: string) {
  const [state, setState] = useState<{ items: T[]; nextCursor: string | null; loading: boolean; error: string }>({ items: [], nextCursor: null, loading: true, error: '' });
  const [refresh, setRefresh] = useState(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController(); controller.current = abort;
    async function load() {
      setState({ items: [], nextCursor: null, loading: true, error: '' });
      try {
        const page = await mazeJson<{ items: T[]; nextCursor: string | null }>(url, abort.signal);
        if (!abort.signal.aborted) setState({ ...page, loading: false, error: '' });
      } catch (error) { if (!abort.signal.aborted) setState({ items: [], nextCursor: null, loading: false, error: error instanceof Error ? error.message : 'Could not load the list.' }); }
    }
    void load();
    return () => abort.abort();
  }, [url, refresh]);
  async function more() {
    const abort = controller.current;
    if (!state.nextCursor || !abort || state.loading) return;
    setState(current => ({ ...current, loading: true, error: '' }));
    try {
      const page = await mazeJson<{ items: T[]; nextCursor: string | null }>(`${url}&cursor=${state.nextCursor}`, abort.signal);
      if (!abort.signal.aborted) setState(current => ({ ...page, items: [...current.items, ...page.items], loading: false, error: '' }));
    } catch (error) { if (!abort.signal.aborted) setState(current => ({ ...current, loading: false, error: error instanceof Error ? error.message : 'Could not load more.' })); }
  }
  return { ...state, more, retry: () => setRefresh(value => value + 1) };
}

export function MazeLibrary({ bookId, refresh, onOpen }: { bookId: string; refresh: number; onOpen: (id: string) => void }) {
  const page = usePaged<SavedMaze>(`/api/mazes?bookId=${bookId}&refresh=${refresh}`);
  return <section aria-label="Saved mazes" className="stack">
    {page.error ? <div className="notice danger" role="alert">{page.error} <button className="button secondary small" onClick={page.retry}>Retry</button></div> : null}
    {!page.items.length && !page.loading && !page.error ? <div className="card empty-state"><div className="empty-icon">▧</div><h2>No saved mazes yet</h2><p className="muted">New book saves are paused. Use the editor to download a maze and solution together as a ZIP.</p></div> : null}
    <div className="maze-library-grid">{page.items.map(maze => {
      const latest = maze.versions[0];
      return <article className="card maze-library-card" key={maze.id}>
        <button type="button" className="maze-library-preview" onClick={() => onOpen(maze.id)} aria-label={`Open ${maze.title}`}><Image src={maze.imageUrl} alt={maze.title} width={420} height={420} unoptimized /></button>
        <div className="stack"><div><h3>{maze.title}</h3><p className="muted">{maze.book.title} · v{latest.version}</p><p className="micro">{new Date(latest.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p></div>
          <div className="button-row"><button className="button secondary small" onClick={() => onOpen(maze.id)}>Open maze</button><a className="button ghost small" href={`/api/mazes/${maze.id}/versions/${latest.version}/download`}>Download ZIP</a></div>
        </div>
      </article>;
    })}</div>
    {page.loading ? <p className="muted" role="status"><span className="spinner dark" /> Loading mazes…</p> : null}
    {page.nextCursor ? <button className="button secondary" disabled={page.loading} onClick={() => void page.more()}>Load more mazes</button> : null}
  </section>;
}

export function MazeSourcePicker({ books, bookId, onClose, onChoose }: { books: MazeBook[]; bookId: string; onClose: () => void; onChoose: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selectedBook, setSelectedBook] = useState(bookId || books[0]?.id || '');
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close(); }, []);
  return <dialog className="modal maze-source-dialog" ref={dialog} onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="modal-header"><div><h2>Choose a book image</h2><p className="muted">Use a ready SVG as the source for your maze.</p></div><button className="icon-button" aria-label="Close image picker" onClick={onClose}>×</button></div>
    <div className="field"><label htmlFor="maze-source-book">Book</label><select id="maze-source-book" value={selectedBook} onChange={event => setSelectedBook(event.target.value)}><option value="">Choose a book</option>{books.map(book => <option key={book.id} value={book.id}>{book.title}</option>)}</select></div>
    {selectedBook ? <SourceGrid bookId={selectedBook} onChoose={onChoose} /> : <p className="muted">Create a book with images to choose a source here. <Link href="/books/new">New book →</Link></p>}
  </dialog>;
}
function SourceGrid({ bookId, onChoose }: { bookId: string; onChoose: (id: string) => void }) {
  const page = usePaged<Source>(`/api/mazes/sources?bookId=${bookId}`);
  return <div className="stack">
    {page.error ? <div className="notice danger" role="alert">{page.error} <button className="button secondary small" onClick={page.retry}>Retry</button></div> : null}
    <div className="maze-source-grid">{page.items.map(source => <button type="button" className="maze-source-card" key={source.id} onClick={() => onChoose(source.id)}><Image src={source.imageUrl} alt={source.name} width={210} height={260} unoptimized /><strong>{source.name}</strong><span className="button-row"><ImageModelBadge model={source.model} /><span className="micro">V{source.variantNumber}{source.final ? ' · Final' : ''}</span></span></button>)}</div>
    {!page.items.length && !page.loading && !page.error ? <p className="muted">This book has no ready SVG images yet. Upload an SVG or try an example in the editor.</p> : null}
    {page.loading ? <p className="muted" role="status">Loading images…</p> : null}
    {page.nextCursor ? <button className="button secondary" disabled={page.loading} onClick={() => void page.more()}>Load more images</button> : null}
  </div>;
}
