'use client';

import { strToU8, zipSync } from 'fflate';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '../components/app-shell';
import { apiErrorMessage } from '@/lib/client-api';
import { buildMaze, type BuildResult } from '@/lib/maze/build';
import { readSvg, type RasterResult } from '@/lib/maze/raster';
import { SAMPLES } from '@/lib/maze/samples';
import { INITIAL_MAZE_SETTINGS, MAZE_ENGINE_VERSION, MAX_MAZE_SOURCE_BYTES, mazeErrorMessage, mazeObjectName, mazeSettingsSchema, mazeSvgWithSolution, mazeZipName, type MazeSettings } from '@/lib/maze/settings';
import { loadMazeDraft, persistMazeDraft, type MazeDraft } from '@/lib/maze/draft';
import type { Opening } from '@/lib/maze/types';
import { MazePreview, type Endpoint } from './maze-preview';
import { MazeLibrary, MazeSourcePicker, mazeJson, type MazeBook } from './maze-library';

const sampleNames: Record<string, string> = { pesce: 'Fish', ciambella: 'Ring', tagliato: 'Circle', stella: 'Star' };
const initialDraft = (bookId = ''): MazeDraft => ({ title: 'Fish maze', source: SAMPLES[0].svg, sourceName: 'Fish.svg', sourceCandidateId: null, bookId, settings: INITIAL_MAZE_SETTINGS, dirty: false });
type LoadedMaze = { id: string; bookId: string; latestVersion: number; sourceSvg: string; saved: { version: number; title: string; sourceName: string; sourceCandidateId: string | null; engineVersion: string; settings: MazeSettings } };
type RenderedMaze = { signature: string; build: BuildResult; source: string; mode: string; aspect: number };

function fromSaved(value: LoadedMaze): MazeDraft {
  return { title: value.saved.title, source: value.sourceSvg, sourceName: value.saved.sourceName, sourceCandidateId: value.saved.sourceCandidateId, bookId: value.bookId, mazeId: value.id, latestVersion: value.latestVersion, loadedVersion: value.saved.version, settings: mazeSettingsSchema.parse(value.saved.settings), dirty: false };
}

export default function MazePage() {
  const [draft, setDraft] = useState<MazeDraft | null>(null);
  const [books, setBooks] = useState<MazeBook[]>([]);
  const [booksError, setBooksError] = useState('');
  const [booksRefresh, setBooksRefresh] = useState(0);
  const [nameSuggestionStatus, setNameSuggestionStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [nameSuggestionError, setNameSuggestionError] = useState('');
  const [tab, setTab] = useState<'editor' | 'saved'>('editor');
  const [libraryBook, setLibraryBook] = useState('');
  const [rendered, setRendered] = useState<RenderedMaze | null>(null);
  const [renderError, setRenderError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draftWarning, setDraftWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const [selection, setSelection] = useState<Endpoint | null>(null);
  const [zoom, setZoom] = useState(100);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadToken = useRef(0);
  const nameSuggestionToken = useRef(0);
  const cache = useRef<{ source: string; density: number; regionMode: string; raster: RasterResult } | null>(null);
  const liveDraft = useRef<MazeDraft | null>(null);
  const pendingFocus = useRef<Endpoint | null>(null);

  const suggestName = useCallback(async (sourceSvg: string, sourceName: string) => {
    const token = ++nameSuggestionToken.current;
    setNameSuggestionStatus('loading'); setNameSuggestionError('');
    try {
      const response = await fetch('/api/mazes/suggest-name', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceSvg, sourceName }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'The object name could not be suggested.'));
      const objectName = typeof payload.objectName === 'string' ? payload.objectName.trim() : '';
      if (!objectName) throw new Error('The object name could not be read from the response.');
      if (token !== nameSuggestionToken.current) return;
      setDraft(current => current && current.source === sourceSvg && current.sourceName === sourceName
        ? { ...current, suggestedObject: objectName, suggestedObjectApplied: false, dirty: true }
        : current);
      setNameSuggestionStatus('ready');
    } catch (cause) {
      if (token === nameSuggestionToken.current) {
        setNameSuggestionError(cause instanceof Error ? cause.message : 'The object name could not be suggested.');
        setNameSuggestionStatus('error');
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    mazeJson<MazeBook[]>('/api/books', controller.signal).then(value => { if (!controller.signal.aborted) { setBooks(value); setBooksError(''); } }).catch(cause => { if (!controller.signal.aborted) setBooksError(cause instanceof Error ? cause.message : 'Books could not be loaded.'); });
    return () => controller.abort();
  }, [booksRefresh]);

  useEffect(() => {
    let stopped = false;
    async function initialize() {
      const params = new URLSearchParams(window.location.search);
      const bookId = params.get('bookId') || '';
      try {
        let loaded: MazeDraft;
        if (params.get('mazeId')) {
          const saved = await mazeJson<LoadedMaze>(`/api/mazes/${encodeURIComponent(params.get('mazeId')!)}${params.get('version') ? `?version=${encodeURIComponent(params.get('version')!)}` : ''}`);
          const stored = await loadMazeDraft().catch(() => null);
          loaded = !params.has('version') && stored?.mazeId === saved.id && stored.dirty ? stored : fromSaved(saved);
        } else if (params.get('source')) {
          const source = await mazeJson<{ id: string; name: string; source: string; bookId: string }>(`/api/mazes/sources/${encodeURIComponent(params.get('source')!)}`);
          const stored = await loadMazeDraft().catch(() => null);
          loaded = stored?.sourceCandidateId === source.id && stored.dirty ? stored : { ...initialDraft(source.bookId), title: `${source.name} maze`.slice(0, 180), source: source.source, sourceName: `${source.name}.svg`.slice(0, 255), sourceCandidateId: source.id, dirty: true };
        } else {
          const stored = await loadMazeDraft().catch(() => null);
          loaded = stored && (!bookId || stored.bookId === bookId) ? stored : initialDraft(bookId);
        }
        if (!stopped) {
          setDraft(loaded); setLibraryBook(bookId);
          if (!params.has('mazeId') && loaded.dirty && !loaded.suggestedObject) void suggestName(loaded.source, loaded.sourceName);
        }
      } catch (cause) {
        if (!stopped) { setDraft(initialDraft(bookId)); setError(cause instanceof Error ? cause.message : 'This maze could not be loaded.'); }
      }
    }
    void initialize();
    return () => { stopped = true; };
  }, [suggestName]);

  useEffect(() => {
    if (!draft) return;
    liveDraft.current = draft;
    const timer = setTimeout(() => { void persistMazeDraft(draft).catch(() => setDraftWarning('This browser could not keep the draft. Download the maze ZIP before leaving.')); }, 250);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => () => {
    nameSuggestionToken.current += 1;
    if (liveDraft.current) void persistMazeDraft(liveDraft.current).catch(() => {});
  }, []);

  const signature = useMemo(() => draft ? JSON.stringify({ source: draft.source, settings: { ...draft.settings, showSolution: false } }) : '', [draft]);
  useEffect(() => {
    if (!signature) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      setRenderError('');
      try {
        const { source, settings } = JSON.parse(signature) as { source: string; settings: MazeSettings };
        const cached = cache.current;
        const raster = cached?.source === source && cached.density === settings.corridorsAcross && cached.regionMode === settings.regionMode
          ? cached.raster : await readSvg(source, settings.corridorsAcross, settings.regionMode);
        if (stopped) return;
        cache.current = { source, density: settings.corridorsAcross, regionMode: settings.regionMode, raster };
        const build = buildMaze({ ...raster, options: settings });
        if (!build.report.ok || !build.svg) throw new Error(mazeErrorMessage(build.report.message));
        const sheet = new DOMParser().parseFromString(build.svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
        let aspect = raster.viewBox.width / raster.viewBox.height;
        try { if (sheet.width.baseVal.value > 0 && sheet.height.baseVal.value > 0) aspect = sheet.width.baseVal.value / sheet.height.baseVal.value; }
        catch { /* Relative dimensions use the SVG viewBox for preview fitting. */ }
        setRendered({ signature, build, source: raster.artwork.native!.source, mode: raster.artwork.native!.mode, aspect });
      } catch (cause) {
        if (!stopped) { setRendered(null); setSelection(null); setRenderError(mazeErrorMessage(cause instanceof Error ? cause.message : 'The maze could not be generated.')); }
      }
    }, 120);
    return () => { stopped = true; clearTimeout(timer); };
  }, [signature]);

  const ready = Boolean(rendered && rendered.signature === signature && !renderError);
  useEffect(() => {
    if (!ready || !pendingFocus.current) return;
    const which = pendingFocus.current;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`maze-move-${which}`)?.focus({ preventScroll: true });
      pendingFocus.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  useEffect(() => {
    if (!selection) return;
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelection(null);
      document.getElementById(`maze-move-${selection}`)?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  }, [selection]);
  function updateDraft(patch: Partial<MazeDraft>) { setDraft(current => current ? { ...current, ...patch, dirty: true } : current); setNotice(''); }
  function updateSettings(patch: Partial<MazeSettings>) { setDraft(current => current ? { ...current, settings: { ...current.settings, ...patch }, dirty: true } : current); setNotice(''); }
  function newSource(source: string, name: string, bookId?: string, candidateId: string | null = null) {
    const sourceName = name.slice(0, 255);
    setDraft(current => ({ ...initialDraft(bookId ?? current?.bookId), settings: { ...(current?.settings ?? INITIAL_MAZE_SETTINGS), startPosition: undefined, finishPosition: undefined }, title: `${name.replace(/\.svg$/i, '')} maze`.slice(0, 180), source, sourceName, sourceCandidateId: candidateId, suggestedObject: undefined, suggestedObjectApplied: false, dirty: true }));
    setSelection(null); setError(''); setNotice(''); setTab('editor');
    window.history.replaceState(null, '', '/maze');
    void suggestName(source, sourceName);
  }
  async function readFile(file?: File) {
    if (!file || busy) return;
    const token = ++loadToken.current;
    try {
      if (!file.name.toLowerCase().endsWith('.svg') && file.type !== 'image/svg+xml') throw new Error('Choose an SVG file. Bitmap uploads are not supported.');
      if (file.size > MAX_MAZE_SOURCE_BYTES) throw new Error('Choose an SVG smaller than 8 MB.');
      const source = await file.text();
      if (token === loadToken.current) newSource(source, file.name);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The SVG could not be read.'); }
    if (inputRef.current) inputRef.current.value = '';
  }
  async function loadSource(id: string) {
    const token = ++loadToken.current;
    setBusy(true); setError(''); setPicker(false);
    try {
      const source = await mazeJson<{ id: string; name: string; source: string; bookId: string }>(`/api/mazes/sources/${id}`);
      if (token === loadToken.current) newSource(source.source, `${source.name}.svg`, source.bookId, source.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The source could not be loaded.'); }
    finally { if (token === loadToken.current) setBusy(false); }
  }
  async function openSaved(id: string, version?: number) {
    if (busy) return;
    const token = ++loadToken.current;
    setBusy(true); setError('');
    try {
      const loaded = await mazeJson<LoadedMaze>(`/api/mazes/${id}${version ? `?version=${version}` : ''}`);
      if (token !== loadToken.current) return;
      nameSuggestionToken.current += 1; setNameSuggestionStatus('idle'); setNameSuggestionError('');
      setDraft(fromSaved(loaded)); setTab('editor'); setSelection(null);
      setNotice(loaded.saved.engineVersion !== MAZE_ENGINE_VERSION ? 'The preview uses the current maze engine. Saved downloads preserve the original version.' : '');
      window.history.replaceState(null, '', `/maze?mazeId=${id}${version ? `&version=${version}` : ''}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The maze could not be opened.'); }
    finally { if (token === loadToken.current) setBusy(false); }
  }
  function chooseOpening(point: Opening) {
    if (!rendered?.build.openings || !selection) return;
    const openings = rendered.build.openings;
    const which = selection;
    pendingFocus.current = which;
    updateSettings({ startPosition: { x: openings.start.exitX, y: openings.start.exitY }, finishPosition: { x: openings.finish.exitX, y: openings.finish.exitY }, [which === 'start' ? 'startPosition' : 'finishPosition']: { x: point.exitX, y: point.exitY } });
    setSelection(null);
  }
  function selectEndpoint(which: Endpoint | null) {
    if (!ready || busy) return;
    if (!which && selection) document.getElementById(`maze-move-${selection}`)?.focus({ preventScroll: true });
    setSelection(current => current === which ? null : which);
  }
  function downloadZip() {
    if (!ready || !rendered || !draft) return;
    const objectName = mazeObjectName(draft.title);
    const archive = zipSync({
      [`${objectName}-maze.svg`]: strToU8(mazeSvgWithSolution(rendered.build.svg, false)),
      [`${objectName}-solution.svg`]: strToU8(mazeSvgWithSolution(rendered.build.svg, true)),
    }, { level: 6 });
    const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
    const a = document.createElement('a'); a.href = url;
    a.download = mazeZipName(draft.title);
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const settings = draft?.settings ?? INITIAL_MAZE_SETTINGS;
  return <AppShell active="maze"><div className="main-inner maze-inner">
    <header className="page-header maze-header"><div><div className="eyebrow">Activity studio</div><h1>Maze</h1><p className="muted">Turn your SVG artwork into a maze. Keep the drawing, shape the path.</p></div>
      <div className="button-row"><button className="button secondary" disabled={busy} onClick={() => { newSource(SAMPLES[0].svg, 'Fish.svg'); }}>＋ New maze</button></div>
    </header>
    <div className="maze-tabs" role="tablist" aria-label="Maze workspace"><button role="tab" aria-selected={tab === 'editor'} aria-controls="maze-editor" id="maze-editor-tab" className={tab === 'editor' ? 'active' : ''} onClick={() => setTab('editor')}>Editor</button><button role="tab" aria-selected={tab === 'saved'} aria-controls="maze-library" id="maze-library-tab" className={tab === 'saved' ? 'active' : ''} onClick={() => setTab('saved')}>Saved mazes</button><span className="micro">SVG artwork · AI name suggestions</span></div>
    {error ? <div className="notice danger maze-notice" role="alert">{error}</div> : null}
    {notice ? <div className="notice success maze-notice" role="status">{notice}</div> : null}
    {draftWarning ? <div className="notice warning maze-notice" role="status">{draftWarning}</div> : null}
    {booksError ? <div className="notice warning maze-notice" role="alert">{booksError} <button className="button secondary small" onClick={() => setBooksRefresh(value => value + 1)}>Retry books</button></div> : null}
    {tab === 'saved' ? <div id="maze-library" role="tabpanel" aria-labelledby="maze-library-tab" className="stack"><div className="maze-library-toolbar"><h2>Your saved mazes</h2><select aria-label="Filter mazes by book" value={libraryBook} onChange={event => setLibraryBook(event.target.value)}><option value="">All books</option>{books.map(book => <option key={book.id} value={book.id}>{book.title}</option>)}</select></div><MazeLibrary bookId={libraryBook} refresh={0} onOpen={id => void openSaved(id)} /></div> : !draft ? <div className="empty-state" role="status"><span className="spinner dark" /><p className="muted">Opening the maze workspace…</p></div> : <div id="maze-editor" role="tabpanel" aria-labelledby="maze-editor-tab" className="maze-workspace">
      <div className="maze-controls">
        <fieldset disabled={busy} className="maze-fieldset card">
          <section className="maze-control-section"><div className="maze-section-heading"><span>01</span><h2>Source artwork</h2></div>
            <div className="maze-samples" role="group" aria-label="Example shapes">{SAMPLES.map(sample => <button className={`button secondary small ${draft.source === sample.svg ? 'selected' : ''}`} type="button" key={sample.id} data-sample={sample.id} aria-pressed={draft.source === sample.svg} onClick={() => newSource(sample.svg, `${sampleNames[sample.id]}.svg`)}>{sampleNames[sample.id]}</button>)}</div>
            <div className="maze-upload" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void readFile(event.dataTransfer.files[0]); }}><input ref={inputRef} id="maze-file" type="file" accept=".svg,image/svg+xml" className="maze-file-input" onChange={event => void readFile(event.target.files?.[0])} /><label htmlFor="maze-file"><span className="maze-upload-icon" aria-hidden="true">↑</span><strong>Upload SVG</strong><span>or drop a file here · up to 8 MB</span></label></div>
            <button className="button secondary" type="button" onClick={() => setPicker(true)}>Choose a book image</button>
            <p className="micro maze-source-name" title={draft.sourceName}>{draft.sourceName}</p>
            <div className="field"><label htmlFor="maze-region">Maze area</label><select id="maze-region" value={settings.regionMode} onChange={event => { updateSettings({ regionMode: event.target.value as MazeSettings['regionMode'], startPosition: undefined, finishPosition: undefined }); setSelection(null); }}><option value="auto">Automatic</option><option value="interior">Interior of the drawing</option><option value="silhouette">Filled silhouette</option></select><small>Original vectors stay intact. Internal details become obstacles.</small></div>
          </section>
          <section className="maze-control-section"><div className="maze-section-heading"><span>02</span><h2>Shape the path</h2></div>
            <Range id="maze-density" label="Cells along the longest side" value={settings.corridorsAcross} min={8} max={32} onChange={value => updateSettings({ corridorsAcross: value })} />
            <Range id="maze-wall" label="Wall thickness" value={Math.round(settings.wallRatio * 100)} min={12} max={42} suffix="%" onChange={value => updateSettings({ wallRatio: value / 100 })} />
            <Range id="maze-contour" label="Opening spacing" value={Math.round(settings.contourRatio * 100)} min={20} max={70} suffix="%" onChange={value => updateSettings({ contourRatio: value / 100 })} />
            <button className="button secondary" onClick={() => updateSettings({ seed: (settings.seed + 1) >>> 0 })}>↻ New path</button><p className="micro">Path {settings.seed} · Manual opening positions are kept.</p>
          </section>
          <section className="maze-control-section"><div className="maze-section-heading"><span>03</span><h2>Start & finish</h2></div>
            <div className="grid grid-2"><div className="field"><label htmlFor="maze-start-label">Start label</label><input id="maze-start-label" value={settings.startLabel} maxLength={24} onChange={event => updateSettings({ startLabel: event.target.value })} /></div><div className="field"><label htmlFor="maze-finish-label">Finish label</label><input id="maze-finish-label" value={settings.finishLabel} maxLength={24} onChange={event => updateSettings({ finishLabel: event.target.value })} /></div></div>
            <div className="maze-colors">{([['startColor', 'Start'], ['finishColor', 'Finish'], ['solutionColor', 'Solution']] as const).map(([key, label]) => <label key={key} htmlFor={`maze-${key}`}><input id={`maze-${key}`} type="color" value={settings[key]} onChange={event => updateSettings({ [key]: event.target.value })} /><span>{label}</span></label>)}</div>
            <div className="button-row"><button id="maze-move-start" className="button secondary small" disabled={!ready} aria-pressed={selection === 'start'} onClick={() => selectEndpoint('start')}>Move START</button><button id="maze-move-finish" className="button secondary small" disabled={!ready} aria-pressed={selection === 'finish'} onClick={() => selectEndpoint('finish')}>Move FINISH</button><button className="button ghost small" disabled={!ready} onClick={() => { updateSettings({ startPosition: undefined, finishPosition: undefined }); setSelection(null); }}>Reset positions</button></div>
            <p className="micro" aria-live="polite">{selection ? `Choose a highlighted ${selection.toUpperCase()} position. Arrow keys move between points; Enter selects; Escape cancels.` : settings.startPosition || settings.finishPosition ? 'Custom openings. Their positions are retained when you generate a new path.' : 'Openings are suggested automatically. Click a label on the preview to move it.'}</p>
          </section>
        </fieldset>
        <section className="card card-pad stack"><div className="maze-section-heading"><span>04</span><h2>Keep this maze</h2></div>
          <p className="micro">Book saving is paused. The image name stays as the default. AI identifies the shape and suggests a name automatically; apply it only if you want to.</p>
          {nameSuggestionStatus === 'loading' ? <p className="notice" role="status">Identifying the shape and suggesting a name…</p> : null}
          {nameSuggestionStatus === 'error' ? <div className="notice warning" role="status"><p>AI could not suggest a name: {nameSuggestionError}</p><button className="button secondary small" type="button" disabled={busy} onClick={() => void suggestName(draft.source, draft.sourceName)}>Try again</button></div> : null}
          {draft.suggestedObject ? <><p className="notice success" role="status">AI identifies this shape as <strong>{draft.suggestedObject}</strong>.</p><button className="button secondary" type="button" disabled={busy || draft.suggestedObjectApplied} onClick={() => updateDraft({ title: `${draft.suggestedObject} maze`.slice(0, 180), suggestedObjectApplied: true })}>{draft.suggestedObjectApplied ? 'Suggested name applied' : 'Apply suggested name'}</button></> : null}
          <div className="field"><label htmlFor="maze-title">Object name</label><input id="maze-title" value={draft.title.trim().replace(/\s+maze$/i, '')} maxLength={180} disabled={busy} onChange={event => { const name = event.target.value.trim(); updateDraft({ title: name ? `${name} maze`.slice(0, 180) : '', suggestedObjectApplied: false }); }} /><small>The download name will be <strong>{mazeZipName(draft.title)}</strong>.</small></div>
          <button className="button" type="button" disabled={!ready || busy || !draft.title.trim()} onClick={downloadZip}>↓ Download maze ZIP</button>
          {draft.mazeId && draft.latestVersion ? <><div className="maze-version-row"><label htmlFor="maze-version">Saved version</label><select id="maze-version" disabled={busy} value={draft.loadedVersion} onChange={event => void openSaved(draft.mazeId!, Number(event.target.value))}>{Array.from({ length: draft.latestVersion }, (_, index) => draft.latestVersion! - index).map(version => <option key={version} value={version}>v{version}{version === draft.latestVersion ? ' · latest' : ''}</option>)}</select><a className="button ghost small" href={`/api/mazes/${draft.mazeId}/versions/${draft.loadedVersion}/download`}>Download saved ZIP</a></div><p className="micro">Saved history remains available. The editor ZIP uses the current preview; the saved ZIP preserves this version.</p></> : null}
        </section>
      </div>
      <section className="maze-canvas card" aria-label="Maze preview">
        <div className="maze-canvas-toolbar"><div className="button-row"><span className={`status ${ready ? 'success' : renderError ? 'danger' : 'neutral'}`}>{ready ? 'Unique path' : renderError ? 'Adjust the source' : 'Preparing…'}</span><span className="micro">Vector SVG</span></div><div className="maze-zoom"><button className="icon-button" aria-label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(value => Math.max(50, value - 25))}>−</button><button className="button ghost small" aria-label="Fit preview" onClick={() => setZoom(100)}>{zoom}%</button><button className="icon-button" aria-label="Zoom in" disabled={zoom >= 200} onClick={() => setZoom(value => Math.min(200, value + 25))}>＋</button></div></div>
      <div className="maze-canvas-options"><label><input id="maze-solution" type="checkbox" disabled={busy} checked={settings.showSolution} onChange={event => updateSettings({ showSolution: event.target.checked })} /> Show solution in preview</label></div>
        {selection ? <div className="notice maze-opening-help" role="status">Choose a highlighted point for {selection.toUpperCase()}. <button className="button ghost small" onClick={() => selectEndpoint(null)}>Cancel</button></div> : null}
        <div className={`maze-paper-scroll ${!ready && !renderError ? 'maze-updating' : ''}`} aria-busy={!ready && !renderError}>
          {renderError ? <div className="empty-state" role="alert"><div className="empty-icon">▧</div><h3>Adjust the maze</h3><p className="muted">{renderError}</p></div> : rendered ? <div className="maze-paper" style={{ width: `${zoom}%`, maxWidth: `calc(var(--maze-fit-height) * ${rendered.aspect} * ${zoom / 100})` }}><MazePreview result={rendered.build} showSolution={settings.showSolution} selection={selection} onSelect={selectEndpoint} onChoose={chooseOpening} startColor={settings.startColor} finishColor={settings.finishColor} /></div> : <div className="empty-state" role="status"><span className="spinner dark" /><p className="muted">Preparing the maze…</p></div>}
        </div>
        <footer className="maze-canvas-footer" id="maze-report" aria-live="polite">{ready && rendered ? <><div className="maze-report-values"><span><strong>{rendered.build.report.cells}</strong> cells</span><span><strong>{rendered.build.report.corridorWidth}</strong> corridor width <span className="micro">(SVG units)</span></span><span>{rendered.mode === 'interior' ? 'Interior of the drawing' : 'Filled silhouette'}</span></div><p className="micro">Original artwork preserved. Details stay visible; the solution avoids internal obstacles.</p></> : <p className="micro">{renderError ? 'Try another area mode or adjust the density.' : 'The preview updates as you change the settings.'}</p>}</footer>
      </section>
    </div>}
    {picker ? <MazeSourcePicker books={books} bookId={draft?.bookId || ''} onClose={() => setPicker(false)} onChoose={id => void loadSource(id)} /> : null}
  </div></AppShell>;
}

function Range({ id, label, value, min, max, suffix = '', onChange }: { id: string; label: string; value: number; min: number; max: number; suffix?: string; onChange: (value: number) => void }) {
  return <div className="maze-range field"><label htmlFor={id}>{label}<output htmlFor={id}>{value}{suffix}</output></label><input id={id} type="range" min={min} max={max} step={1} value={value} onChange={event => onChange(Number(event.target.value))} /></div>;
}
