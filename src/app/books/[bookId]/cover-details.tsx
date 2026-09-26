'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '@/lib/client-api';
import type { CoverSnapshot } from '@/lib/cover-design';

type Details = {
  promptUsed: string; provider: string | null; model: string | null;
  snapshot: Omit<CoverSnapshot, 'inputs'> & { inputs: Array<Omit<CoverSnapshot['inputs'][number], 'path'>> } | null;
  outputMetadata: { returnedWidth?: number; returnedHeight?: number; reportedQuality?: string; reportedModel?: string; safeArea?: string; warnings?: string[] } | null;
};
export function CoverDetails({ cover, onClose }: { cover: { id: string; imageUrl: string | null; sourceSubjectName: string; width?: number | null; height?: number | null; hasLayout?: boolean }; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    void fetch(`/api/cover-candidates/${cover.id}`, { signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(data));
      setDetail(data);
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load cover details.'); });
    return () => controller.abort();
  }, [cover.id]);
  return <dialog className="modal cover-review-dialog" ref={dialog} aria-labelledby="cover-detail-title" onClose={onClose}>
    <div className="stack">
      <div className="row-between"><h2 id="cover-detail-title">{cover.sourceSubjectName} cover</h2><button className="button secondary small" onClick={() => dialog.current?.close()}>Close</button></div>
      {error ? <div className="notice danger">{error}</div> : null}
      <div className="cover-review-grid">
        <div className="stack"><button className="button secondary small" onClick={() => setZoom(!zoom)}>{zoom ? 'Fit cover' : 'View at 100%'}</button><div style={{ overflow: 'auto', maxHeight: '75vh' }}>{cover.imageUrl ? <Image src={cover.imageUrl} alt="Full cover" width={cover.width || 1024} height={cover.height || 1328} unoptimized style={{ width: zoom ? (cover.width || 1024) : '100%', maxWidth: zoom ? 'none' : '100%', height: 'auto' }} /> : null}</div></div>
        <div className="stack">
          {cover.imageUrl ? <div><div className="micro">Thumbnail review</div><Image src={cover.imageUrl} alt="Cover at thumbnail size" width={140} height={181} style={{ width: 140, height: 'auto' }} unoptimized /></div> : null}
          {detail ? <>
            <p><strong>{detail.model || 'Model not recorded'}</strong><br />{detail.snapshot ? `${detail.snapshot.design.settings.quality} quality requested · ${detail.snapshot.requestedSize} px requested` : 'Historical cover: generation settings were not recorded.'}<br />{detail.outputMetadata?.returnedWidth ? `${detail.outputMetadata.returnedWidth} × ${detail.outputMetadata.returnedHeight} px returned` : ''}</p>
            {detail.snapshot && detail.outputMetadata?.reportedQuality && detail.outputMetadata.reportedQuality !== detail.snapshot.design.settings.quality ? <div className="notice warning">Provider reported {detail.outputMetadata.reportedQuality} quality; {detail.snapshot.design.settings.quality} was requested.</div> : null}
            {detail.outputMetadata?.reportedModel && detail.outputMetadata.reportedModel !== detail.model ? <div className="notice warning">Provider reported model {detail.outputMetadata.reportedModel}; {detail.model} was requested.</div> : null}
            {detail.snapshot && !detail.outputMetadata?.reportedQuality ? <small className="muted">The provider did not confirm the quality setting.</small> : null}
            {detail.outputMetadata?.warnings?.map((warning) => <div className="notice warning" key={warning}>{warning}</div>)}
            <p className="muted">{detail.outputMetadata?.safeArea || 'Review safe margins visually.'} Check wording, illustration detail and print output before publication.</p>
            {detail.snapshot ? <details open><summary>Saved design and references</summary><p>{detail.snapshot.brandName} · {detail.snapshot.design.settings.mode === 'series' ? 'Series layout' : 'Full cover'}</p><dl className="cover-copy-values">{[
              ['Title', detail.snapshot.design.content.titleLines.join('\n')], ['Subtitle / audience', detail.snapshot.design.content.subtitle], ['Footer / badge', detail.snapshot.design.content.footer], ['Author', detail.snapshot.design.content.author],
            ].filter(([, text]) => Boolean(text)).map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl><div className="brand-reference-grid compact">{detail.snapshot.inputs.map((input, index) => <div key={input.id}><Image src={`/api/cover-candidates/${cover.id}/inputs/${index}`} alt={`${input.role}: ${input.label}`} width={100} height={130} unoptimized style={{ width: '100%', height: 'auto' }} /><small>{input.role === 'reference' ? 'Series reference' : 'Subject drawing'} · {input.label}</small></div>)}</div></details> : null}
            <details><summary>Exact prompt sent</summary><pre>{detail.promptUsed}</pre></details>
          </> : <p className="muted">Loading saved design…</p>}
          <div className="button-row"><a className="button small" href={`/api/cover-candidates/${cover.id}/download`}>Download PNG</a>{cover.hasLayout ? <a className="button secondary small" href={`/api/cover-candidates/${cover.id}/layout`}>Download editable SVG</a> : null}</div>
        </div>
      </div>
    </div>
  </dialog>;
}
