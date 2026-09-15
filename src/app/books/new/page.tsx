'use client';

import Link from 'next/link';
import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../components/app-shell';
import { ImageModelSelector } from '../../components/image-models';
import { IMAGE_MODELS } from '@/lib/image-models';

type PreviewSubject = { position?: number; rawSubject: string; constraints?: string; variantNotes?: string };
type ParseNotice = { code: string; message: string; position?: number };
type Preview = {
  format: string;
  subjects: PreviewSubject[];
  detectedTitle?: string;
  detectedDirections?: string;
  warnings: ParseNotice[];
  errors: ParseNotice[];
  needsLlmFallback: boolean;
};
type BrandOption = { id: string; name: string };

function isAiInterpretation(preview: Preview) {
  return preview.format === 'llm' || preview.warnings.some((warning) => warning.code === 'llm_fallback');
}

function formatLabel(format: string) {
  if (format === 'llm') return 'AI interpretation';
  if (format === 'editorial_order') return 'editorial order';
  return format;
}

export default function NewBookPage() {
  const router = useRouter();
  const [step, setStep] = useState<'source' | 'review'>('source');
  const [sourceText, setSourceText] = useState('');
  const [inputFormat, setInputFormat] = useState('auto');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState('Senior-friendly adult coloring book');
  const [globalDirections, setGlobalDirections] = useState('');
  const [brandId, setBrandId] = useState('');
  const [brandOverride, setBrandOverride] = useState('');
  const [variants, setVariants] = useState(3);
  const [imageModels, setImageModels] = useState<string[]>(() => IMAGE_MODELS.map((model) => model.id));
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [emptyTitle, setEmptyTitle] = useState('');
  const [busy, setBusy] = useState<'analyze' | 'create' | 'empty' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetch('/api/image-models', { cache: 'no-store' }).then(async (response) => {
        if (!response.ok) throw new Error('Image models could not be loaded.');
        const payload = await response.json() as { defaultImageModels: string[] };
        setImageModels((current) => current.length ? current : payload.defaultImageModels);
      }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Image models could not be loaded.'));
      void fetch('/api/brands', { cache: 'no-store' }).then(async (response) => {
        const payload = await response.json() as BrandOption[] & { error?: string };
        if (!response.ok) throw new Error(payload.error || 'Brands could not be loaded.');
        setBrands(payload);
        setBrandId((current) => current || payload[0]?.id || '');
      }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Brands could not be loaded.'));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setInputFormat(file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'auto');
    void file.text().then((text) => {
      setSourceText(text);
      setPreview(null);
      setError(null);
    });
  }

  async function analyzeSource() {
    if (!sourceText.trim() || busy) return;
    setBusy('analyze');
    setError(null);
    try {
      const response = await fetch('/api/imports/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceText, inputFormat }),
      });
      const payload = await response.json() as Preview & { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Source analysis failed.');
      setPreview(payload);
      setTitle(payload.detectedTitle || '');
      setGlobalDirections(payload.detectedDirections || '');
      setStep('review');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Source analysis failed.');
    } finally {
      setBusy(null);
    }
  }

  function editPreview(index: number, key: 'rawSubject' | 'constraints' | 'variantNotes', value: string) {
    setPreview((current) => current ? { ...current, subjects: current.subjects.map((subject, subjectIndex) => subjectIndex === index ? { ...subject, [key]: value } : subject) } : null);
  }

  function movePreview(index: number, direction: -1 | 1) {
    setPreview((current) => {
      if (!current) return current;
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.subjects.length) return current;
      const subjects = [...current.subjects];
      [subjects[index], subjects[nextIndex]] = [subjects[nextIndex], subjects[index]];
      return { ...current, subjects };
    });
  }

  function removePreview(index: number) {
    setPreview((current) => current ? { ...current, subjects: current.subjects.filter((_, subjectIndex) => subjectIndex !== index) } : null);
  }

  async function createBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || !title.trim() || preview.errors.length || !preview.subjects.length || !imageModels.length || busy) return;
    setBusy('create');
    setError(null);
    try {
      const response = await fetch('/api/books/from-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          audience,
          globalDirections,
          brandId: brandId || null,
          brandOverride: brandOverride.trim() || null,
          defaultVariantCount: variants,
          imageModels,
          sourceText,
          sourceFormat: preview.format,
          detectedDirections: preview.detectedDirections,
          subjects: preview.subjects,
          warnings: preview.warnings,
          errors: preview.errors,
        }),
      });
      const payload = await response.json() as { book?: { id: string }; error?: string };
      if (!response.ok || !payload.book?.id) throw new Error(payload.error || 'Book could not be created.');
      router.push(`/books/${payload.book.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Book could not be created.');
    } finally {
      setBusy(null);
    }
  }

  async function createEmptyBook() {
    if (!emptyTitle.trim() || busy) return;
    setBusy('empty');
    setError(null);
    try {
      const response = await fetch('/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: emptyTitle, audience, brandId: brandId || null, brandOverride: brandOverride.trim() || null, defaultVariantCount: variants, imageModels: imageModels.length ? imageModels : undefined }),
      });
      const payload = await response.json() as { id?: string; error?: string };
      if (!response.ok || !payload.id) throw new Error(payload.error || 'Book could not be created.');
      router.push(`/books/${payload.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Book could not be created.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell>
      <div className="main-inner">
        <header className="page-header">
          <div>
            <div className="eyebrow">New book</div>
            <h1>{step === 'source' ? 'Start from your source material' : 'Review the interpretation'}</h1>
            <p className="muted">{step === 'source' ? 'Paste the text, CSV or editorial draft you already use. The source will be preserved.' : 'Correct anything the interpretation missed before the book and its image work are created.'}</p>
          </div>
          <Link className="button secondary" href="/">Cancel</Link>
        </header>

        {step === 'source' ? <>
          <section className="card card-pad stack">
            <div className="row-between">
              <div><h2>Source material</h2><p className="muted">The input can be structured or completely free-form.</p></div>
              <span className="status neutral">Step 1 of 2</span>
            </div>
            <div className="field">
              <label htmlFor="new-book-source">Paste your book idea, subject order or CSV</label>
              <textarea id="new-book-source" value={sourceText} onChange={(event) => { setSourceText(event.target.value); setPreview(null); setError(null); }} placeholder={'# Easy Fall Coloring Book for Seniors\n\n1. One large pumpkin...\nShow five or six large sections only.\n\nOr paste CSV with position,subject,constraints,variant_notes.'} style={{ minHeight: 440, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11 }} />
              <small>The original text is saved with the import. It will not be replaced by the interpreted rows.</small>
            </div>
            <div className="button-row" style={{ justifyContent: 'space-between' }}>
              <label className="button secondary" htmlFor="new-book-file">Upload CSV/TXT/MD<input id="new-book-file" type="file" accept=".csv,.txt,.md,.markdown,text/csv,text/plain,text/markdown" onChange={handleFile} hidden /></label>
              <button className="button" type="button" onClick={() => void analyzeSource()} disabled={!sourceText.trim() || busy === 'analyze'}>{busy === 'analyze' ? <><span className="spinner" />Analyzing…</> : 'Analyze source →'}</button>
            </div>
            {error ? <div className="notice danger">{error}</div> : null}
          </section>

          <section className="card card-pad" style={{ marginTop: 16 }}>
            <div className="grid grid-2" style={{ alignItems: 'end' }}>
              <div><h3>Starting without a source?</h3><p className="muted">Create an empty book and add subjects later.</p></div>
              <div className="button-row"><input value={emptyTitle} onChange={(event) => setEmptyTitle(event.target.value)} placeholder="Book title" aria-label="Empty book title" /><button className="button secondary" type="button" onClick={() => void createEmptyBook()} disabled={!emptyTitle.trim() || busy === 'empty'}>{busy === 'empty' ? 'Creating…' : 'Create empty book'}</button></div>
            </div>
          </section>
        </> : null}

        {step === 'review' && preview ? <form className="stack" onSubmit={createBook}>
          <div className="notice warning"><strong>{isAiInterpretation(preview) ? 'AI interpretation' : 'Import interpretation'}.</strong> Review the title and every row below. Nothing has been created yet.</div>
          <section className="card card-pad stack">
            <div className="row-between"><div><h2>Book details</h2><p className="muted">These values become the initial book settings.</p></div><span className="status neutral">Step 2 of 2 · {formatLabel(preview.format)}</span></div>
            <div className="grid grid-2">
              <div className="field"><label htmlFor="interpreted-title">Book title</label><input id="interpreted-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Enter a book title" required /></div>
              <div className="field"><label htmlFor="interpreted-audience">Audience</label><input id="interpreted-audience" value={audience} onChange={(event) => setAudience(event.target.value)} /></div>
            </div>
            <div className="field"><label htmlFor="interpreted-directions">Book-level directions</label><textarea id="interpreted-directions" value={globalDirections} onChange={(event) => setGlobalDirections(event.target.value)} placeholder="Optional directions applied to the whole book." /></div>
            <div className="grid grid-3">
              <div className="field"><label htmlFor="interpreted-brand">Brand / author style</label><select id="interpreted-brand" value={brandId} onChange={(event) => setBrandId(event.target.value)}><option value="">No brand profile</option>{brands.map((brand) => <option value={brand.id} key={brand.id}>{brand.name}</option>)}</select></div>
              <div className="field"><label htmlFor="interpreted-variants">Variants per model</label><select id="interpreted-variants" value={variants} onChange={(event) => setVariants(Number(event.target.value))}>{[1, 2, 3, 4, 5].map((value) => <option value={value} key={value}>{value}</option>)}</select></div>
              <div className="field"><label htmlFor="interpreted-override">Book-specific override</label><input id="interpreted-override" value={brandOverride} onChange={(event) => setBrandOverride(event.target.value)} placeholder="Optional" /></div>
            </div>
            <ImageModelSelector value={imageModels} onChange={setImageModels} variants={variants} subjectCount={preview.subjects.length} showSummary={false} />
          </section>

          <section className="card card-pad stack">
            <div className="row-between"><div><h2>Subjects understood</h2><p className="muted">{preview.subjects.length} subject{preview.subjects.length === 1 ? '' : 's'} will be added. Edit, reorder or remove anything that is wrong.</p></div></div>
            {preview.warnings.length ? <div className="notice warning"><strong>{preview.warnings.length} warning{preview.warnings.length === 1 ? '' : 's'}</strong><ul>{preview.warnings.map((warning, index) => <li key={index}>{warning.message}</li>)}</ul></div> : null}
            {preview.errors.length ? <div className="notice danger"><strong>Resolve these issues before creating the book</strong><ul>{preview.errors.map((item, index) => <li key={index}>{item.message}</li>)}</ul></div> : null}
            <div className="import-preview">{preview.subjects.map((subject, index) => <div className="preview-row" key={index}><span className="subject-position">{String(index + 1).padStart(2, '0')}</span><div className="preview-fields"><input value={subject.rawSubject} onChange={(event) => editPreview(index, 'rawSubject', event.target.value)} aria-label={`Subject ${index + 1}`} /><input value={subject.constraints || ''} onChange={(event) => editPreview(index, 'constraints', event.target.value)} placeholder="Local constraints" aria-label={`Constraints ${index + 1}`} /><input value={subject.variantNotes || ''} onChange={(event) => editPreview(index, 'variantNotes', event.target.value)} placeholder="Variant notes" aria-label={`Variant notes ${index + 1}`} /></div><div className="preview-actions"><button className="icon-button" type="button" onClick={() => movePreview(index, -1)} disabled={index === 0} aria-label={`Move subject ${index + 1} up`}>↑</button><button className="icon-button" type="button" onClick={() => movePreview(index, 1)} disabled={index === preview.subjects.length - 1} aria-label={`Move subject ${index + 1} down`}>↓</button><button className="icon-button" type="button" onClick={() => removePreview(index)} aria-label={`Remove subject ${index + 1}`}>×</button></div></div>)}</div>
          </section>

          <details className="card card-pad"><summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 12 }}>Show original source</summary><pre style={{ whiteSpace: 'pre-wrap', margin: '16px 0 0', color: 'var(--muted-dark)', fontSize: 11, lineHeight: 1.55 }}>{sourceText}</pre></details>
          {error ? <div className="notice danger">{error}</div> : null}
          <div className="sticky-bar"><button className="button secondary" type="button" onClick={() => setStep('source')} disabled={busy === 'create'}>← Back to source</button><button className="button" type="submit" disabled={!title.trim() || preview.errors.length > 0 || !preview.subjects.length || !imageModels.length || busy === 'create'}>{busy === 'create' ? <><span className="spinner" />Creating book…</> : 'Confirm interpretation and create book'}</button></div>
        </form> : null}
      </div>
    </AppShell>
  );
}
