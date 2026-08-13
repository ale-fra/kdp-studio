'use client';

import type { FormEvent } from 'react';
import { useEffect, useState } from 'react';
import { AppShell } from '../components/app-shell';

type Brand = {
  id: string;
  name: string;
  artDirectorPrompt: string;
  createdAt: string;
  updatedAt: string;
  _count: { books: number };
};

type BrandDraft = {
  name: string;
  artDirectorPrompt: string;
};

const EMPTY_DRAFT: BrandDraft = { name: '', artDirectorPrompt: '' };

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function BrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BrandDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadBrands() {
    try {
      const response = await fetch('/api/brands', { cache: 'no-store' });
      const payload = await response.json() as Brand[] & { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Brands could not be loaded.');
      setBrands(payload);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Brands could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadBrands(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  function openNew() {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setError(null);
    setShowEditor(true);
  }

  function openEdit(brand: Brand) {
    setEditingId(brand.id);
    setDraft({ name: brand.name, artDirectorPrompt: brand.artDirectorPrompt });
    setError(null);
    setShowEditor(true);
  }

  async function saveBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(editingId ? `/api/brands/${editingId}` : '/api/brands', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Brand could not be saved.');
      setShowEditor(false);
      await loadBrands();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Brand could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell active="brands">
      <div className="main-inner">
        <header className="page-header">
          <div>
            <div className="eyebrow">Configuration</div>
            <h1>Brands & author styles</h1>
            <p className="muted">Save reusable art direction once, then select it when you create a book.</p>
          </div>
          <button className="button" type="button" onClick={openNew}>＋ New brand</button>
        </header>

        {error && !showEditor ? <div className="notice danger" style={{ marginBottom: 16 }}>{error}</div> : null}
        <section className="card card-pad">
          <div className="card-header compact">
            <div><h2>Saved brand profiles</h2><p className="muted">Changing a profile affects only new prompt preparation. Existing prompt revisions remain snapshots.</p></div>
            <span className="status brand">{brands.length} {brands.length === 1 ? 'profile' : 'profiles'}</span>
          </div>
          {loading ? <div className="empty-state"><span className="spinner dark" /><p className="muted">Loading brand profiles…</p></div> : brands.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">✦</div>
              <h3>No brand profiles yet</h3>
              <p className="muted">Create the first author style before opening a new book.</p>
              <button className="button small" type="button" onClick={openNew}>Create a brand</button>
            </div>
          ) : (
            <div className="book-grid">
              {brands.map((brand) => (
                <article className="book-card" key={brand.id}>
                  <div className="row-between"><span className="status brand"><span className="status-dot" />Author style</span><span className="micro">Updated {dateLabel(brand.updatedAt)}</span></div>
                  <div className="book-card-title">{brand.name}</div>
                  <p className="prompt-cell" style={{ marginTop: 14, maxWidth: 'none', WebkitLineClamp: 4 }}>{brand.artDirectorPrompt}</p>
                  <div className="book-card-footer"><span className="micro">Used by {brand._count.books} {brand._count.books === 1 ? 'book' : 'books'}</span><button className="button secondary small" type="button" onClick={() => openEdit(brand)}>Edit</button></div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {showEditor ? <div className="modal-backdrop" role="presentation">
        <form className="modal stack" onSubmit={saveBrand}>
          <div className="modal-header"><div><div className="eyebrow">Brand profile</div><h2>{editingId ? 'Edit author style' : 'Add a brand'}</h2><p className="muted">This profile supplies the art director rules for every book that selects it.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setShowEditor(false)}>×</button></div>
          <div className="field"><label htmlFor="brand-name">Brand or author name</label><input id="brand-name" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Emily Cartwright" required /></div>
          <div className="field"><label htmlFor="brand-prompt">Art director prompt</label><textarea id="brand-prompt" value={draft.artDirectorPrompt} onChange={(event) => setDraft((current) => ({ ...current, artDirectorPrompt: event.target.value }))} placeholder="Describe the visual traits that must remain consistent across this brand." style={{ minHeight: 300 }} required /><small>Include visual rules, simplification principles and things to avoid. Book-specific differences belong in the book override.</small></div>
          {error ? <div className="notice danger">{error}</div> : null}
          <div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setShowEditor(false)}>Cancel</button><button className="button" type="submit" disabled={busy}>{busy ? <><span className="spinner" />Saving…</> : 'Save brand'}</button></div>
        </form>
      </div> : null}
    </AppShell>
  );
}
