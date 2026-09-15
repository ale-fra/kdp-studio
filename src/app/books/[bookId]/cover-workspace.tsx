'use client';

import Image from 'next/image';
import Link from 'next/link';
import { coverOrientation } from '@/lib/cover-prompt';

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
  if (status === 'queued') return 'Queued';
  if (status === 'running') return 'Generating';
  if (status === 'succeeded') return 'Ready';
  if (status === 'failed') return 'Failed';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

export function CoverWorkspace({
  book,
  coverBrief,
  hasReadyInteriorImages,
  busy,
  onBriefChange,
  onRemoveSource,
  onGenerate,
  onSelectCover,
  onRetryCover,
  onOpenSettings,
  onOpenReview,
}: {
  book: CoverBook;
  coverBrief: string;
  hasReadyInteriorImages: boolean;
  busy: boolean;
  onBriefChange: (value: string) => void;
  onRemoveSource: (candidateId: string) => void;
  onGenerate: () => void;
  onSelectCover: (id: string | null) => void;
  onRetryCover: (id: string) => void;
  onOpenSettings: () => void;
  onOpenReview: () => void;
}) {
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
          : covers.some((cover) => cover.status === 'queued' || cover.status === 'running')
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
            <p className="muted">Pick ready images on Review, then generate one color cover for each drawing. Brand style, title, format and margins stay on the server.</p>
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
              <small>Prefilled from the book and included verbatim. Change it in Book settings if needed.</small>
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
            <div className="field">
              <label htmlFor="cover-brief">Cover description</label>
              <textarea id="cover-brief" value={coverBrief} onChange={(event) => onBriefChange(event.target.value)} placeholder="Soft pastel winter background, calm seasonal details, generous negative space…" />
              <small>Optional. Put atmosphere, decorations or composition notes here.</small>
            </div>
            <div className="button-row">
              <button className="button" type="button" onClick={onGenerate} disabled={busy || !sources.length}>
                {busy ? <><span className="spinner" />Generating covers…</> : 'Generate covers'}
              </button>
            </div>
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
                {cover.imageUrl ? (
                  <Image src={cover.imageUrl} alt={`${cover.sourceSubjectName} cover`} width={220} height={286} unoptimized style={{ width: '100%', height: 'auto' }} />
                ) : (
                  <div className="candidate-placeholder">
                    {cover.status === 'queued' || cover.status === 'running' ? <span className="spinner dark" /> : null}
                    <span>{coverStatusLabel(cover.status)}</span>
                    {cover.errorMessage ? <small>{cover.errorMessage}</small> : null}
                  </div>
                )}
                <p className="micro">{dateLabel(cover.createdAt)}</p>
                <div className="button-row">
                  {cover.status === 'succeeded' ? (
                    <>
                      <button className={`button small ${cover.selected ? 'secondary' : ''}`} type="button" onClick={() => onSelectCover(cover.selected ? null : cover.id)}>
                        {cover.selected ? 'Selected' : 'Select as book cover'}
                      </button>
                      <a className="button ghost small" href={`/api/cover-candidates/${cover.id}/download`}>Download</a>
                    </>
                  ) : null}
                  {cover.status === 'failed' ? (
                    <button className="button secondary small" type="button" onClick={() => onRetryCover(cover.id)}>Retry</button>
                  ) : null}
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
    </div>
  );
}
