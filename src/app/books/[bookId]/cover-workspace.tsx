'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { coverOrientation } from '@/lib/cover-prompt';
import type { CoverDesign } from '@/lib/cover-design';
import { CoverEditor, type CoverPreparationState } from './cover-editor';
import { ImageModelBadge } from '../../components/image-models';
import { CoverDetails } from './cover-details';

type CoverReference = {
  id: string;
  originalName: string;
};

type CoverBrand = {
  id: string;
  name: string;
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
  references: CoverReference[];
};

type CoverSource = {
  candidateId: string;
  subjectId: string;
  subjectName: string;
  imageUrl: string;
};

type CoverCandidate = {
  model?: string | null;
  variantNumber?: number;
  width?: number | null;
  height?: number | null;
  hasLayout?: boolean;
  id: string;
  status: string;
  sourceCandidateId: string;
  sourceSubjectName: string;
  imageUrl: string | null;
  selected: boolean;
  errorMessage: string | null;
  createdAt: string;
  promptUsed: string;
};

type CoverBook = {
  id: string;
  coverDesign: CoverDesign | null;
  coverPreparation: CoverPreparationState | null;
  title: string;
  brand: CoverBrand | null;
  coverSources: CoverSource[];
  coverCandidates: CoverCandidate[];
  selectedCoverId: string | null;
  coverBrief: string | null;
};

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function brandReferenceUrl(brandId: string, referenceId: string) {
  return `/api/brands/${brandId}/references/${referenceId}`;
}

function numberLabel(value: number) {
  return Number.isInteger(value) ? String(value) : String(value);
}

function coverStatusLabel(status: string) {
  if (status === 'queued' || status === 'queued_v2') return 'Queued';
  if (status === 'running' || status === 'running_v2') return 'Generating';
  if (status === 'succeeded') return 'Ready';
  if (status === 'failed') return 'Failed';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

export function CoverWorkspace({
  book,
  hasReadyInteriorImages,
  busy,
  onRemoveSource,
  onRefresh,
  onSelectCover,
  onRetryCover,
  onDeleteCover,
  onOpenSettings,
  onOpenReview,
}: {
  book: CoverBook;
  hasReadyInteriorImages: boolean;
  busy: boolean;
  onRemoveSource: (candidateId: string) => void;
  onRefresh: () => Promise<void>;
  onSelectCover: (id: string | null) => void;
  onRetryCover: (id: string) => void;
  onDeleteCover: (id: string) => Promise<void>;
  onOpenSettings: () => void;
  onOpenReview: () => void;
}) {
  const [deleteTarget, setDeleteTarget] = useState<CoverCandidate | null>(null);
  const [detailTarget, setDetailTarget] = useState<CoverCandidate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (deleteTarget) deleteDialog.current?.showModal();
  }, [deleteTarget]);

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteCover(deleteTarget.id);
      deleteDialog.current?.close();
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'The cover could not be deleted. Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  const brand = book.brand;
  const hasReferences = Boolean(brand?.references.length);
  const hasStyle = Boolean(brand?.coverStylePrompt?.trim());
  const ready = Boolean(brand && hasReferences && hasStyle);
  const sources = book.coverSources || [];
  const covers = book.coverCandidates || [];
  const orientation = brand ? coverOrientation(brand.coverWidth, brand.coverHeight) : 'portrait';
  const status = !brand
    ? { tone: 'warning', label: 'Brand needed' }
    : !hasReferences
      ? { tone: 'warning', label: 'References needed' }
      : !hasStyle
        ? { tone: 'warning', label: 'Style needed' }
        : !sources.length
          ? { tone: 'warning', label: 'Images needed' }
          : covers.some((cover) => ['queued', 'queued_v2', 'running', 'running_v2'].includes(cover.status))
            ? { tone: 'brand', label: 'Generating' }
            : covers.some((cover) => cover.selected)
              ? { tone: 'success', label: 'Cover selected' }
              : covers.some((cover) => cover.status === 'succeeded')
                ? { tone: 'success', label: 'Covers ready' }
                : { tone: 'success', label: 'Style ready' };

  const constraintItems = brand ? [
    { label: 'Format', value: `${numberLabel(brand.coverWidth)} × ${numberLabel(brand.coverHeight)} ${brand.coverUnit}` },
    { label: 'Orientation', value: orientation },
    { label: 'Safe margins', value: `top ${numberLabel(brand.safeMarginTop)}, right ${numberLabel(brand.safeMarginRight)}, bottom ${numberLabel(brand.safeMarginBottom)}, left ${numberLabel(brand.safeMarginLeft)} ${brand.safeMarginUnit}` },
    { label: 'Reserved bands', value: 'Keep the full top and bottom safety bands free of text and illustration.' },
  ] : [];

  return (
    <div className="stack">
      <section className="card card-pad stack">
        <div className="card-header compact">
          <div>
            <h2>Create Book Cover</h2>
            <p className="muted">Choose your drawings and series references, review the exact prompts, then compare color covers.</p>
          </div>
          <span className={`status ${status.tone}`}>{status.label}</span>
        </div>

        {!brand ? (
          <div className="notice warning">Select a Brand in <button className="link-button" type="button" onClick={onOpenSettings}>Book settings</button> before generating covers.</div>
        ) : !hasReferences ? (
          <div className="notice warning">This Brand has no reference covers yet. Add them in <Link className="link-button" href="/brands">Brands</Link>, then generate the reusable cover style once for the whole line.</div>
        ) : !hasStyle ? (
          <div className="notice warning">This Brand has reference covers, but no extracted style yet. Open <Link className="link-button" href="/brands">Brands</Link> and click <strong>Generate from references</strong>. The style is created once for the Brand, then every book in this line can use it.</div>
        ) : null}

        {brand ? (
          <section className="cover-context">
            <div className="cover-context-copy">
              <div className="micro">Brand</div>
              <strong>{brand.name}</strong>
              <p className="muted">{brand.references.length} reference {brand.references.length === 1 ? 'cover' : 'covers'}{brand.coverStyleGeneratedAt ? ` · style extracted ${dateLabel(brand.coverStyleGeneratedAt)}` : ''}</p>
            </div>
            {hasReferences ? (
              <div className="brand-reference-grid compact">
                {brand.references.slice(0, 6).map((reference) => (
                  <Image key={reference.id} src={brandReferenceUrl(brand.id, reference.id)} alt={reference.originalName} width={72} height={94} unoptimized style={{ width: '100%', height: 'auto' }} />
                ))}
              </div>
            ) : null}
            <Link className={`button ${hasStyle ? 'ghost' : ''} small`} href="/brands">{hasStyle ? 'Open Brand' : hasReferences ? 'Generate Brand style' : 'Add reference covers'}</Link>
          </section>
        ) : null}

        {brand && hasStyle ? (
          <details className="cover-style-details">
            <summary>Extracted Brand style</summary>
            <textarea value={brand.coverStylePrompt || ''} readOnly aria-label="Extracted brand cover style" />
          </details>
        ) : null}

        {brand ? (
          <div className="cover-constraints">
            {constraintItems.map((item) => (
              <div className="cover-constraint" key={item.label}>
                <div className="micro">{item.label}</div>
                <strong>{item.value}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {ready ? (
          <>
            <div className="field">
              <label htmlFor="cover-book-title">Book title</label>
              <input id="cover-book-title" value={book.title} readOnly />
              <small>Use the cover text fields below to set the exact front-cover wording and line breaks.</small>
            </div>
            <div className="field">
              <span id="cover-sources-label">Cover subject images</span>
              {sources.length ? (
                <div className="cover-source-strip" role="list" aria-labelledby="cover-sources-label">
                  {sources.map((source) => (
                    <div className="cover-source-chip" role="listitem" key={source.candidateId}>
                      <Image src={source.imageUrl} alt={source.subjectName} width={48} height={62} unoptimized />
                      <strong>{source.subjectName}</strong>
                      <button className="icon-button" type="button" onClick={() => onRemoveSource(source.candidateId)} aria-label={`Remove ${source.subjectName} from cover`}>×</button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="notice">
                  {hasReadyInteriorImages
                    ? 'Select one or more ready images on Review.'
                    : 'Generate and convert at least one interior image, then mark it on Review.'}
                  <div className="button-row" style={{ marginTop: 10 }}>
                    <button className="button small" type="button" onClick={onOpenReview}>Open Review</button>
                  </div>
                </div>
              )}
            </div>
            {brand && book.coverDesign ? <CoverEditor key={book.id} bookId={book.id} initialDesign={book.coverDesign} brand={brand} sourceIds={sources.map((s) => s.candidateId)} preparation={book.coverPreparation} onRefresh={onRefresh} /> : null}
          </>
        ) : null}
      </section>

      {covers.length ? (
        <section className="card card-pad stack">
          <div className="card-header compact">
            <div>
              <h2>Generated covers</h2>
              <p className="muted">New covers append to history. Select one as the book cover to use it on Home and download it.</p>
            </div>
            <span className="status success">{covers.filter((cover) => cover.status === 'succeeded').length} ready</span>
          </div>
          <div className="cover-gallery">
            {covers.map((cover) => (
              <article className={`cover-card ${cover.selected ? 'selected' : ''}`} key={cover.id}>
                <div className="row-between">
                  <strong>{cover.sourceSubjectName}</strong>
                  <span className={`status ${cover.status === 'succeeded' ? 'success' : cover.status === 'failed' ? 'danger' : 'warning'}`}>{cover.selected ? 'Selected' : coverStatusLabel(cover.status)}</span>
                </div>
                <div className="row"><ImageModelBadge model={cover.model} /><small>Variant {cover.variantNumber || 1}{cover.width ? ` · ${cover.width} × ${cover.height} px` : ''}</small></div>
                {cover.imageUrl ? (
                  <button type="button" className="cover-image-button" aria-label={`Review ${cover.sourceSubjectName} cover`} onClick={() => setDetailTarget(cover)}><Image src={cover.imageUrl} alt={`${cover.sourceSubjectName} cover`} width={220} height={286} unoptimized style={{ width: '100%', height: 'auto' }} /></button>
                ) : (
                  <div className="candidate-placeholder">
                    {['queued', 'queued_v2', 'running', 'running_v2'].includes(cover.status) ? <span className="spinner dark" /> : null}
                    <span>{coverStatusLabel(cover.status)}</span>
                    {cover.errorMessage ? <small>{cover.errorMessage}</small> : null}
                  </div>
                )}
                <p className="micro">{dateLabel(cover.createdAt)}</p>
                <div className="button-row">
                  {cover.status === 'succeeded' ? (
                    <>
                      <button className={`button small ${cover.selected ? 'secondary' : ''}`} type="button" onClick={() => onSelectCover(cover.selected ? null : cover.id)} disabled={busy}>
                        {cover.selected ? 'Selected' : 'Select as book cover'}
                      </button>
                      <a className="button ghost small" href={`/api/cover-candidates/${cover.id}/download`}>Download</a>
                    </>
                  ) : null}
                  {cover.status === 'failed' ? (
                    <button className="button secondary small" type="button" onClick={() => onRetryCover(cover.id)} disabled={busy}>Retry</button>
                  ) : null}
                  <button
                    className="button danger small"
                    type="button"
                    disabled={busy || ['running', 'running_v2'].includes(cover.status)}
                    title={['running', 'running_v2'].includes(cover.status) ? 'Wait for this cover to finish generating before deleting it.' : undefined}
                    aria-label={`Delete ${cover.sourceSubjectName} cover`}
                    onClick={() => { setDeleteError(null); setDeleteTarget(cover); }}
                  >Delete</button>
                </div>
                {cover.promptUsed ? (
                  <details className="cover-style-details">
                    <summary>Prompt used</summary>
                    <textarea value={cover.promptUsed} readOnly aria-label={`Prompt used for ${cover.sourceSubjectName} cover`} />
                  </details>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
      {detailTarget ? <CoverDetails key={detailTarget.id} cover={detailTarget} onClose={() => setDetailTarget(null)} /> : null}
      <dialog
        ref={deleteDialog}
        className="modal cover-delete-dialog"
        aria-labelledby="delete-cover-title"
        aria-describedby="delete-cover-description"
        onCancel={(event) => { if (deleting) event.preventDefault(); }}
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget ? <div className="stack">
          <h2 id="delete-cover-title">Delete this cover?</h2>
          {deleteTarget.imageUrl ? <Image className="cover-delete-preview" src={deleteTarget.imageUrl} alt={`${deleteTarget.sourceSubjectName} cover to delete`} width={110} height={143} unoptimized /> : null}
          <p><strong>{deleteTarget.sourceSubjectName}</strong> · {dateLabel(deleteTarget.createdAt)}</p>
          <p id="delete-cover-description">This permanently deletes this cover image and its generation history. The source drawing and other covers will be kept.</p>
          {deleteTarget.selected ? <div className="notice warning">This is the selected book cover. Home will use an interior image until you select another cover.</div> : null}
          {deleteError ? <div className="notice danger" role="alert">{deleteError}</div> : null}
          <div className="button-row" style={{ justifyContent: 'flex-end' }}>
            <button className="button secondary" type="button" autoFocus disabled={deleting} onClick={() => deleteDialog.current?.close()}>Cancel</button>
            <button className="button danger" type="button" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting…' : 'Delete cover'}</button>
          </div>
        </div> : null}
      </dialog>
    </div>
  );
}
