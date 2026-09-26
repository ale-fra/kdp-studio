'use client';

import { apiErrorMessage, mutationFetch } from '@/lib/client-api';

import Image from 'next/image';
import type { ChangeEvent, DragEvent, FormEvent, KeyboardEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/app-shell';
import { CoverLayoutFields } from '../components/cover-layout-fields';
import { DEFAULT_COVER_LAYOUT, coverDefaultsSchema, coverLayoutSchema, type CoverLayout } from '@/lib/cover-design';

type BrandReference = {
  id: string;
  originalName: string;
  contentType: string;
  width: number;
  height: number;
  bytes: number;
  position: number;
  createdAt: string;
};

type Brand = {
  coverDefaults: { subtitle: string; footer: string; author: string } | null;
  coverLayout: CoverLayout | null;
  id: string;
  name: string;
  description: string | null;
  artDirectorPrompt: string;
  coverWidth: number;
  coverHeight: number;
  coverUnit: string;
  safeMarginTop: number;
  safeMarginRight: number;
  safeMarginBottom: number;
  safeMarginLeft: number;
  safeMarginUnit: string;
  coverStylePrompt: string | null;
  coverStyleGeneratedAt: string | null;
  createdAt: string;
  updatedAt: string;
  references: BrandReference[];
  _count: { books: number };
};

type BrandDraft = {
  coverDefaults: { subtitle: string; footer: string; author: string };
  coverLayout: CoverLayout;
  name: string;
  description: string;
  artDirectorPrompt: string;
  coverWidth: string;
  coverHeight: string;
  coverUnit: string;
  safeMarginTop: string;
  safeMarginRight: string;
  safeMarginBottom: string;
  safeMarginLeft: string;
  safeMarginUnit: string;
  coverStylePrompt: string;
};

type BusyState = 'save' | 'style' | 'delete' | null;
type BrandSection = 'identity' | 'cover' | 'layout' | 'print' | 'interior';

const EMPTY_DRAFT: BrandDraft = {
  coverDefaults: { subtitle: '', footer: '', author: '' },
  coverLayout: DEFAULT_COVER_LAYOUT,
  name: '',
  description: '',
  artDirectorPrompt: '',
  coverWidth: '8.5',
  coverHeight: '11',
  coverUnit: 'in',
  safeMarginTop: '0.3',
  safeMarginRight: '0.3',
  safeMarginBottom: '0.3',
  safeMarginLeft: '0.3',
  safeMarginUnit: 'cm',
  coverStylePrompt: '',
};

const COVER_UNITS = ['in', 'cm', 'mm', 'px'];
const ACCEPTED_REFERENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const SECTIONS: { id: BrandSection; index: string; title: string; hint: string; scope: string }[] = [
  { id: 'identity', index: '01', title: 'Identity', hint: 'Name and cover description', scope: 'Profile' },
  { id: 'cover', index: '02', title: 'Cover identity', hint: 'References and extracted style', scope: 'Covers' },
  { id: 'layout', index: '03', title: 'Series layout', hint: 'Cover wording and typography', scope: 'Layout' },
  { id: 'print', index: '04', title: 'Print defaults', hint: 'Finished size and safe margins', scope: 'Print' },
  { id: 'interior', index: '05', title: 'Interior images', hint: 'Art direction for book pages', scope: 'Interiors' },
];

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function numberLabel(value: number) {
  return Number.isInteger(value) ? String(value) : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function bytesLabel(value: number) {
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function referenceUrl(brandId: string, referenceId: string) {
  return `/api/brands/${brandId}/references/${referenceId}`;
}

function draftFromBrand(brand: Brand): BrandDraft {
  return {
    name: brand.name,
    description: brand.description || '',
    artDirectorPrompt: brand.artDirectorPrompt,
    coverWidth: String(brand.coverWidth),
    coverHeight: String(brand.coverHeight),
    coverUnit: brand.coverUnit,
    safeMarginTop: String(brand.safeMarginTop),
    safeMarginRight: String(brand.safeMarginRight),
    safeMarginBottom: String(brand.safeMarginBottom),
    safeMarginLeft: String(brand.safeMarginLeft),
    safeMarginUnit: brand.safeMarginUnit,
    coverStylePrompt: brand.coverStylePrompt || '',
    coverDefaults: coverDefaultsSchema.safeParse(brand.coverDefaults).success ? brand.coverDefaults! : { subtitle: '', footer: '', author: '' },
    coverLayout: coverLayoutSchema.safeParse(brand.coverLayout).success ? brand.coverLayout! : DEFAULT_COVER_LAYOUT,
  };
}

function toMm(value: number, unit: string) {
  if (unit === 'mm') return value;
  if (unit === 'cm') return value * 10;
  if (unit === 'in') return value * 25.4;
  if (unit === 'px') return value * (25.4 / 96);
  return value;
}

function evenMargins(draft: BrandDraft) {
  return draft.safeMarginTop === draft.safeMarginRight
    && draft.safeMarginRight === draft.safeMarginBottom
    && draft.safeMarginBottom === draft.safeMarginLeft;
}

function coverSpecLabel(brand: Pick<Brand, 'coverWidth' | 'coverHeight' | 'coverUnit' | 'safeMarginTop' | 'safeMarginRight' | 'safeMarginBottom' | 'safeMarginLeft' | 'safeMarginUnit'>) {
  const even = brand.safeMarginTop === brand.safeMarginRight
    && brand.safeMarginRight === brand.safeMarginBottom
    && brand.safeMarginBottom === brand.safeMarginLeft;
  const margins = even
    ? `safe ${numberLabel(brand.safeMarginTop)} ${brand.safeMarginUnit} all sides`
    : `safe ${numberLabel(brand.safeMarginTop)}/${numberLabel(brand.safeMarginRight)}/${numberLabel(brand.safeMarginBottom)}/${numberLabel(brand.safeMarginLeft)} ${brand.safeMarginUnit}`;
  return `${numberLabel(brand.coverWidth)} × ${numberLabel(brand.coverHeight)} ${brand.coverUnit} · ${margins}`;
}

function acceptedFiles(list: FileList | File[]) {
  return Array.from(list).filter((file) => ACCEPTED_REFERENCE_TYPES.includes(file.type));
}

function scrollToSection(id: BrandSection) {
  document.getElementById(`brand-section-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function CoverFormatPreview({ draft }: { draft: BrandDraft }) {
  const width = Number(draft.coverWidth);
  const height = Number(draft.coverHeight);
  const top = Number(draft.safeMarginTop);
  const right = Number(draft.safeMarginRight);
  const bottom = Number(draft.safeMarginBottom);
  const left = Number(draft.safeMarginLeft);
  if (![width, height, top, right, bottom, left].every((value) => Number.isFinite(value) && value >= 0) || width <= 0 || height <= 0) {
    return <div className="brand-page-preview empty"><p className="muted">Enter a valid cover size to preview the page.</p></div>;
  }

  const pageWidth = toMm(width, draft.coverUnit);
  const pageHeight = toMm(height, draft.coverUnit);
  const inset = {
    top: Math.min(48, Math.max(0, (toMm(top, draft.safeMarginUnit) / pageHeight) * 100)),
    right: Math.min(48, Math.max(0, (toMm(right, draft.safeMarginUnit) / pageWidth) * 100)),
    bottom: Math.min(48, Math.max(0, (toMm(bottom, draft.safeMarginUnit) / pageHeight) * 100)),
    left: Math.min(48, Math.max(0, (toMm(left, draft.safeMarginUnit) / pageWidth) * 100)),
  };

  return (
    <div className="brand-page-preview">
      <div className="brand-page-preview-stage">
        <div className="brand-page-preview-frame" style={{ aspectRatio: `${pageWidth} / ${pageHeight}` }}>
          <div
            className="brand-page-preview-safe"
            style={{ top: `${inset.top}%`, right: `${inset.right}%`, bottom: `${inset.bottom}%`, left: `${inset.left}%` }}
          >
            <span>Live area</span>
          </div>
        </div>
      </div>
      <p className="micro">{coverSpecLabel({
        coverWidth: width,
        coverHeight: height,
        coverUnit: draft.coverUnit,
        safeMarginTop: top,
        safeMarginRight: right,
        safeMarginBottom: bottom,
        safeMarginLeft: left,
        safeMarginUnit: draft.safeMarginUnit,
      })}</p>
    </div>
  );
}

export default function BrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BrandDraft>(EMPTY_DRAFT);
  const [editingReferences, setEditingReferences] = useState<BrandReference[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [referenceToDelete, setReferenceToDelete] = useState<BrandReference | null>(null);
  const [busy, setBusy] = useState<BusyState>(null);
  const [styleOperation, setStyleOperation] = useState<{ id: string; brandId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [styleGeneratedAt, setStyleGeneratedAt] = useState<string | null>(null);

  const sectionStatus = useMemo<Record<BrandSection, boolean>>(() => ({
    identity: Boolean(draft.name.trim()),
    cover: editingReferences.length > 0 && Boolean(draft.coverStylePrompt.trim()),
    layout: coverLayoutSchema.safeParse(draft.coverLayout).success,
    print: Number(draft.coverWidth) > 0 && Number(draft.coverHeight) > 0,
    interior: Boolean(draft.artDirectorPrompt.trim()),
  }), [draft, editingReferences.length]);

  async function loadBrands() {
    try {
      const response = await fetch('/api/brands', { cache: 'no-store' });
      const payload = await response.json() as Brand[] & { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Brands could not be loaded.'));
      setBrands(payload);
      setError(null);
      return payload;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Brands could not be loaded.');
      return [];
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadBrands(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  function closeEditor() {
    setStyleOperation(null);
    setBusy(null);
    setShowEditor(false);
    setReferenceToDelete(null);
    setPendingFiles([]);
    setDragOver(false);
    setNotice(null);
  }

  function openNew() {
    setStyleOperation(null);
    setBusy(null);
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setEditingReferences([]);
    setPendingFiles([]);
    setReferenceToDelete(null);
    setStyleGeneratedAt(null);
    setError(null);
    setNotice(null);
    setShowEditor(true);
  }

  function openEdit(brand: Brand) {
    setStyleOperation(null);
    setBusy(null);
    setEditingId(brand.id);
    setDraft(draftFromBrand(brand));
    setEditingReferences(brand.references || []);
    setPendingFiles([]);
    setReferenceToDelete(null);
    setStyleGeneratedAt(brand.coverStyleGeneratedAt);
    setError(null);
    setNotice(null);
    setShowEditor(true);
  }

  function addPendingFiles(files: File[]) {
    if (!files.length) return;
    setPendingFiles((current) => [...current, ...files]);
    setError(null);
  }

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    addPendingFiles(acceptedFiles(event.target.files || []));
    event.target.value = '';
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragOver(false);
    addPendingFiles(acceptedFiles(event.dataTransfer.files));
  }

  async function uploadReferences(brandId: string) {
    for (const file of pendingFiles) {
      const form = new FormData();
      form.set('file', file);
      const response = await fetch(`/api/brands/${brandId}/references`, { method: 'POST', body: form });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || `Could not upload ${file.name}.`);
    }
  }

  async function refreshEditingBrand(brandId: string) {
    const response = await fetch(`/api/brands/${brandId}`, { cache: 'no-store' });
    const payload = await response.json() as Brand & { error?: string };
    if (!response.ok) throw new Error(apiErrorMessage(payload, 'Brand could not be reloaded.'));
    setEditingId(payload.id);
    setDraft(draftFromBrand(payload));
    setEditingReferences(payload.references || []);
    setStyleGeneratedAt(payload.coverStyleGeneratedAt);
    return payload;
  }

  async function saveBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy('save');
    setError(null);
    setNotice(null);
    try {
      const body = {
        ...draft,
        description: draft.description.trim() || null,
        coverWidth: Number(draft.coverWidth),
        coverHeight: Number(draft.coverHeight),
        safeMarginTop: Number(draft.safeMarginTop),
        safeMarginRight: Number(draft.safeMarginRight),
        safeMarginBottom: Number(draft.safeMarginBottom),
        safeMarginLeft: Number(draft.safeMarginLeft),
        coverStylePrompt: draft.coverStylePrompt.trim() || null,
      };
      const response = await fetch(editingId ? `/api/brands/${editingId}` : '/api/brands', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json() as Brand & { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Brand could not be saved.'));

      setEditingId(payload.id);
      await uploadReferences(payload.id);
      setPendingFiles([]);
      setReferenceToDelete(null);
      const latest = await refreshEditingBrand(payload.id);
      await loadBrands();
      if (!latest.coverStylePrompt && latest.references.length) {
        setNotice('Brand saved. Generate the cover style from the reference covers next.');
      } else {
        setNotice('Brand saved. Future books will use this profile; existing work is unchanged.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Brand could not be saved.');
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!editingId || !showEditor) return;
    const controller = new AbortController();
    void fetch(`/api/brands/${editingId}/cover-style`, { signal: controller.signal }).then((response) => response.json()).then((operation) => {
      if (!controller.signal.aborted && ['queued', 'running'].includes(operation?.status)) { setStyleOperation({ id: operation.id, brandId: editingId }); setBusy('style'); }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [editingId, showEditor]);

  useEffect(() => {
    if (!styleOperation || styleOperation.brandId !== editingId || !showEditor) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const response = await fetch(`/api/operations/${styleOperation.id}`, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(apiErrorMessage(result));
        if (result.status === 'failed') throw new Error(apiErrorMessage(result, 'Cover style analysis failed.'));
        if (result.status === 'completed') {
          if (!stopped) {
            setDraft((current) => ({ ...current, coverStylePrompt: result.result.coverStylePrompt }));
            setStyleGeneratedAt(new Date().toISOString());
            setBrands((current) => current.map((brand) => brand.id === styleOperation.brandId ? { ...brand, coverStylePrompt: result.result.coverStylePrompt, coverStyleGeneratedAt: new Date().toISOString() } : brand));
            setStyleOperation(null); setBusy(null);
            setNotice('Cover style extracted. Refine the wording if needed, then save.');
          }
          return;
        }
        if (!stopped) timer = setTimeout(() => void poll(), 2000);
      } catch (cause) {
        if (!stopped) { setError(cause instanceof Error ? cause.message : 'Cover style analysis failed.'); setBusy(null); setStyleOperation(null); }
      }
    };
    timer = setTimeout(() => void poll(), 0);
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, [styleOperation, editingId, showEditor]);

  async function generateCoverStyle() {
    if (!editingId || !editingReferences.length) { setError('Save the brand and add at least one reference cover first.'); return; }
    setBusy('style'); setError(null); setNotice(null);
    try {
      const response = await mutationFetch(`/api/brands/${editingId}/cover-style`, 'POST', {});
      const result = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(result));
      setStyleOperation({ id: result.operationId, brandId: editingId });
      setNotice('Preparing cover style. You can leave this page and return later.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Cover style could not be queued.'); setBusy(null); }
  }

  async function deleteReference() {
    if (!editingId || !referenceToDelete) return;
    setBusy('delete');
    setError(null);
    try {
      const response = await fetch(referenceUrl(editingId, referenceToDelete.id), { method: 'DELETE' });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Reference cover could not be removed.'));
      setEditingReferences((current) => current.filter((reference) => reference.id !== referenceToDelete.id));
      setReferenceToDelete(null);
      await loadBrands();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reference cover could not be removed.');
    } finally {
      setBusy(null);
    }
  }

  function onEditorKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeEditor();
    }
  }

  return (
    <AppShell active="brands">
      <div className="main-inner">
        <header className="page-header">
          <div>
            <div className="eyebrow">Configuration</div>
            <h1>Brands & author styles</h1>
            <p className="muted">Reusable cover identity, print defaults and interior art direction for a publishing line. Editing a profile changes future books only.</p>
          </div>
          <button className="button" type="button" onClick={openNew}>New brand</button>
        </header>

        {error && !showEditor ? <div className="notice danger" style={{ marginBottom: 16 }}>{error}</div> : null}

        {loading ? (
          <div className="card card-pad"><div className="empty-state"><span className="spinner dark" /><p className="muted">Loading brand profiles…</p></div></div>
        ) : error && brands.length === 0 && !showEditor ? null : brands.length === 0 ? (
          <div className="card card-pad">
            <div className="empty-state">
              <div className="empty-icon">✦</div>
              <h3>No brand profiles yet</h3>
              <p className="muted">Create the first author style before opening a new book. Start with the name, then add reference covers.</p>
              <button className="button small" type="button" onClick={openNew}>Create a brand</button>
            </div>
          </div>
        ) : (
          <div className="brand-grid">
            {brands.map((brand) => (
              <article className="brand-card" key={brand.id}>
                <div className="brand-card-covers">
                  {brand.references.slice(0, 4).map((reference) => (
                    <Image key={reference.id} src={referenceUrl(brand.id, reference.id)} alt={`${brand.name} reference cover`} width={56} height={74} unoptimized />
                  ))}
                  {!brand.references.length ? <div className="brand-card-cover-empty">No covers</div> : null}
                  {brand.references.length > 4 ? <div className="brand-card-cover-more">+{brand.references.length - 4}</div> : null}
                </div>
                <div className="brand-card-copy">
                  <div className="row-between">
                    <h2 className="brand-card-title">{brand.name}</h2>
                    <span className={`status ${brand.coverStylePrompt ? 'success' : 'warning'}`}>{brand.coverStylePrompt ? 'Cover style ready' : 'Style needed'}</span>
                  </div>
                  <p className="prompt-cell" style={{ marginTop: 8, maxWidth: 'none', WebkitLineClamp: 2 }}>{brand.description || 'No cover description yet.'}</p>
                  <p className="micro" style={{ marginTop: 8 }}>{coverSpecLabel(brand)}</p>
                  <div className="brand-card-footer">
                    <span className="micro">{brand.references.length} reference {brand.references.length === 1 ? 'cover' : 'covers'} · Used by {brand._count.books} {brand._count.books === 1 ? 'book' : 'books'} · Updated {dateLabel(brand.updatedAt)}</span>
                    <button className="button secondary small" type="button" onClick={() => openEdit(brand)}>Edit</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {showEditor ? (
        <div className="modal-backdrop" role="presentation">
          <form className="brand-editor" role="dialog" aria-modal="true" onSubmit={saveBrand} onKeyDown={onEditorKeyDown} aria-labelledby="brand-editor-title">
            <header className="brand-editor-header">
              <div>
                <div className="eyebrow">{editingId ? 'Saved profile' : 'New profile'}</div>
                <h2 id="brand-editor-title">{draft.name.trim() || (editingId ? 'Edit author style' : 'Add a brand')}</h2>
                <p className="muted">Work top to bottom. Cover identity is separate from interior page art direction.</p>
              </div>
              <button className="icon-button" type="button" aria-label="Close" onClick={closeEditor}>×</button>
            </header>

            <div className="brand-editor-layout">
              <nav className="brand-editor-nav" aria-label="Brand profile sections">
                {SECTIONS.map((section) => (
                  <button
                    key={section.id}
                    className={`brand-editor-nav-item ${sectionStatus[section.id] ? 'ready' : ''}`}
                    type="button"
                    data-scope={section.id === 'layout' ? 'cover' : section.id}
                    onClick={() => scrollToSection(section.id)}
                  >
                    <span className="brand-section-index">{section.index}</span>
                    <span>
                      <strong>{section.title}</strong>
                      <small>{section.scope} · {section.hint}</small>
                    </span>
                  </button>
                ))}
              </nav>

              <div className="brand-editor-body">
                <section className="brand-section" id="brand-section-identity" data-scope="identity" aria-labelledby="brand-identity-title">
                  <header className="brand-section-header">
                    <span className="brand-section-index">01</span>
                    <div>
                      <p className="brand-section-kicker">Profile</p>
                      <h3 id="brand-identity-title">Identity</h3>
                      <p className="muted">Who this publishing line is. Keep book titles and subjects on the Book.</p>
                    </div>
                  </header>
                  <div className="field">
                    <label htmlFor="brand-name">Brand or author name</label>
                    <input id="brand-name" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Emily Cartwright" required autoFocus />
                  </div>
                  <div className="field">
                    <label htmlFor="brand-description">Cover identity description</label>
                    <textarea id="brand-description" value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder="Recurring audience, mood, palette and visual language for this line’s covers." />
                    <small>Used as reference when extracting cover style and writing future cover prompts.</small>
                  </div>
                </section>

                <section className="brand-section" id="brand-section-cover" data-scope="cover" aria-labelledby="brand-cover-title">
                  <header className="brand-section-header">
                    <span className="brand-section-index">02</span>
                    <div>
                      <p className="brand-section-kicker">Covers</p>
                      <h3 id="brand-cover-title">Cover identity</h3>
                      <p className="muted">Example covers define the look. The extracted style is the reusable prompt for later covers.</p>
                    </div>
                  </header>

                  <div className="brand-cover-workspace">
                    <div className="stack">
                      <label
                        className={`brand-dropzone ${dragOver ? 'active' : ''}`}
                        htmlFor="brand-reference-upload"
                        onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={onDrop}
                      >
                        <input id="brand-reference-upload" className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={chooseFiles} />
                        <strong>Add reference covers</strong>
                        <span>Drop PNG, JPEG or WebP files here, or click to browse. Up to 50 MB each. Order is preserved.</span>
                      </label>

                      {pendingFiles.length ? (
                        <div className="brand-pending-files">
                          <strong>Ready to upload on save</strong>
                          {pendingFiles.map((file, index) => (
                            <div className="row-between" key={`${file.name}-${index}`}>
                              <span className="micro">{file.name} · {bytesLabel(file.size)}</span>
                              <button className="button ghost small" type="button" onClick={() => setPendingFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}>Remove</button>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {editingReferences.length ? (
                        <div className="field">
                          <label>Saved reference covers</label>
                          <div className="brand-reference-grid editor">
                            {editingReferences.map((reference) => (
                              <div className="brand-reference-item" key={reference.id}>
                                <Image src={editingId ? referenceUrl(editingId, reference.id) : ''} alt={reference.originalName} width={100} height={130} unoptimized />
                                <div className="micro">{reference.originalName}<br />{reference.width} × {reference.height}</div>
                                <button className="button danger small" type="button" onClick={() => setReferenceToDelete(reference)} disabled={busy !== null}>Remove</button>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="micro">No saved covers yet. Add files, then save the brand to store them.</p>
                      )}

                      {referenceToDelete ? (
                        <div className="notice danger">
                          <strong>Remove {referenceToDelete.originalName}?</strong>
                          <p>This cover leaves the brand profile. The brand itself stays.</p>
                          <div className="button-row" style={{ marginTop: 9 }}>
                            <button className="button secondary small" type="button" onClick={() => setReferenceToDelete(null)}>Cancel</button>
                            <button className="button danger small" type="button" onClick={() => void deleteReference()} disabled={busy !== null}>{busy === 'delete' ? 'Removing…' : 'Remove cover'}</button>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="field">
                      <div className="row-between">
                        <label htmlFor="brand-cover-style">Extracted cover style</label>
                        <button className="button secondary small" type="button" onClick={() => void generateCoverStyle()} disabled={busy !== null || !editingId || !editingReferences.length}>
                          {busy === 'style' ? 'Analyzing…' : draft.coverStylePrompt ? 'Regenerate from references' : 'Generate from references'}
                        </button>
                      </div>
                      <textarea id="brand-cover-style" value={draft.coverStylePrompt} onChange={(event) => setDraft((current) => ({ ...current, coverStylePrompt: event.target.value }))} placeholder="Save the brand with at least one reference cover, then generate the reusable visual style." style={{ minHeight: 220 }} />
                      <small>
                        {editingId && editingReferences.length
                          ? (styleGeneratedAt ? `Last extracted ${dateLabel(styleGeneratedAt)}. The wording can be edited before saving.` : 'The bridge analyzes the reference covers once and stores a reusable style profile.')
                          : 'Save the brand with at least one reference cover to enable style extraction.'}
                      </small>
                    </div>
                  </div>
                </section>

                <section className="brand-section stack" id="brand-section-layout" data-scope="cover" aria-labelledby="brand-layout-title">
                  <header className="brand-section-header"><span className="brand-section-index">03</span><div><p className="brand-section-kicker">Layout</p><h3 id="brand-layout-title">Series layout defaults</h3><p className="muted">Reusable cover wording and typography. Books can override these settings; earlier covers retain their saved design.</p></div></header>
                  <div className="cover-editor-grid">{(['subtitle', 'footer', 'author'] as const).map((key) => <div className="field" key={key}><label htmlFor={`brand-default-${key}`}>{key === 'subtitle' ? 'Subtitle / audience' : key === 'footer' ? 'Footer / badge' : 'Author'}</label><input id={`brand-default-${key}`} value={draft.coverDefaults[key]} onChange={(e) => setDraft((current) => ({ ...current, coverDefaults: { ...current.coverDefaults, [key]: e.target.value } }))} /></div>)}</div>
                  <CoverLayoutFields value={draft.coverLayout} prefix="brand-layout" onChange={(coverLayout) => setDraft((current) => ({ ...current, coverLayout }))} />
                </section>

                <section className="brand-section" id="brand-section-print" data-scope="print" aria-labelledby="brand-print-title">
                  <header className="brand-section-header">
                    <span className="brand-section-index">04</span>
                    <div>
                      <p className="brand-section-kicker">Print</p>
                      <h3 id="brand-print-title">Print defaults</h3>
                      <p className="muted">Finished cover geometry for this line. A book can override it later.</p>
                    </div>
                  </header>
                  <div className="brand-print-workspace">
                    <div className="stack">
                      <fieldset className="brand-spec-fieldset">
                        <legend>Cover format</legend>
                        <div className="grid grid-3">
                          <div className="field"><label htmlFor="brand-cover-width">Width</label><input id="brand-cover-width" type="number" min="0.01" step="any" value={draft.coverWidth} onChange={(event) => setDraft((current) => ({ ...current, coverWidth: event.target.value }))} required /></div>
                          <div className="field"><label htmlFor="brand-cover-height">Height</label><input id="brand-cover-height" type="number" min="0.01" step="any" value={draft.coverHeight} onChange={(event) => setDraft((current) => ({ ...current, coverHeight: event.target.value }))} required /></div>
                          <div className="field"><label htmlFor="brand-cover-unit">Unit</label><select id="brand-cover-unit" value={draft.coverUnit} onChange={(event) => setDraft((current) => ({ ...current, coverUnit: event.target.value }))}>{COVER_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></div>
                        </div>
                      </fieldset>
                      <fieldset className="brand-spec-fieldset">
                        <legend>Safe margins</legend>
                        <div className="grid grid-4">
                          <div className="field"><label htmlFor="brand-margin-top">Top</label><input id="brand-margin-top" type="number" min="0" step="any" value={draft.safeMarginTop} onChange={(event) => setDraft((current) => ({ ...current, safeMarginTop: event.target.value }))} required /></div>
                          <div className="field"><label htmlFor="brand-margin-right">Right</label><input id="brand-margin-right" type="number" min="0" step="any" value={draft.safeMarginRight} onChange={(event) => setDraft((current) => ({ ...current, safeMarginRight: event.target.value }))} required /></div>
                          <div className="field"><label htmlFor="brand-margin-bottom">Bottom</label><input id="brand-margin-bottom" type="number" min="0" step="any" value={draft.safeMarginBottom} onChange={(event) => setDraft((current) => ({ ...current, safeMarginBottom: event.target.value }))} required /></div>
                          <div className="field"><label htmlFor="brand-margin-left">Left</label><input id="brand-margin-left" type="number" min="0" step="any" value={draft.safeMarginLeft} onChange={(event) => setDraft((current) => ({ ...current, safeMarginLeft: event.target.value }))} required /></div>
                        </div>
                        <div className="field" style={{ marginTop: 12 }}>
                          <label htmlFor="brand-margin-unit">Margin unit</label>
                          <select id="brand-margin-unit" value={draft.safeMarginUnit} onChange={(event) => setDraft((current) => ({ ...current, safeMarginUnit: event.target.value }))}>{COVER_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select>
                        </div>
                        <small>{evenMargins(draft) ? 'Even margins on all sides. Stored as structured values, not prose.' : 'Uneven margins. Stored as structured values so generation and print QA do not parse prose.'}</small>
                      </fieldset>
                    </div>
                    <CoverFormatPreview draft={draft} />
                  </div>
                </section>

                <section className="brand-section" id="brand-section-interior" data-scope="interior" aria-labelledby="brand-interior-title">
                  <header className="brand-section-header">
                    <span className="brand-section-index">05</span>
                    <div>
                      <p className="brand-section-kicker">Interiors</p>
                      <h3 id="brand-interior-title">Interior images</h3>
                      <p className="muted">This prompt guides coloring-book pages, not the front cover.</p>
                    </div>
                  </header>
                  <div className="field">
                    <label htmlFor="brand-prompt">Art direction for book images</label>
                    <textarea id="brand-prompt" value={draft.artDirectorPrompt} onChange={(event) => setDraft((current) => ({ ...current, artDirectorPrompt: event.target.value }))} placeholder="Visual traits that must stay consistent across interior pages for this brand." style={{ minHeight: 180 }} required />
                    <small>Used by prompt preparation for subjects. Cover style in section 02 is a separate input.</small>
                  </div>
                </section>
              </div>
            </div>

            <footer className="brand-editor-foot">
              <div className="brand-editor-messages">
                {error ? <div className="notice danger">{error}</div> : null}
                {notice && !error ? <div className="notice success">{notice}</div> : null}
              </div>
              <div className="button-row">
                <button className="button secondary" type="button" onClick={closeEditor}>Close</button>
                <button className="button" type="submit" disabled={busy !== null}>{busy === 'save' ? <><span className="spinner" />Saving…</> : editingId ? 'Save changes' : 'Save brand'}</button>
              </div>
            </footer>
          </form>
        </div>
      ) : null}
    </AppShell>
  );
}
