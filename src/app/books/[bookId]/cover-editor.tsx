'use client';

import { useEffect, useState } from 'react';
import { apiErrorMessage, mutationFetch } from '@/lib/client-api';
import { coverDesignSchema, coverRequestSize, type CoverDesign, type CoverGeometry, type CoverPreparation } from '@/lib/cover-design';
import { ImageModelSelector } from '../../components/image-models';
import { CoverLayoutFields } from '../../components/cover-layout-fields';
import Image from 'next/image';

export type PublicPreparation = Omit<CoverPreparation, 'prompts'> & { prompts: Array<Omit<CoverPreparation['prompts'][number], 'snapshot'>> };
export type CoverPreparationState = { id: string; status: string; error: string | null; stale: boolean; result: PublicPreparation | null };

export function CoverEditor({ bookId, initialDesign, brand, sourceIds, preparation, onRefresh }: {
  bookId: string; initialDesign: CoverDesign; brand: CoverGeometry & { references: { id: string; originalName: string }[] };
  sourceIds: string[]; preparation: CoverPreparationState | null; onRefresh: () => Promise<void>;
}) {
  const [design, setDesign] = useState(initialDesign);
  const [edits, setEdits] = useState<{ id: string; values: Record<string, string> }>({ id: '', values: {} });
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; design: string } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const prepared = preparation?.result;
  const pending = pendingId || (preparation && ['queued', 'running'].includes(preparation.status) ? preparation.id : null);
  const changed = !prepared || JSON.stringify(design) !== JSON.stringify(prepared.design) || sourceIds.join('|') !== prepared.prompts.map((p) => p.sourceCandidateId).join('|');
  const stale = changed || preparation?.stale;
  const prompts = prepared?.prompts.map((p) => ({ ...p, prompt: edits.id === prepared.id ? edits.values[p.sourceCandidateId] ?? p.prompt : p.prompt })) || [];
  const total = sourceIds.length * design.settings.models.length * design.settings.variantCount;
  let size = '';
  try { size = coverRequestSize(brand, design.settings.resolution); } catch { /* Validated on submission. */ }

  function change(next: CoverDesign) { setDesign(next); setReviewed(false); setNotice(null); }
  async function post(path: string, body: unknown) {
    const response = await mutationFetch(path, 'POST', body);
    const result = await response.json();
    if (!response.ok) throw new Error(apiErrorMessage(result));
    return result;
  }

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/operations/${pending}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(apiErrorMessage(data));
        if (['completed', 'failed'].includes(data.status)) {
          if (stopped) return;
          setPendingId(null);
          if (data.status === 'failed') setError(data.error?.message || 'Cover preparation failed.');
          await onRefresh();
          return;
        }
      } catch (cause) { if (!stopped) setError(cause instanceof Error ? cause.message : 'Could not refresh cover preparation.'); }
      if (!stopped) timer = setTimeout(() => void poll(), 2000);
    };
    timer = setTimeout(() => void poll(), 1000);
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, [pending, onRefresh]);

  async function prepare(method: 'prepared' | 'manual') {
    setBusy(true); setError(null); setReviewed(false); setNotice(null);
    try {
      const checked = coverDesignSchema.parse(design);
      const result = await post(`/api/books/${bookId}/cover/prepare`, { design: checked, method });
      setPendingId(result.operationId);
      await onRefresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not prepare covers.'); }
    finally { setBusy(false); }
  }

  async function generate() {
    if (!prepared || !reviewed || stale) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await post(`/api/books/${bookId}/cover/generate`, { preparationId: prepared.id, approved: true, design,
        prompts: prompts.map(({ sourceCandidateId, prompt }) => ({ sourceCandidateId, prompt })),
      });
      setReviewed(false);
      setNotice(`${result.coverCandidateIds.length} ${result.coverCandidateIds.length === 1 ? 'cover' : 'covers'} added. Your reviewed prompts and references have been preserved.`);
      await onRefresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not generate covers.'); }
    finally { setBusy(false); }
  }

  async function previewLayout() {
    setBusy(true); setError(null);
    try {
      const response = await mutationFetch(`/api/books/${bookId}/cover/preview`, 'POST', { design: coverDesignSchema.parse(design) });
      if (!response.ok) throw new Error(apiErrorMessage(await response.json()));
      setPreview({ url: URL.createObjectURL(await response.blob()), design: JSON.stringify(design) });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not preview the layout.'); }
    finally { setBusy(false); }
  }

  return <section className="stack cover-editor" aria-label="Cover design and prompts">
    <fieldset disabled={busy || Boolean(pending)} className="stack">
      <legend>Cover text</legend>
      <div className="field"><label htmlFor="cover-title-lines">Title — one line per row</label><textarea id="cover-title-lines" rows={3} value={design.content.titleLines.join('\n')} onChange={(e) => change({ ...design, content: { ...design.content, titleLines: e.target.value.split('\n') } })} /><small>Set the exact wording and line breaks for the front cover.</small></div>
      <div className="cover-editor-grid">
        {(['subtitle', 'footer', 'author'] as const).map((key) => <div className="field" key={key}><label htmlFor={`cover-${key}`}>{key === 'subtitle' ? 'Subtitle / audience' : key === 'footer' ? 'Footer / badge' : 'Author'}</label><input id={`cover-${key}`} value={design.content[key]} onChange={(e) => change({ ...design, content: { ...design.content, [key]: e.target.value } })} placeholder={key === 'footer' ? 'LARGE PRINT' : key === 'subtitle' ? 'for Seniors' : 'Author name'} /></div>)}
      </div>
      <div className="field"><label htmlFor="cover-brief">Cover direction</label><textarea id="cover-brief" value={design.brief} onChange={(e) => change({ ...design, brief: e.target.value })} placeholder="Pastel palette, mostly flat colors, thick outlines, generous breathing room…" /></div>
      <fieldset><legend>Reference covers sent with each image request</legend><div className="stack">{brand.references.map((r) => <label className="cover-check" key={r.id}><input type="checkbox" checked={design.referenceIds.includes(r.id)} onChange={(e) => change({ ...design, referenceIds: e.target.checked ? [...design.referenceIds, r.id] : design.referenceIds.filter((id) => id !== r.id) })} />{r.originalName}</label>)}</div><small>Select one to six covers. The subject drawing is attached separately.</small></fieldset>
      <div className="cover-editor-grid">
        <div className="field"><label htmlFor="cover-mode">Composition</label><select id="cover-mode" value={design.settings.mode} onChange={(e) => change({ ...design, settings: { ...design.settings, mode: e.target.value as 'full' | 'series' } })}><option value="full">Generate full cover</option><option value="series">Series layout · fixed typography</option></select></div>
        <div className="field"><label htmlFor="cover-quality">Cover quality</label><select id="cover-quality" value={design.settings.quality} onChange={(e) => change({ ...design, settings: { ...design.settings, quality: e.target.value as CoverDesign['settings']['quality'] } })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Draft · low</option></select></div>
        <div className="field"><label htmlFor="cover-resolution">Generation resolution</label><select id="cover-resolution" value={design.settings.resolution} onChange={(e) => change({ ...design, settings: { ...design.settings, resolution: e.target.value as 'standard' | 'large' } })}><option value="standard">Standard</option><option value="large">Large</option></select><small>{size} px requested. Returned dimensions remain visible.</small></div>
        <div className="field"><label htmlFor="cover-variants">Variants per drawing, per model</label><select id="cover-variants" value={design.settings.variantCount} onChange={(e) => change({ ...design, settings: { ...design.settings, variantCount: Number(e.target.value) } })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></div>
      </div>
      <ImageModelSelector value={design.settings.models} variants={design.settings.variantCount} showSummary={false} onChange={(models) => change({ ...design, settings: { ...design.settings, models: models as CoverDesign['settings']['models'] } })} />
      {design.settings.mode === 'series' ? <details open className="cover-style-details"><summary>Series layout for this book</summary><div className="stack"><p className="muted">Typography and placement are rendered from these settings. Only the central artwork is generated.</p><CoverLayoutFields value={design.layout} prefix="book-layout" onChange={(layout) => change({ ...design, layout })} /><button className="button secondary" type="button" disabled={!sourceIds.length} onClick={() => void previewLayout()}>Preview layout with source drawing</button>{preview && preview.design === JSON.stringify(design) ? <Image className="cover-template-preview" src={preview.url} alt="Series layout preview using the original source drawing" width={850} height={1100} unoptimized /> : null}</div></details> : null}
    </fieldset>
    <p className="muted">{sourceIds.length} {sourceIds.length === 1 ? 'drawing' : 'drawings'} × {design.settings.models.length} {design.settings.models.length === 1 ? 'model' : 'models'} × {design.settings.variantCount} {design.settings.variantCount === 1 ? 'variant' : 'variants'} = <strong>{total} {total === 1 ? 'cover' : 'covers'}</strong>.</p>
    {error || preparation?.error ? <div className="notice danger" role="alert">{error || preparation?.error}</div> : null}
    {notice ? <div className="notice success" role="status">{notice}</div> : null}
    {stale && prepared ? <div className="notice warning">Inputs changed. Prepare the prompts again before generating.</div> : null}
    <div className="button-row"><button className="button secondary" disabled={busy || Boolean(pending) || !sourceIds.length} onClick={() => void prepare('prepared')}>{pending ? 'Preparing prompts…' : 'Prepare prompts'}</button><button className="button ghost" disabled={busy || Boolean(pending) || !sourceIds.length} onClick={() => void prepare('manual')}>Use my own prompts</button></div>
    {prepared && !pending ? <div className="stack">
      <h3>Review the exact prompts</h3><p className="muted">Edits are sent verbatim. For a full cover, include all required text. Series layout prompts describe artwork only.</p>
      {prompts.map((p) => <div className="field" key={p.sourceCandidateId}>
        <label htmlFor={`cover-prompt-${p.sourceCandidateId}`}>{p.sourceSubjectName} · {p.method === 'fallback' ? 'Fallback draft' : p.method === 'manual' ? 'Your prompt' : 'Prepared draft'}</label>
        {p.warning ? <div className="notice warning">{p.warning}</div> : null}
        <textarea id={`cover-prompt-${p.sourceCandidateId}`} className="cover-prompt-editor" value={p.prompt} disabled={busy || Boolean(stale)} onChange={(e) => { setEdits({ id: prepared.id, values: { ...(edits.id === prepared.id ? edits.values : {}), [p.sourceCandidateId]: e.target.value } }); setReviewed(false); }} />
      </div>)}
      <label className="cover-check"><input type="checkbox" checked={reviewed && !stale} disabled={Boolean(stale) || busy || prompts.some((p) => !p.prompt.trim())} onChange={(e) => setReviewed(e.target.checked)} />I reviewed these prompts, cover text, references and settings.</label>
      <button className="button" disabled={busy || Boolean(stale) || !reviewed || !total} onClick={() => void generate()}>{busy ? 'Working…' : `Generate ${total} ${total === 1 ? 'cover' : 'covers'}`}</button>
    </div> : null}
  </section>;
}
