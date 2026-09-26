'use client';

import Image from 'next/image';
import { apiErrorMessage, mutationFetch } from '@/lib/client-api';
import Link from 'next/link';
import { ChangeEvent, FormEvent, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { bookNavDefaultSection, bookNavGroup, bookSectionUrl, isBookSection, type BookNavGroup, type BookSection, type BookReviewFilter, type BookProgress } from '@/lib/book-summary';
import { convertExportSize, DEFAULT_EXPORT_SIZE, EXPORT_SIZE_UNITS, formatExportSizeValue, normalizeExportSize, type ExportSizeUnit } from '@/lib/export-size';
import { IMAGE_MODELS, generationSummary, imageModelPresentation } from '@/lib/image-models';
import { ImageModelBadge, ImageModelSelector } from '../../components/image-models';
import { AppShell } from '../../components/app-shell';
import { CoverWorkspace } from './cover-workspace';
import type { CoverDesign } from '@/lib/cover-design';
import type { CoverPreparationState } from './cover-editor';

type Variant = { id: string; variantNumber: number; prompt: string };
type PromptRevision = { id: string; revisionNumber: number; status: string; canonicalPrompt: string; variantCount: number; variants: Variant[]; preparationMethod: string; createdAt: string };
type Candidate = { id: string; batchId: string; variantNumber: number; promptUsed?: string; workingPrompt?: string; status: string; imageUrl: string | null; errorMessage: string | null; provider?: string | null; model: string | null; createdAt: string; batch: { id: string; name: string; status: string; createdAt: string } };
type Subject = { id: string; position: number; rawSubject: string; normalizedName: string; constraints: string | null; variantNotes: string | null; status: string; warnings: Array<{ message?: string }> | null; promptError: string | null; currentPromptRevision: Pick<PromptRevision, 'id' | 'revisionNumber' | 'status' | 'variantCount'> | null; revisionCount: number; candidateCount: number; candidatesNextCursor: string | null; candidates: Candidate[]; finalSelection: { candidateId: string; candidate?: Candidate } | null };
type Batch = { imageModels: string[]; model: string | null; id: string; name: string; status: string; variantCount: number; subjectCount: number; candidateCount: number; completedCount: number; failedCount: number; createdAt: string; startedAt: string | null; completedAt: string | null };
type ExportMode = 'finals' | 'all';
type BookExport = { status: string; errorMessage: string | null; id: string; version: number; exportMode: ExportMode; profile: string; includedCount: number; missingCount: number; bytes: number; createdAt: string };
type BrandOption = { id: string; name: string };
type BookBrandReference = { id: string; originalName: string; contentType: string; width: number; height: number; bytes: number; position: number; createdAt: string; updatedAt: string };
type BookBrand = { id: string; name: string; artDirectorPrompt: string; description: string | null; coverWidth: number; coverHeight: number; coverUnit: string; safeMarginTop: number; safeMarginRight: number; safeMarginBottom: number; safeMarginLeft: number; safeMarginUnit: string; coverStylePrompt: string | null; coverStyleGeneratedAt: string | null; references: BookBrandReference[] };
type CoverSource = { candidateId: string; subjectId: string; subjectName: string; imageUrl: string };
type CoverCandidate = { id: string; status: string; sourceCandidateId: string; sourceSubjectName: string; imageUrl: string | null; selected: boolean; errorMessage: string | null; createdAt: string; promptUsed: string };
type Book = { coverDesign: CoverDesign | null; coverPreparation: CoverPreparationState | null; imageModels: string[]; id: string; title: string; audience: string | null; brandId: string | null; brand: BookBrand | null; brandOverride: string | null; coverSubject: string | null; coverBrief: string | null; coverPrompt: string | null; coverPromptGeneratedAt: string | null; coverPromptStale: boolean; coverSources: CoverSource[]; coverCandidates: CoverCandidate[]; selectedCoverId: string | null; defaultVariantCount: number; outputProfile: string; status: string; lastActivityAt: string; subjects: Subject[]; batches: Batch[]; exports: BookExport[]; progress: BookProgress; counts: { approvedSubjects: number; missingPrompts: number; exportableFinals: number; exportableSubjects: number } };
type Preview = { format: string; detectedTitle?: string; detectedDirections?: string; subjects: Array<{ position?: number; rawSubject: string; constraints?: string; variantNotes?: string }>; warnings: Array<{ code: string; message: string; position?: number }>; errors: Array<{ code: string; message: string; position?: number }>; needsLlmFallback: boolean };
type LightboxState = { subject: Subject; candidate: Candidate };
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type GenerateMoreState = { subject: Subject; candidate: Candidate; messages: ChatMessage[]; proposedPrompt: string; ready: boolean; imageModels: string[] };
type ExportSizeDraft = { width: string; height: string; unit: ExportSizeUnit };

const defaultExportSizeDraft: ExportSizeDraft = {
  width: String(DEFAULT_EXPORT_SIZE.width),
  height: String(DEFAULT_EXPORT_SIZE.height),
  unit: DEFAULT_EXPORT_SIZE.unit,
};

const contentSections: Array<{ id: BookSection; label: string }> = [
  { id: 'subjects', label: 'Subjects' },
  { id: 'prompts', label: 'Prompt studio' },
  { id: 'generate', label: 'Generation' },
  { id: 'review', label: 'Review gallery' },
  { id: 'exports', label: 'Exports' },
];

function BookMenu({ tab, onSelect }: { tab: BookSection; onSelect: (section: BookSection) => void }) {
  const { bookId } = useParams<{ bookId: string }>();
  const group = bookNavGroup(tab);

  function selectGroup(nextGroup: BookNavGroup) {
    if (group === nextGroup) return;
    onSelect(bookNavDefaultSection(nextGroup));
  }

  return (
    <nav className="book-menu" aria-label="Book sections">
      <button type="button" className={`book-menu-item ${tab === 'overview' ? 'active' : ''}`} aria-current={tab === 'overview' ? 'page' : undefined} onClick={() => onSelect('overview')}>Overview</button>
      <div className={`book-menu-group ${group === 'cover' ? 'current' : ''}`} role="group" aria-label="Book cover">
        <button type="button" className={`book-menu-parent ${group === 'cover' ? 'current' : ''}`} aria-expanded="true" onClick={() => selectGroup('cover')}>Book cover</button>
        <div className="book-menu-children">
          <button type="button" className={`book-menu-item book-menu-child ${tab === 'cover' ? 'active' : ''}`} aria-current={tab === 'cover' ? 'page' : undefined} onClick={() => onSelect('cover')}>Cover</button>
        </div>
      </div>
      <div className={`book-menu-group ${group === 'content' ? 'current' : ''}`} role="group" aria-label="Book content">
        <button type="button" className={`book-menu-parent ${group === 'content' ? 'current' : ''}`} aria-expanded="true" onClick={() => selectGroup('content')}>Book content</button>
        <div className="book-menu-children">
          {contentSections.map((item) => (
            <button key={item.id} type="button" className={`book-menu-item book-menu-child ${tab === item.id ? 'active' : ''}`} aria-current={tab === item.id ? 'page' : undefined} onClick={() => onSelect(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>
      <Link className="book-menu-item" href={`/maze?bookId=${bookId}`}>Maze</Link>
    </nav>
  );
}

function statusClass(status: string) {
  if (['selected', 'completed', 'succeeded', 'ready'].includes(status)) return 'success';
  if (['needs_attention', 'failed', 'cancelled'].includes(status)) return 'danger';
  if (['generating', 'running', 'queued', 'prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed', 'vectorization_queued', 'vectorizing'].includes(status)) return 'brand';
  if (['review', 'prompt_ready', 'partial'].includes(status)) return 'warning';
  return 'neutral';
}

function statusLabel(status: string) {
  if (['vectorization_queued', 'vectorizing'].includes(status)) return 'Converting to SVG';
  return status.replaceAll('_', ' ');
}
function dateLabel(value: string) { return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
function exportSizeError(draft: ExportSizeDraft) {
  try {
    normalizeExportSize(draft);
    return null;
  } catch (cause) {
    return cause instanceof Error ? cause.message : 'Enter a valid page size.';
  }
}

function BookShell({ tab, onSelect, children }: { tab: BookSection; onSelect: (section: BookSection) => void; children: ReactNode }) {
  return <AppShell subnav={<BookMenu tab={tab} onSelect={onSelect} />}>{children}</AppShell>;
}

export default function BookPage() {
  return <Suspense fallback={<AppShell><div className="empty-state"><p className="muted">Loading book…</p></div></AppShell>}><BookWorkspace /></Suspense>;
}

function BookWorkspace() {
  const params = useParams<{ bookId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const bookId = params.bookId;
  const [book, setBook] = useState<(Book & { coverDesign: CoverDesign | null; coverPreparation: CoverPreparationState | null }) | null>(null);
  const requestedTab = searchParams.get('tab');
  const tab: BookSection = isBookSection(requestedTab) ? requestedTab : 'overview';
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionSubjectIds, setActionSubjectIds] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFormat, setImportFormat] = useState('auto');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [promptEditor, setPromptEditor] = useState<(Subject & { promptRevisions: PromptRevision[] }) | null>(null);
  const [promptDraft, setPromptDraft] = useState<{ rawSubject: string; constraints: string; variantNotes: string; canonicalPrompt: string; variants: string[] }>({ rawSubject: '', constraints: '', variantNotes: '', canonicalPrompt: '', variants: [] });
  const [variantCount, setVariantCount] = useState(3);
  const requestedFilter = searchParams.get('filter');
  const reviewFilter: BookReviewFilter = ['all', 'ready', 'missing', 'selected', 'failed', 'attention'].includes(requestedFilter || '') ? requestedFilter as BookReviewFilter : 'all';
  const reviewSort = ['position', 'activity', 'status'].includes(searchParams.get('sort') || '') ? searchParams.get('sort') || 'position' : 'position';
  const [generationScope, setGenerationScope] = useState<'all' | 'selected' | 'missing' | 'attention'>('all');
  const [importMode, setImportMode] = useState<'append' | 'review'>('append');
  const [exportDetails, setExportDetails] = useState<{ version: number; manifest: unknown } | null>(null);
  const [exportConfirmOpen, setExportConfirmOpen] = useState(false);
  const [exportMode, setExportMode] = useState<ExportMode>('finals');
  const [exportSize, setExportSize] = useState<ExportSizeDraft>(defaultExportSizeDraft);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [generateMore, setGenerateMore] = useState<GenerateMoreState | null>(null);
  const [generateMoreInput, setGenerateMoreInput] = useState('');
  const [generateMoreChatBusy, setGenerateMoreChatBusy] = useState(false);
  const [generateMoreSubmitting, setGenerateMoreSubmitting] = useState(false);
  const [generateMoreError, setGenerateMoreError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [settings, setSettings] = useState({ title: '', audience: '', brandId: '', brandOverride: '', defaultVariantCount: 3, imageModels: [] as string[] });
  const cursor = searchParams.get('cursor');
  const viewKey = JSON.stringify([bookId, tab, cursor, reviewFilter, reviewSort]);
  const [loadedViewKey, setLoadedViewKey] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageHistory, setPageHistory] = useState<Array<string | null>>([]);
  const [revisionCursor, setRevisionCursor] = useState<string | null>(null);
  const [activeWork, setActiveWork] = useState(false);
  const [updatesAvailable, setUpdatesAvailable] = useState(false);
  const expandedHistory = useRef(false);
  const [actionRevisions, setActionRevisions] = useState<Record<string, string>>({});
  const loadController = useRef<AbortController | null>(null);
  const initializedBook = useRef<string | null>(null);
  const detailRequest = useRef(0);

  async function readResponse<T>(response: Response): Promise<T> {
    const payload = await response.json();
    if (!response.ok) throw new Error(apiErrorMessage(payload));
    return payload as T;
  }
  function setReviewSort(value: string) {
    const query = new URLSearchParams({ tab: 'review', filter: reviewFilter, sort: value });
    setPageHistory([]);
    router.replace(`/books/${bookId}?${query}`, { scroll: false });
  }
  function changePage(value: string | null, previous = false) {
    setPageHistory((history) => previous ? history.slice(0, -1) : [...history, cursor]);
    const query = new URLSearchParams(searchParams.toString());
    if (value) query.set('cursor', value); else query.delete('cursor');
    router.replace(`/books/${bookId}?${query}`, { scroll: false });
  }


  function setTab(nextTab: BookSection) {
    setPageHistory([]);
    router.replace(bookSectionUrl(bookId, nextTab, nextTab === 'review' && reviewFilter !== 'all' ? reviewFilter : undefined), { scroll: false });
  }

  function setReviewFilter(nextFilter: string) {
    setPageHistory([]);
    router.replace(bookSectionUrl(bookId, 'review', nextFilter as BookReviewFilter), { scroll: false });
  }

  const load = useCallback(async (silent = false) => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    if (!silent) setLoading(true);
    const read = async <T,>(url: string) => {
      const response = await fetch(url, { signal: controller.signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(payload));
      return payload as T;
    };
    try {
      const section = tab === 'review' ? 'review' : tab === 'subjects' || tab === 'prompts' ? 'subjects' : tab === 'generate' ? 'batches' : tab === 'exports' ? 'exports' : tab === 'cover' ? 'cover' : null;
      const query = new URLSearchParams();
      if (cursor) query.set('cursor', cursor);
      if (tab === 'review') { query.set('filter', reviewFilter); query.set('sort', reviewSort); }
      const [summary, data] = await Promise.all([
        read<Book & { coverSourceCandidateIds: string[] }>(`/api/books/${bookId}/summary`),
        section ? read<{ items: Subject[] | Batch[] | BookExport[]; nextCursor: string | null } & Partial<Book>>(`/api/books/${bookId}/${section}?${query}`) : null,
      ]);
      if (controller.signal.aborted) return;
      const nextBook = {
        ...summary, subjects: [] as Subject[], batches: [] as Batch[], exports: [] as BookExport[], coverCandidates: [] as CoverCandidate[],
        coverSources: summary.coverSourceCandidateIds.map((candidateId) => ({ candidateId, subjectId: '', subjectName: '', imageUrl: '' })),
        ...(section === 'subjects' || section === 'review' ? { subjects: data!.items as Subject[] } : {}),
        ...(section === 'batches' ? { batches: data!.items as Batch[] } : {}),
        ...(section === 'exports' ? { exports: data!.items as BookExport[] } : {}),
        ...(section === 'cover' ? data : {}),
      } as Book & { coverDesign: CoverDesign | null; coverPreparation: CoverPreparationState | null };
      setBook(nextBook);
      expandedHistory.current = false;
      setUpdatesAvailable(false);
      setNextCursor(data?.nextCursor || null);
      if (initializedBook.current !== bookId) {
        initializedBook.current = bookId;
        setVariantCount(summary.defaultVariantCount);
      }
      setError(null);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Book could not be loaded.');
        if (!silent) setBook(null);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadedViewKey(viewKey);
        setLoading(false);
      }
    }
  }, [bookId, tab, cursor, reviewFilter, reviewSort, viewKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => { window.clearTimeout(timer); loadController.current?.abort(); };
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/brands', { signal: controller.signal }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(payload));
      setBrands(payload);
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Brands could not be loaded.'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let stopped = false;
    let etag: string | null = null;
    let active = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const poll = async () => {
      if (stopped || document.hidden || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch(`/api/books/${bookId}/status`, { signal: controller.signal, headers: etag ? { 'If-None-Match': etag } : {} });
        if (response.status !== 304) {
          const payload = await response.json();
          if (!response.ok) throw new Error(apiErrorMessage(payload));
          const nextTag = response.headers.get('etag');
          if (etag && etag !== nextTag) {
            if (cursor || expandedHistory.current) setUpdatesAvailable(true);
            else await load(true);
          }
          etag = nextTag;
          active = payload.active;
          if (!stopped) setActiveWork(active);
        }
      } catch (cause) { if (!stopped) setError(cause instanceof Error ? cause.message : 'Progress could not be refreshed.'); }
      inFlight = false;
      if (!stopped) timer = setTimeout(() => void poll(), active ? 1800 : 30_000);
    };
    const visible = () => { clearTimeout(timer); if (!document.hidden) { if (!cursor && !expandedHistory.current) void load(true); void poll(); } };
    timer = setTimeout(() => void poll(), 0);
    document.addEventListener('visibilitychange', visible);
    return () => { stopped = true; controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [bookId, load, cursor]);

  async function apiAction(label: string, url: string, method = 'POST', body?: unknown, options?: { reload?: boolean }) {
    setBusy(label); setError(null);
    try {
      const response = await mutationFetch(url, method, body);
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Action failed.'));
      if (options?.reload !== false) await load(true);
      return payload;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Action failed.');
      return null;
    } finally { setBusy(null); }
  }

  function toggleActionSubject(subjectId: string) {
    const revisionId = book?.subjects.find((subject) => subject.id === subjectId)?.currentPromptRevision?.id;
    if (revisionId) setActionRevisions((current) => ({ ...current, [subjectId]: revisionId }));
    setActionSubjectIds((current) => current.includes(subjectId) ? current.filter((id) => id !== subjectId) : [...current, subjectId]);
  }

  function selectAllActionSubjects() { setActionSubjectIds((ids) => [...new Set([...ids, ...(book?.subjects.map((subject) => subject.id) || [])])]); setActionRevisions((current) => ({ ...current, ...Object.fromEntries((book?.subjects || []).flatMap((subject) => subject.currentPromptRevision ? [[subject.id, subject.currentPromptRevision.id]] : [])) })); }
  function clearActionSubjects() { setActionSubjectIds([]); setActionRevisions({}); }

  function openImport() { setImportText(''); setPreview(null); setImportMode('append'); setImportOpen(true); }
  function handleImportFile(event: ChangeEvent<HTMLInputElement>) { const file = event.target.files?.[0]; if (file) { setImportFormat(file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'auto'); void file.text().then(setImportText); } }

  async function previewImport() {
    setBusy('preview-import'); setError(null);
    try {
      const response = await fetch(`/api/books/${bookId}/imports/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceText: importText, inputFormat: importFormat }) });
      const result = await response.json() as Preview & { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(result, 'Preview failed.'));
      setPreview(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Preview failed.'); }
    finally { setBusy(null); }
  }

  async function confirmImport() {
    if (!preview || preview.errors.length || !preview.subjects.length) return;
    const result = await apiAction('confirm-import', `/api/books/${bookId}/imports`, 'POST', { mode: importMode, sourceText: importText, sourceFormat: preview.format, detectedDirections: preview.detectedDirections, subjects: preview.subjects, warnings: preview.warnings, errors: preview.errors });
    if (result && importMode === 'append') { setImportOpen(false); setPreview(null); setTab('subjects'); }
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

  async function preparePrompts() { await apiAction('prepare-prompts', `/api/books/${bookId}/prompts/prepare`, 'POST', { target: { scope: 'selected', subjectIds: actionSubjectIds }, variantCount }); }
  async function approvePrompts() { await apiAction('approve-prompts', `/api/books/${bookId}/prompts/approve`, 'POST', { revisions: actionSubjectIds.map((subjectId) => ({ subjectId, revisionId: actionRevisions[subjectId] })) }); }
  async function createBatch() {
    if (generationScope === 'selected' && !generationSubjectIds?.length) { setError('Select at least one subject for this generation batch.'); return; }
    const result = await apiAction('create-batch', `/api/books/${bookId}/batches`, 'POST', { target: { scope: generationScope, ...(generationScope === 'selected' ? { subjectIds: actionSubjectIds } : {}) }, variantCount });
    if (result) { clearActionSubjects(); setGenerationScope('all'); setTab('generate'); }
  }
  function isCoverSource(candidateId: string) {
    return (book?.coverSources || []).some((source) => source.candidateId === candidateId);
  }

  async function toggleCoverSource(candidate: Candidate) {
    if (!book || candidate.status !== 'succeeded' || !candidate.imageUrl) return;
    const current = book.coverSources.map((source) => source.candidateId);
    const candidateIds = current.includes(candidate.id)
      ? current.filter((id) => id !== candidate.id)
      : [...current, candidate.id];
    await apiAction('cover-sources', `/api/books/${bookId}/cover/sources`, 'PUT', { candidateIds });
  }

  async function selectCover(coverCandidateId: string | null) {
    await apiAction('select-cover', `/api/books/${bookId}/cover/selection`, 'PUT', { coverCandidateId });
  }

  async function retryCover(coverId: string) {
    await apiAction(`retry-cover-${coverId}`, `/api/cover-candidates/${coverId}/retry`, 'POST');
  }

  async function deleteCover(coverId: string) {
    await readResponse(await mutationFetch(`/api/cover-candidates/${coverId}`, 'DELETE', { confirm: true }));
    await load(true);
  }
  async function savePrompt() {
    if (!promptEditor) return;
    const result = await apiAction(`save-prompt-${promptEditor.id}`, `/api/books/${bookId}/subjects/${promptEditor.id}`, 'PATCH', { ...promptDraft, variants: promptDraft.variants, approved: true, expectedRevisionId: promptEditor.currentPromptRevision?.id || null });
    if (result) setPromptEditor(null);
  }
  async function moveSubject(subjectId: string, direction: -1 | 1) { await apiAction(`move-${subjectId}`, `/api/books/${bookId}/subjects/${subjectId}`, 'PATCH', { action: 'move', direction }); }
  function openSettings() {
    if (!book) return;
    setSettings({ title: book.title, audience: book.audience || '', brandId: book.brand?.id || '', brandOverride: book.brandOverride || '', defaultVariantCount: book.defaultVariantCount, imageModels: book.imageModels });
    setSettingsOpen(true);
  }

  async function saveSettings() { const result = await apiAction('save-settings', `/api/books/${bookId}`, 'PATCH', { ...settings, brandId: settings.brandId || null, brandOverride: settings.brandOverride.trim() || null }); if (result) { setVariantCount(settings.defaultVariantCount); setSettingsOpen(false); } }
  async function deleteBook() { const result = await apiAction('delete-book', `/api/books/${bookId}`, 'DELETE', { confirm: true }, { reload: false }); if (result) router.replace('/'); }
  async function openExportDetails(exportId: string) {
    try { setExportDetails(await readResponse<{ version: number; manifest: unknown }>(await fetch(`/api/exports/${exportId}`))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Export details could not be loaded.'); }
  }
  function createExport() { setExportMode('finals'); setExportSize(defaultExportSizeDraft); setExportConfirmOpen(true); }
  function changeExportUnit(nextUnit: ExportSizeUnit) {
    setExportSize((current) => {
      if (current.unit === nextUnit) return current;
      try {
        const converted = convertExportSize(current, nextUnit);
        return {
          width: formatExportSizeValue(converted.width, nextUnit),
          height: formatExportSizeValue(converted.height, nextUnit),
          unit: nextUnit,
        };
      } catch {
        return { ...current, unit: nextUnit };
      }
    });
  }
  async function confirmExport() {
    try {
      const pageSize = normalizeExportSize({ width: exportSize.width, height: exportSize.height, unit: exportSize.unit });
      const result = await apiAction('create-export', `/api/books/${bookId}/exports`, 'POST', { profile: book?.outputProfile || 'clean_line_art', exportMode, pageSize });
      if (result) setExportConfirmOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export size is invalid.');
    }
  }
  async function openLightbox(subject: Subject, candidate: Candidate) {
    const serial = ++detailRequest.current;
    setLightbox({ subject, candidate });
    try {
      const detail = await readResponse<Candidate>(await fetch(`/api/candidates/${candidate.id}`));
      if (serial === detailRequest.current) setLightbox((current) => current?.candidate.id === candidate.id ? { subject, candidate: detail } : current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Image details could not be loaded.'); }
  }

  function candidateIsFinal(subject: Subject, candidate: Candidate) {
    return subject.finalSelection?.candidateId === candidate.id;
  }

  async function toggleFinalSelection(subject: Subject, candidate: Candidate) {
    const isFinal = candidateIsFinal(subject, candidate);
    const result = await apiAction(`select-${candidate.id}`, `/api/subjects/${subject.id}/selection`, 'PUT', { candidateId: isFinal ? null : candidate.id });
    if (result && lightbox?.candidate.id === candidate.id) setLightbox(null);
  }

  async function openGenerateMore(subject: Subject, card: Candidate) {
    let candidate: Candidate;
    try { candidate = await readResponse<Candidate>(await fetch(`/api/candidates/${card.id}`)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Image details could not be loaded.'); return; }
    const sourceModel = candidate.model || '';
    const defaultModel = IMAGE_MODELS.some((model) => model.id === sourceModel)
      ? sourceModel
      : book?.imageModels.find((model) => IMAGE_MODELS.some((option) => option.id === model)) || IMAGE_MODELS[0].id;
    setLightbox(null);
    setGenerateMore({
      subject,
      candidate,
      messages: [{ role: 'assistant', content: 'What would you like to improve in this image?' }],
      proposedPrompt: candidate.workingPrompt || candidate.promptUsed || '',
      ready: false,
      imageModels: [defaultModel],
    });
    setGenerateMoreInput('');
    setGenerateMoreError(null);
  }

  async function sendGenerateMoreMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!generateMore || !generateMoreInput.trim() || generateMoreChatBusy) return;
    const message: ChatMessage = { role: 'user', content: generateMoreInput.trim() };
    const messages = [...generateMore.messages, message];
    setGenerateMore((current) => current ? { ...current, messages } : current);
    setGenerateMoreInput('');
    setGenerateMoreChatBusy(true);
    setGenerateMoreError(null);
    try {
      const response = await fetch(`/api/candidates/${generateMore.candidate.id}/generate-more/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: messages.slice(-20) }) });
      const payload = await response.json() as { reply?: string; prompt?: string; ready?: boolean; error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Prompt chat failed.'));
      setGenerateMore((current) => current ? {
        ...current,
        messages: [...current.messages, { role: 'assistant', content: payload.reply || 'Review the revised prompt below.' }],
        proposedPrompt: payload.prompt || current.proposedPrompt,
        ready: payload.ready === true,
      } : current);
    } catch (cause) {
      setGenerateMoreError(cause instanceof Error ? cause.message : 'Prompt chat failed.');
    } finally {
      setGenerateMoreChatBusy(false);
    }
  }

  async function submitGenerateMore() {
    if (!generateMore || !generateMore.proposedPrompt.trim() || generateMoreSubmitting) return;
    const draft = generateMore;
    if (!draft.imageModels.length) {
      setGenerateMoreError('Select at least one image model before generating.');
      return;
    }
    const unchanged = draft.proposedPrompt.trim() === (draft.candidate.workingPrompt || draft.candidate.promptUsed || '').trim();
    if (!draft.ready && unchanged) {
      setGenerateMoreError('Describe an improvement or edit the revised prompt before generating.');
      return;
    }
    setGenerateMoreSubmitting(true);
    setGenerateMoreError(null);
    try {
      const response = await fetch(`/api/candidates/${draft.candidate.id}/generate-more`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: draft.proposedPrompt, imageModels: draft.imageModels }) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(apiErrorMessage(payload, 'Image improvement failed.'));
      setGenerateMore(null);
      await load(true);
      setTab('review');
    } catch (cause) {
      setGenerateMoreError(cause instanceof Error ? cause.message : 'Image improvement failed.');
    } finally {
      setGenerateMoreSubmitting(false);
    }
  }

  async function openPromptEditor(subject: Subject) {
    setBusy(`prompt-${subject.id}`);
    try {
      const data = await readResponse<{ items: PromptRevision[]; current: PromptRevision | null; nextCursor: string | null }>(await fetch(`/api/subjects/${subject.id}/prompt-revisions`));
      const revision = data.current;
      setPromptEditor({ ...subject, currentPromptRevision: revision, promptRevisions: data.items });
      setRevisionCursor(data.nextCursor);
      setPromptDraft({ rawSubject: subject.rawSubject, constraints: subject.constraints || '', variantNotes: subject.variantNotes || '', canonicalPrompt: revision?.canonicalPrompt || '', variants: revision?.variants.map((variant) => variant.prompt) || [] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Prompts could not be loaded.'); }
    finally { setBusy(null); }
  }

  async function loadMoreRevisions() {
    if (!promptEditor || !revisionCursor) return;
    try {
      const data = await readResponse<{ items: PromptRevision[]; nextCursor: string | null }>(await fetch(`/api/subjects/${promptEditor.id}/prompt-revisions?cursor=${encodeURIComponent(revisionCursor)}`));
      setPromptEditor((current) => current ? { ...current, promptRevisions: [...current.promptRevisions, ...data.items] } : current);
      setRevisionCursor(data.nextCursor);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'History could not be loaded.'); }
  }

  async function loadMoreCandidates(subject: Subject) {
    if (!subject.candidatesNextCursor) return;
    setBusy(`history-${subject.id}`);
    try {
      const data = await readResponse<{ items: Candidate[]; nextCursor: string | null }>(await fetch(`/api/subjects/${subject.id}/candidates?cursor=${encodeURIComponent(subject.candidatesNextCursor)}`));
      expandedHistory.current = true;
      setBook((current) => current ? { ...current, subjects: current.subjects.map((item) => item.id === subject.id ? { ...item, candidates: [...item.candidates, ...data.items.filter((candidate) => !item.candidates.some((old) => old.id === candidate.id))], candidatesNextCursor: data.nextCursor } : item) } : current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Images could not be loaded.'); }
    finally { setBusy(null); }
  }

  const filteredReviewSubjects = book?.subjects || [];
  const generationSubjectIds = generationScope === 'selected' ? actionSubjectIds : undefined;

  if (loading || loadedViewKey !== viewKey) return <BookShell tab={tab} onSelect={setTab}><div className="main-inner"><div className="empty-state"><span className="spinner dark" /><p className="muted">Loading book…</p></div></div></BookShell>;
  if (!book) return <BookShell tab={tab} onSelect={setTab}><div className="main-inner"><div className="notice danger">{error || 'Book not found.'}</div></div></BookShell>;

  const selectedPercent = book.progress.subjectCount ? Math.round((book.progress.selectedCount / book.progress.subjectCount) * 100) : 0;
  const readyPromptCount = book.counts.approvedSubjects;
  const missingPromptCount = book.counts.missingPrompts;
  const failedCount = book.progress.attentionCount;
  const exportableFinalCount = book.counts.exportableFinals;
  const exportableCandidateCount = book.progress.readyCandidateCount;
  const exportableSubjectCount = book.counts.exportableSubjects;
  const currentExportSizeError = exportSizeError(exportSize);

  return (
    <BookShell tab={tab} onSelect={setTab}>
      <div className="main-inner">
        <div className="row" style={{ marginBottom: 16 }}><Link href="/" className="button ghost small">← Books</Link><span className="micro">/</span><span className="micro">{book.title}</span></div>
        <section className="book-hero">
          <div><div className="eyebrow">Book workspace</div><h1>{book.title}</h1><p className="muted">A persistent workspace for building this coloring-book image set.</p><div className="row" style={{ marginTop: 16 }}><span className="status" style={{ color: '#e5e2ff', background: 'rgba(255,255,255,.14)' }}><span className="status-dot" />{book.progress.selectedCount} of {book.progress.subjectCount} final</span><span className="micro" style={{ color: '#d9d7f5' }}>Last activity {dateLabel(book.lastActivityAt)}</span></div></div>
          <div className="button-row"><button className="button" type="button" onClick={openImport}>＋ Add subjects</button><button className="button" type="button" onClick={() => setTab('review')}>Open review →</button><button className="button danger" type="button" onClick={() => setDeleteOpen(true)}>Delete book</button></div>
        </section>
        <div className="book-workspace-main">
        {error ? <div className="notice danger" style={{ marginBottom: 16 }}>{error}</div> : null}
        {updatesAvailable ? <div className="notice" style={{ marginBottom: 16 }}>New book updates are available. <button className="button secondary small" type="button" onClick={() => void load(true)}>Refresh this page</button></div> : null}
        {tab === 'prompts' || tab === 'generate' ? <div className="notice" style={{ marginBottom: 16 }}>Adding subjects starts prompt preparation and the first image generation automatically. Use Book content to review work, retry or request additional candidates.</div> : null}

        {tab === 'cover' ? <CoverWorkspace
          book={{
            id: book.id,
            coverDesign: book.coverDesign,
            coverPreparation: book.coverPreparation,
            title: book.title,
            brand: book.brand,
            coverSources: book.coverSources || [],
            coverCandidates: book.coverCandidates || [],
            selectedCoverId: book.selectedCoverId,
            coverBrief: book.coverBrief,
          }}
          hasReadyInteriorImages={book.progress.readyCandidateCount > 0}
          busy={Boolean(busy)}
          onRemoveSource={(candidateId) => {
            const candidateIds = (book.coverSources || []).map((source) => source.candidateId).filter((id) => id !== candidateId);
            void apiAction('cover-sources', `/api/books/${bookId}/cover/sources`, 'PUT', { candidateIds });
          }}
          onRefresh={() => load(true)}
          onSelectCover={(id) => void selectCover(id)}
          onRetryCover={(id) => void retryCover(id)}
          onDeleteCover={deleteCover}
          onOpenSettings={openSettings}
          onOpenReview={() => setTab('review')}
        /> : null}

        {tab === 'overview' ? <div className="stack"><section className="grid grid-4"><div className="metric"><span className="metric-value">{book.progress.subjectCount}</span><span className="metric-label">Subjects in book</span></div><div className="metric success"><span className="metric-value">{book.progress.selectedCount}</span><span className="metric-label">Final images</span></div><div className="metric warning"><span className="metric-value">{missingPromptCount}</span><span className="metric-label">Need prompts</span></div><div className="metric"><span className="metric-value">{book.progress.candidateCount}</span><span className="metric-label">Candidates generated</span></div></section><section className="grid grid-2"><div className="card card-pad stack"><div className="card-header compact"><div><h2>Next actions</h2><p className="muted">Keep the book moving one subject at a time.</p></div></div>{book.progress.subjectCount === 0 ? <div className="notice">Start by adding your first subject list.</div> : null}{missingPromptCount > 0 ? <div className="row-between"><div><h3>Prepare prompts</h3><p className="muted">{missingPromptCount} subjects are waiting for prompt preparation.</p></div><button className="button small" type="button" onClick={() => { setTab('prompts'); clearActionSubjects(); }}>Open prompt studio</button></div> : null}{readyPromptCount > 0 ? <div className="row-between"><div><h3>Generate candidates</h3><p className="muted">{readyPromptCount} approved subjects can be generated.</p></div><button className="button small" type="button" onClick={() => setTab('generate')}>Open generation</button></div> : null}{book.progress.selectedCount > 0 ? <div className="row-between"><div><h3>Export current progress</h3><p className="muted">Exports are snapshots and can be partial.</p></div><button className="button small" type="button" onClick={() => setTab('exports')}>Open exports</button></div> : null}</div><div className="card card-pad stack"><div className="card-header compact"><div><h2>Book progress</h2><p className="muted">No fixed target. Add and complete subjects at your own pace.</p></div><strong style={{ fontSize: 22 }}>{selectedPercent}%</strong></div><div className="progress-track"><span style={{ width: `${selectedPercent}%` }} /></div><div className="row-between"><span className="muted">{book.progress.selectedCount} final selections</span><span className="muted">{book.progress.subjectCount - book.progress.selectedCount} still open</span></div><div className="notice">{failedCount ? `${failedCount} subject${failedCount === 1 ? '' : 's'} has failed generation work.` : 'No generation failures need attention.'}</div></div></section><section className="card card-pad"><div className="card-header compact"><div><h2>Book settings</h2><p className="muted">Brand, override and defaults apply to new prompt work.</p></div><button className="button secondary small" type="button" onClick={openSettings}>Edit settings</button></div><div className="grid grid-3"><div><div className="micro">Brand / author style</div><strong>{book.brand?.name || 'No brand profile'}</strong></div><div><div className="micro">Audience</div><strong>{book.audience || 'Not set'}</strong></div><div><div className="micro">Variants per model</div><strong>{book.defaultVariantCount}</strong></div></div><div className="button-row" style={{ marginTop: 14 }}>{book.imageModels.map((model) => <ImageModelBadge key={model} model={model} />)}</div><p className="image-model-summary">{generationSummary(book.imageModels, book.defaultVariantCount)}</p>{book.brandOverride ? <div className="notice" style={{ marginTop: 14 }}><strong>Book-specific override</strong><br />{book.brandOverride}</div> : null}<p className="muted" style={{ marginTop: 14 }}>Book-level direction is inferred automatically from the title and the current subject catalog.</p></section></div> : null}

        {tab === 'subjects' ? <section className="card"><div className="card-pad"><div className="card-header compact"><div><h2>Subjects</h2><p className="muted">Add more subjects whenever the book grows. Existing work remains untouched.</p></div><div className="button-row"><button className="button secondary small" type="button" onClick={selectAllActionSubjects}>Select page</button><button className="button small" type="button" onClick={openImport}>＋ Add subjects</button></div></div></div>{book.subjects.length === 0 ? <div className="empty-state"><div className="empty-icon">＋</div><h3>No subjects yet</h3><p className="muted">Start with a CSV, a pasted list or a small batch of subjects.</p><button className="button" type="button" onClick={openImport}>Add first subjects</button></div> : <div className="subject-table"><div className="subject-table-head"><span>#</span><span>Subject</span><span>Prompt</span><span>Status</span><span>Actions</span></div>{book.subjects.map((subject) => <div className="subject-table-row" key={subject.id}><span className="subject-position">{String(subject.position).padStart(3, '0')}</span><div><div className="subject-name">{subject.normalizedName}</div><div className="subject-subline">{subject.candidateCount} candidate{subject.candidateCount === 1 ? '' : 's'} · {subject.finalSelection ? 'final selected' : 'no final yet'}</div></div><div className="prompt-cell">{subject.currentPromptRevision ? `Revision ${subject.currentPromptRevision.revisionNumber} · ${subject.currentPromptRevision.status}` : 'No prompt prepared yet.'}</div><span className={`status ${statusClass(subject.status)}`}><span className="status-dot" />{statusLabel(subject.status)}</span><div className="table-actions"><button className="icon-button" type="button" onClick={() => void moveSubject(subject.id, -1)} disabled={subject.position === 1 || busy === `move-${subject.id}`} aria-label={`Move ${subject.normalizedName} up`}>↑</button><button className="icon-button" type="button" onClick={() => void moveSubject(subject.id, 1)} disabled={subject.position === book.progress.subjectCount || busy === `move-${subject.id}`} aria-label={`Move ${subject.normalizedName} down`}>↓</button><button className="button ghost small" type="button" onClick={() => { setTab('prompts'); openPromptEditor(subject); }}>Open</button></div></div>)}</div>}</section> : null}

        {tab === 'prompts' ? <div className="stack"><section className="card card-pad"><div className="card-header compact"><div><h2>Prompt studio</h2><p className="muted">New subjects are prepared automatically when added. Review or edit prompt revisions here; select subjects only for explicit re-preparation.</p></div><div className="button-row"><button className="button secondary small" type="button" onClick={selectAllActionSubjects}>Select page</button><button className="button ghost small" type="button" onClick={clearActionSubjects}>Clear</button><button className="button small" type="button" onClick={() => void preparePrompts()} disabled={busy === 'prepare-prompts' || !actionSubjectIds.length}>{busy === 'prepare-prompts' ? 'Queueing…' : 'Re-prepare selected'}</button><button className="button secondary small" type="button" onClick={() => void approvePrompts()} disabled={busy === 'approve-prompts' || !actionSubjectIds.length}>{busy === 'approve-prompts' ? 'Approving…' : 'Approve selected revisions'}</button></div></div>{actionSubjectIds.length ? <div className="notice success">{actionSubjectIds.length} subject{actionSubjectIds.length === 1 ? '' : 's'} selected for the next action.</div> : <div className="notice">New imports start prompt preparation and first image generation automatically.</div>}</section><section className="card"><div className="subject-table"><div className="subject-table-head"><span></span><span>Subject</span><span>Prompt revision</span><span>Status</span><span>Actions</span></div>{book.subjects.map((subject) => <div className="subject-table-row" key={subject.id}><input className="select-box" type="checkbox" checked={actionSubjectIds.includes(subject.id)} onChange={() => toggleActionSubject(subject.id)} aria-label={`Select ${subject.normalizedName}`} /><div><div className="subject-name">{subject.normalizedName}</div><div className="subject-subline">{subject.currentPromptRevision ? `Revision ${subject.currentPromptRevision.revisionNumber} · ${subject.currentPromptRevision.variantCount} variants · ${subject.revisionCount} saved` : 'No revision'}{subject.warnings?.length ? ` · ${subject.warnings.length} warning${subject.warnings.length === 1 ? '' : 's'}` : ''}</div></div><div className="prompt-cell">{subject.currentPromptRevision ? `Revision ${subject.currentPromptRevision.revisionNumber} · Open to read and edit` : 'Waiting for preparation.'}</div><span className={`status ${statusClass(subject.currentPromptRevision?.status || subject.status)}`}>{statusLabel(subject.currentPromptRevision?.status || subject.status)}</span><div className="table-actions"><button className="button ghost small" type="button" onClick={() => openPromptEditor(subject)}>Edit</button></div></div>)}</div></section></div> : null}

        {tab === 'generate' ? <div className="stack"><section className="card card-pad"><div className="card-header compact"><div><h2>Generation history & controls</h2><p className="muted">New subjects enter image generation automatically after their prompts are prepared. Use this area to monitor work or request another batch without replacing history.</p></div><span className="status brand">{generationScope === 'all' ? 'All subjects' : generationScope === 'selected' ? `${actionSubjectIds.length} selected` : generationScope === 'missing' ? 'Subjects without a final' : 'Subjects needing attention'}</span></div><div className="grid grid-2"><div className="field"><label htmlFor="generation-variants">Variants per model</label><select id="generation-variants" value={variantCount} onChange={(event) => setVariantCount(Number(event.target.value))}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'variant' : 'variants'}</option>)}</select><small>Each selected model generates 1–5 variants. Earlier candidates stay in history.</small></div><div className="field"><label htmlFor="generation-scope">Subject scope</label><select id="generation-scope" value={generationScope} onChange={(event) => setGenerationScope(event.target.value as typeof generationScope)}><option value="all">All subjects</option><option value="selected">Selected subjects</option><option value="missing">Subjects without a final image</option><option value="attention">Subjects needing regeneration</option></select><small>{generationSubjectIds ? `${generationSubjectIds.length} subjects in this scope.` : `${readyPromptCount} approved subjects available.`} Use Prompt studio to select subjects.</small></div></div><div className="button-row" style={{ marginTop: 14 }}>{book.imageModels.map((model) => <ImageModelBadge key={model} model={model} />)}<button className="button ghost small" type="button" onClick={openSettings}>Change models</button></div><p className="image-model-summary">{generationSummary(book.imageModels, variantCount, generationSubjectIds?.length ?? readyPromptCount)}</p><div className="button-row" style={{ marginTop: 17 }}><button className="button" type="button" onClick={() => void createBatch()} disabled={busy === 'create-batch' || (generationSubjectIds ? generationSubjectIds.length === 0 : !readyPromptCount)}>{busy === 'create-batch' ? <><span className="spinner" />Creating batch…</> : '＋ Create another generation batch'}</button><button className="button secondary" type="button" onClick={() => setTab('prompts')}>Review prompts</button></div></section><section className="card card-pad"><div className="card-header compact"><div><h2>Generation history</h2><p className="muted">Batches remain available so you can understand where every image came from.</p></div></div>{book.batches.length === 0 ? <div className="notice">No generation batches yet.</div> : <div className="batch-list">{book.batches.map((batch) => { const done = batch.candidateCount ? Math.round((batch.completedCount / batch.candidateCount) * 100) : 0; return <div className="batch-row" key={batch.id}><div><h3>{batch.name}</h3><div className="button-row">{(batch.imageModels?.length ? batch.imageModels : batch.model ? [batch.model] : []).map((model) => <ImageModelBadge key={model} model={model} />)}</div><p className="micro">{batch.subjectCount} subjects · {batch.variantCount} variants per model · {dateLabel(batch.createdAt)}</p><div className="progress-track" style={{ marginTop: 7 }}><span style={{ width: `${done}%` }} /></div></div><span className={`status ${statusClass(batch.status)}`}>{statusLabel(batch.status)}</span><span className="micro">{batch.completedCount}/{batch.candidateCount} ready</span><div className="batch-actions">{batch.status === 'running' ? <button className="button ghost small" type="button" onClick={() => void apiAction(`pause-${batch.id}`, `/api/batches/${batch.id}/pause`)}>Pause</button> : null}{batch.status === 'paused' ? <button className="button ghost small" type="button" onClick={() => void apiAction(`resume-${batch.id}`, `/api/batches/${batch.id}/resume`)}>Resume</button> : null}{['queued', 'running', 'paused'].includes(batch.status) ? <button className="button danger small" type="button" onClick={() => void apiAction(`cancel-${batch.id}`, `/api/batches/${batch.id}/cancel`)}>Cancel</button> : null}</div></div>; })}</div>}</section></div> : null}

        {tab === 'review' ? <div className="stack"><section className="card card-pad"><div className="card-header compact"><div><h2>Review gallery</h2><p className="muted">Compare candidates side by side and choose one final image per subject.</p><div className="button-row" style={{ marginTop: 10 }}>{IMAGE_MODELS.map((model) => <ImageModelBadge key={model.id} model={model.id} />)}<span className="micro">Click an image to open the larger detail.</span></div></div><div className="button-row"><select aria-label="Review subjects" value={reviewFilter} onChange={(event) => setReviewFilter(event.target.value)}><option value="all">All subjects</option><option value="ready">Ready for a final choice</option><option value="attention">Needs attention</option><option value="missing">Missing final</option><option value="selected">Final selected</option><option value="failed">Generation errors</option></select><select aria-label="Sort review subjects" value={reviewSort} onChange={(event) => setReviewSort(event.target.value)}><option value="position">Sort by position</option><option value="activity">Sort by latest activity</option><option value="status">Sort by status</option></select><span className="status success">{book.progress.selectedCount}/{book.progress.subjectCount} final</span></div>{(book.coverSources || []).length ? <div className="notice success" style={{ marginTop: 12 }}>{book.coverSources.length} image{book.coverSources.length === 1 ? '' : 's'} selected for cover <button className="button small" type="button" onClick={() => setTab('cover')}>Open Book cover</button></div> : null}</div></section>{filteredReviewSubjects.length === 0 ? <div className="card empty-state"><div className="empty-icon">✓</div><h3>Nothing needs review here</h3><p className="muted">Try another filter or generate candidates for more subjects.</p></div> : <div className="review-list">{filteredReviewSubjects.map((subject) => <article className="review-group" key={subject.id}><div className="review-group-header"><div><div className="subject-position">#{String(subject.position).padStart(3, '0')}</div><h3>{subject.normalizedName}</h3><p className="micro">{subject.candidateCount} candidate{subject.candidateCount === 1 ? '' : 's'} · {subject.finalSelection ? 'Final selected' : 'Needs a final choice'}</p></div><div className="button-row"><span className={`status ${subject.finalSelection ? 'success' : 'warning'}`}>{subject.finalSelection ? 'Final ready' : 'Needs choice'}</span><button className="button secondary small" type="button" onClick={() => { setTab('prompts'); openPromptEditor(subject); }}>Prompt</button></div></div><div className="candidate-grid">{subject.candidateCount === 0 ? <div className="notice" style={{ gridColumn: '1 / -1' }}>No candidates yet. Generate this subject from the Generation tab.</div> : [...(subject.finalSelection?.candidate && !subject.candidates.some((candidate) => candidate.id === subject.finalSelection?.candidateId) ? [subject.finalSelection.candidate] : []), ...subject.candidates].sort((left, right) => right.batch.createdAt.localeCompare(left.batch.createdAt) || left.batchId.localeCompare(right.batchId) || left.variantNumber - right.variantNumber || (left.model || '').localeCompare(right.model || '')).map((candidate) => { const isFinal = subject.finalSelection?.candidateId === candidate.id; const isStagingPreview = Boolean(candidate.imageUrl) && ['vectorization_queued', 'vectorizing'].includes(candidate.status); return <div className={`candidate-card model-${imageModelPresentation(candidate.model).tone} ${isFinal ? 'final' : ''} ${isCoverSource(candidate.id) ? 'cover-source' : ''}`} key={candidate.id}><div className="candidate-model-header"><ImageModelBadge model={candidate.model} /><span className="micro">V{candidate.variantNumber}</span>{isFinal ? <span className="status success">✓ Final</span> : null}</div>{candidate.imageUrl ? <button className="candidate-image candidate-image-button" type="button" onClick={() => openLightbox(subject, candidate)} aria-label={'Open ' + subject.normalizedName + ' variant ' + candidate.variantNumber + ' · ' + imageModelPresentation(candidate.model).label}><Image src={candidate.imageUrl} alt={subject.normalizedName + ', variant ' + candidate.variantNumber} width={320} height={414} loading="lazy" unoptimized /></button> : <div className="candidate-image"><div className="candidate-placeholder"><span className={`status ${statusClass(candidate.status)}`}>{statusLabel(candidate.status)}</span>{candidate.errorMessage ? <small>{candidate.errorMessage}</small> : null}</div></div>}<div className="candidate-meta"><div className="candidate-meta-top"><span className="micro">V{candidate.variantNumber} · {dateLabel(candidate.createdAt)}</span>{isFinal ? <span className="status success">Final</span> : null}</div>{isStagingPreview ? <div className="candidate-preview-note"><span className="status warning">Preview</span><span>Staging PNG while the SVG is prepared</span></div> : null}<small>{candidate.batch.name} · {candidate.model || 'model pending'}</small><div className="button-row">{candidate.status === 'succeeded' ? <><button className={`button small ${isFinal ? 'secondary' : ''}`} type="button" onClick={() => void toggleFinalSelection(subject, candidate)}>{isFinal ? 'Remove final' : 'Set as final'}</button><button className={`button ghost small ${isCoverSource(candidate.id) ? 'secondary' : ''}`} type="button" onClick={() => void toggleCoverSource(candidate)}>{isCoverSource(candidate.id) ? 'Remove from cover' : 'Use for cover'}</button><button className="button ghost small" type="button" onClick={() => openGenerateMore(subject, candidate)}>Improve image</button></> : candidate.status === 'failed' ? <button className="button secondary small" type="button" onClick={() => void apiAction(`retry-${candidate.id}`, `/api/candidates/${candidate.id}/retry`)} disabled={busy === `retry-${candidate.id}`}>{busy === `retry-${candidate.id}` ? 'Queueing…' : 'Retry failed'}</button> : <span className={`status ${statusClass(candidate.status)}`}>{statusLabel(candidate.status)}</span>}</div></div></div>; })}</div>{subject.candidatesNextCursor ? <button className="button secondary small" type="button" onClick={() => void loadMoreCandidates(subject)} disabled={busy === `history-${subject.id}`}>Load earlier candidates</button> : null}</article>)}</div>}</div> : null}

        {tab === 'exports' ? <div className="stack"><section className="card card-pad"><div className="card-header compact"><div><h2>Export book images</h2><p className="muted">Exports are immutable snapshots. Choose final images only or include every ready candidate in a new version.</p></div><button className="button" type="button" onClick={createExport} disabled={busy === 'create-export' || exportableCandidateCount === 0}>{busy === 'create-export' ? <><span className="spinner" />Queueing…</> : '＋ Create export'}</button></div><div className="grid grid-3"><div className="metric success"><span className="metric-value">{exportableFinalCount}</span><span className="metric-label">Final images ready</span></div><div className="metric"><span className="metric-value">{exportableCandidateCount}</span><span className="metric-label">Candidate images ready</span></div><div className="metric warning"><span className="metric-value">{book.progress.subjectCount - exportableSubjectCount}</span><span className="metric-label">Subjects without an image</span></div></div><div className="notice">The delivery ZIP contains matching <code>svg/</code> and <code>pages/</code> folders plus a book-level PDF. The size is chosen when creating the export; SVGs stay clean, while PNG pages and PDF pages use the same dimensions. The “All generated images” option includes candidates that are not marked as final; images still converting or failed are omitted and reported. Prompt and source metadata remain in the versioned export snapshot.</div></section><section className="card card-pad"><div className="card-header compact"><div><h2>Export history</h2><p className="muted">Earlier versions remain downloadable and reproducible.</p></div></div>{book.exports.length === 0 ? <div className="notice">No exports yet.</div> : <div className="export-list">{book.exports.map((item) => <div className="export-row" key={item.id}><div className="export-version">v{String(item.version).padStart(2, '0')}</div><div><h3>{item.includedCount} images</h3><p className="micro"><strong>{item.exportMode === 'all' ? 'All candidates' : 'Final images'}</strong>{item.missingCount ? ` · ${item.missingCount} subjects missing` : ''} · {dateLabel(item.createdAt)}</p></div><span className={`status ${statusClass(item.status)}`}>{item.status === 'completed' ? (item.missingCount ? 'Partial' : 'Complete') : statusLabel(item.status)}</span><div className="button-row"><button className="button ghost small" type="button" onClick={() => void openExportDetails(item.id)}>Details</button>{item.status === 'completed' ? <a className="button secondary small" href={`/api/exports/${item.id}/download`}>Download ↓</a> : item.status === 'failed' ? <button className="button secondary small" type="button" onClick={() => void apiAction(`export-${item.id}`, `/api/exports/${item.id}/retry`)}>Retry export</button> : <span className="micro">Preparing export…</span>}{item.errorMessage ? <span className="notice danger">{item.errorMessage}</span> : null}</div></div>)}</div>}</section></div> : null}

        {tab !== 'overview' ? <nav className="button-row" aria-label="Section pages" style={{ marginTop: 18 }}><button className="button secondary" type="button" disabled={!cursor || loading} onClick={() => changePage(pageHistory.at(-1) || null, true)}>Previous</button><span className="micro">{tab === 'review' ? 'Up to 10 subjects per page' : 'History and subjects continue on the next page'}</span><button className="button secondary" type="button" disabled={!nextCursor || loading} onClick={() => changePage(nextCursor)}>Next</button>{cursor ? <button className="button ghost" type="button" onClick={() => { setPageHistory([]); changePage(null, true); }}>First page</button> : null}</nav> : null}
        {activeWork ? <div className="sticky-bar" style={{ marginTop: 18 }}><div className="row"><span className="spinner dark" /><div><strong>Work in progress</strong><p className="micro">Prompts, images or exports are being prepared. This page refreshes automatically.</p></div></div><button className="button secondary small" type="button" onClick={() => void load(true)}>Refresh now</button></div> : null}
        </div>
      </div>
      {exportDetails ? <div className="modal-backdrop"><div className="modal stack" role="dialog" aria-modal="true" aria-label="Export snapshot"><div className="modal-header"><h2>Export v{exportDetails.version} snapshot</h2><button className="icon-button" type="button" aria-label="Close export details" onClick={() => setExportDetails(null)}>×</button></div><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(exportDetails.manifest, null, 2)}</pre></div></div> : null}
      {exportConfirmOpen ? <div className="modal-backdrop"><div className="modal stack" role="dialog" aria-modal="true"><div className="modal-header"><div><div className="eyebrow">Export confirmation</div><h2>Create the next snapshot?</h2><p className="muted">The selected export mode and page size are saved in the manifest and do not change final selections or earlier exports.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setExportConfirmOpen(false)}>×</button></div><div className="field"><label htmlFor="export-mode">Images to include</label><select id="export-mode" value={exportMode} onChange={(event) => setExportMode(event.target.value as ExportMode)}><option value="finals">Final images only</option><option value="all">All generated images (including non-final candidates)</option></select><small>{exportMode === 'all' ? 'Every successfully converted candidate is included, even when another candidate is final. Candidates still converting or failed are omitted.' : 'Only the current final selection for each subject is included.'}</small></div><div className="field"><label>Page and PDF size</label><div className="grid grid-3"><div className="field"><label htmlFor="export-width">Width</label><input id="export-width" type="number" min="0.01" step="any" value={exportSize.width} onChange={(event) => setExportSize((current) => ({ ...current, width: event.target.value }))} /></div><div className="field"><label htmlFor="export-height">Height</label><input id="export-height" type="number" min="0.01" step="any" value={exportSize.height} onChange={(event) => setExportSize((current) => ({ ...current, height: event.target.value }))} /></div><div className="field"><label htmlFor="export-unit">Units</label><select id="export-unit" value={exportSize.unit} onChange={(event) => changeExportUnit(event.target.value as ExportSizeUnit)}>{EXPORT_SIZE_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></div></div><small>Default: 8.625 × 11.25 in. Changing units converts width and height while preserving the same physical size. PNG pages and PDF pages use this same size; physical units are rasterized at approximately 178 DPI.</small>{currentExportSizeError ? <small className="status danger">{currentExportSizeError}</small> : null}</div><div className="grid grid-3"><div className="metric success"><span className="metric-value">{exportMode === 'all' ? exportableCandidateCount : exportableFinalCount}</span><span className="metric-label">Images included</span></div><div className="metric warning"><span className="metric-value">{exportMode === 'all' ? book.progress.subjectCount - exportableSubjectCount : book.progress.subjectCount - exportableFinalCount}</span><span className="metric-label">Subjects missing</span></div><div className="metric"><span className="metric-value">{book.outputProfile.replaceAll('_', ' ')}</span><span className="metric-label">Output profile</span></div></div><div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setExportConfirmOpen(false)}>Cancel</button><button className="button" type="button" onClick={() => void confirmExport()} disabled={busy === 'create-export' || Boolean(currentExportSizeError) || (exportMode === 'finals' ? exportableFinalCount === 0 : exportableCandidateCount === 0)}>{busy === 'create-export' ? 'Queueing…' : 'Confirm and export'}</button></div></div></div> : null}

      {lightbox ? <div className="modal-backdrop" onClick={() => setLightbox(null)}><div className="lightbox" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><div className="modal-header"><div><div className="eyebrow">Candidate details</div><h2>{lightbox.subject.normalizedName} · Variant {lightbox.candidate.variantNumber}</h2><p className="muted">{lightbox.candidate.batch.name} · {dateLabel(lightbox.candidate.createdAt)}</p></div><div className="lightbox-header-actions"><ImageModelBadge model={lightbox.candidate.model} /><button className="icon-button" type="button" aria-label="Close" onClick={() => setLightbox(null)}>×</button></div></div><div className="lightbox-grid"><div className="lightbox-image">{lightbox.candidate.imageUrl ? <Image src={lightbox.candidate.imageUrl} alt={lightbox.subject.normalizedName + ', enlarged'} width={760} height={980} unoptimized /> : <div className="candidate-placeholder">Image unavailable</div>}</div><div className="stack lightbox-details"><div className="field lightbox-prompt"><label>Prompt used</label><div className="prompt-detail-content" role="textbox" aria-readonly="true" tabIndex={0}>{lightbox.candidate.promptUsed || 'Loading prompt…'}</div></div><div className="button-row lightbox-actions" style={{ justifyContent: 'flex-end' }}>{lightbox.candidate.status === 'succeeded' ? <><button className={`button ${candidateIsFinal(lightbox.subject, lightbox.candidate) ? 'secondary' : ''}`} type="button" onClick={() => void toggleFinalSelection(lightbox.subject, lightbox.candidate)}>{candidateIsFinal(lightbox.subject, lightbox.candidate) ? 'Remove final' : 'Set as final'}</button><button className={`button ghost ${isCoverSource(lightbox.candidate.id) ? 'secondary' : ''}`} type="button" onClick={() => void toggleCoverSource(lightbox.candidate)}>{isCoverSource(lightbox.candidate.id) ? 'Remove from cover' : 'Use for cover'}</button><button className="button ghost" type="button" onClick={() => openGenerateMore(lightbox.subject, lightbox.candidate)}>Improve image</button><Link className="button ghost" href={`/maze?source=${lightbox.candidate.id}`}>Create maze</Link></> : null}</div></div></div></div></div> : null}

      {generateMore ? <div className="modal-backdrop" onClick={() => { if (!generateMoreChatBusy && !generateMoreSubmitting) setGenerateMore(null); }}><div className="modal generate-more-modal stack" role="dialog" aria-modal="true" aria-labelledby="generate-more-title" onClick={(event) => event.stopPropagation()}><div className="modal-header"><div><div className="eyebrow">Prompt chat</div><h2 id="generate-more-title">Improve image · {generateMore.subject.normalizedName}</h2><p className="muted">Describe the improvement conversationally. The current prompt stays in history; the new image will use a new prompt revision.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setGenerateMore(null)} disabled={generateMoreChatBusy || generateMoreSubmitting}>×</button></div><div className="notice"><ImageModelBadge model={generateMore.candidate.model} /> Improving candidate V{generateMore.candidate.variantNumber}. The original model is selected by default; choose another model too if needed.</div><ImageModelSelector value={generateMore.imageModels} onChange={(imageModels) => setGenerateMore((current) => current ? { ...current, imageModels } : current)} variants={1} subjectCount={1} /><div className="chat-window" aria-live="polite">{generateMore.messages.map((message, index) => <div className={`chat-message ${message.role}`} key={`${message.role}-${index}`}><span className="chat-message-label">{message.role === 'user' ? 'You' : 'Prompt editor'}</span><p>{message.content}</p></div>)}{generateMoreChatBusy ? <div className="chat-message assistant"><span className="chat-message-label">Prompt editor</span><p><span className="spinner dark" /> Thinking about the prompt…</p></div> : null}</div><form className="generate-more-chat-form" onSubmit={(event) => void sendGenerateMoreMessage(event)}><div className="field"><label htmlFor="generate-more-input">What would you like to improve?</label><textarea id="generate-more-input" maxLength={4000} value={generateMoreInput} onChange={(event) => setGenerateMoreInput(event.target.value)} placeholder="Simplify the image by removing the feathers from the wings." disabled={generateMoreChatBusy || generateMoreSubmitting} /></div><button className="button secondary" type="submit" disabled={generateMoreChatBusy || generateMoreSubmitting || !generateMoreInput.trim()}>{generateMoreChatBusy ? 'Chatting…' : 'Send to prompt editor'}</button></form><div className="field"><label htmlFor="generate-more-prompt">Working prompt</label><textarea id="generate-more-prompt" maxLength={20000} value={generateMore.proposedPrompt} onChange={(event) => setGenerateMore((current) => current ? { ...current, proposedPrompt: event.target.value, ready: current.ready || event.target.value.trim() !== (current.candidate.promptUsed || '').trim() } : current)} disabled={generateMoreSubmitting} /><small>{generateMore.ready ? 'The prompt editor considers this request ready.' : 'Continue the chat or edit this prompt before generating.'}</small></div>{generateMoreError ? <div className="notice danger">{generateMoreError}</div> : null}<div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setGenerateMore(null)} disabled={generateMoreChatBusy || generateMoreSubmitting}>Cancel</button><button className="button" type="button" onClick={() => void submitGenerateMore()} disabled={generateMoreChatBusy || generateMoreSubmitting || !generateMore.proposedPrompt.trim() || !generateMore.imageModels.length || (!generateMore.ready && generateMore.proposedPrompt.trim() === (generateMore.candidate.promptUsed || '').trim())}>{generateMoreSubmitting ? <><span className="spinner" />Queueing image…</> : 'Create improved image'}</button></div></div></div> : null}


      {importOpen ? <div className="drawer-backdrop"><aside className="drawer"><div className="drawer-header"><div><div className="eyebrow">Add subjects</div><h2>Grow this book</h2><p className="muted">Review every imported row before it changes the book. Existing subjects stay untouched.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setImportOpen(false)}>×</button></div><div className="stack"><div className="field"><label htmlFor="import-mode">Import mode</label><select id="import-mode" value={importMode} onChange={(event) => setImportMode(event.target.value as typeof importMode)}><option value="append">Add subjects</option><option value="review">Review possible duplicates only</option></select><small>Review mode never writes subjects; it only records the preview result in the interface.</small></div><div className="field"><label htmlFor="import-format">Input format</label><select id="import-format" value={importFormat} onChange={(event) => setImportFormat(event.target.value)}><option value="auto">Detect automatically</option><option value="csv">CSV</option><option value="text">One subject per line</option><option value="combined">Directions + subjects</option></select></div><div className="field"><label htmlFor="import-text">Subject list or mega-prompt</label><textarea id="import-text" value={importText} onChange={(event) => { setImportText(event.target.value); setPreview(null); }} placeholder={'position,subject,constraints,variant_notes\n1,\"One large pumpkin\",\"No face\",\"Centered\"\n2,\"One owl on a branch\",\"Simple feathers\",\"Left-facing\"'} style={{ minHeight: 210 }} /><div className="button-row"><label className="button secondary small" htmlFor="import-file">Upload CSV/TXT<input id="import-file" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={handleImportFile} hidden /></label><button className="button small" type="button" onClick={() => void previewImport()} disabled={!importText.trim() || busy === 'preview-import'}>{busy === 'preview-import' ? 'Reading…' : 'Review import'}</button></div></div>{preview ? <div className="stack"><div className="notice success">{preview.subjects.length} subject{preview.subjects.length === 1 ? '' : 's'} detected as {preview.format}. Nothing has been added yet.</div>{preview.detectedTitle ? <div className="notice">Detected title: <strong>{preview.detectedTitle}</strong>. The current book title remains unchanged.</div> : null}{preview.detectedDirections ? <div className="notice">Additional context detected in the import will be used with the book title and subject catalog when prompts are prepared.</div> : null}{preview.needsLlmFallback ? <div className="notice warning">This preview contains an LLM interpretation. Confirm the reviewed rows before adding them.</div> : null}{preview.warnings.length ? <div className="notice warning"><strong>{preview.warnings.length} warning{preview.warnings.length === 1 ? '' : 's'}</strong><ul>{preview.warnings.map((warning, index) => <li key={index}>{warning.message}</li>)}</ul></div> : null}{preview.errors.length ? <div className="notice danger"><strong>Resolve these issues first</strong><ul>{preview.errors.map((item, index) => <li key={index}>{item.message}</li>)}</ul></div> : null}<div className="import-preview">{preview.subjects.map((subject, index) => <div className="preview-row" key={index}><span className="subject-position">{String(index + 1).padStart(2, '0')}</span><div className="preview-fields"><input value={subject.rawSubject} onChange={(event) => editPreview(index, 'rawSubject', event.target.value)} aria-label={'Subject ' + (index + 1)} /><input value={subject.constraints || ''} onChange={(event) => editPreview(index, 'constraints', event.target.value)} placeholder="Local constraints" aria-label={'Constraints ' + (index + 1)} /><input value={subject.variantNotes || ''} onChange={(event) => editPreview(index, 'variantNotes', event.target.value)} placeholder="Variant notes" aria-label={'Variant notes ' + (index + 1)} /></div><div className="preview-actions"><button className="icon-button" type="button" onClick={() => movePreview(index, -1)} disabled={index === 0} aria-label={'Move subject ' + (index + 1) + ' up'}>↑</button><button className="icon-button" type="button" onClick={() => movePreview(index, 1)} disabled={index === preview.subjects.length - 1} aria-label={'Move subject ' + (index + 1) + ' down'}>↓</button><button className="icon-button" type="button" onClick={() => removePreview(index)} aria-label={'Remove subject ' + (index + 1)}>×</button></div></div>)}</div><div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setPreview(null)}>Edit input</button>{importMode === 'review' ? <button className="button" type="button" onClick={() => void confirmImport()} disabled={Boolean(preview.errors.length) || !preview.subjects.length || busy === 'confirm-import'}>{busy === 'confirm-import' ? 'Reviewing…' : 'Review without adding'}</button> : <button className="button" type="button" onClick={() => void confirmImport()} disabled={Boolean(preview.errors.length) || !preview.subjects.length || busy === 'confirm-import'}>{busy === 'confirm-import' ? 'Adding…' : 'Add subjects to book'}</button>}</div></div> : <div className="notice">The import preview flags duplicates, ambiguous lines and existing subjects before anything is added.</div>}</div></aside></div> : null}
      {promptEditor ? <div className="modal-backdrop"><div className="modal"><div className="modal-header"><div><div className="eyebrow">Prompt revision</div><h2>Edit {promptEditor.normalizedName}</h2><p className="muted">Save creates a new revision. Earlier prompts and candidates remain available.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setPromptEditor(null)}>×</button></div><div className="prompt-editor">{promptEditor.warnings?.length ? <div className="notice warning"><strong>Import warnings</strong><ul>{promptEditor.warnings.map((warning, index) => <li key={index}>{warning.message || 'Review this subject.'}</li>)}</ul></div> : null}<div className="grid grid-2"><div className="field"><label>Subject</label><input value={promptDraft.rawSubject} onChange={(event) => setPromptDraft((draft) => ({ ...draft, rawSubject: event.target.value }))} /></div><div className="field"><label>Constraints</label><input value={promptDraft.constraints} onChange={(event) => setPromptDraft((draft) => ({ ...draft, constraints: event.target.value }))} /></div></div><div className="field"><label>Variant notes</label><input value={promptDraft.variantNotes} onChange={(event) => setPromptDraft((draft) => ({ ...draft, variantNotes: event.target.value }))} /></div><div className="field"><label>Canonical prompt</label><textarea value={promptDraft.canonicalPrompt} onChange={(event) => setPromptDraft((draft) => ({ ...draft, canonicalPrompt: event.target.value }))} /><small>This is the shared subject and style base. Every variant keeps these requirements.</small></div><div className="prompt-variant-grid">{promptDraft.variants.map((variant, index) => <div className="field" key={index}><label>Variant {index + 1} · composition instruction</label><textarea value={variant} onChange={(event) => setPromptDraft((draft) => ({ ...draft, variants: draft.variants.map((value, valueIndex) => valueIndex === index ? event.target.value : value) }))} /><small>The server combines this composition change with the canonical prompt before generation.</small></div>)}</div>{promptEditor.promptRevisions.length > 0 ? <div className="stack"><h3>Revision history</h3><div className="activity-list">{promptEditor.promptRevisions.map((revision) => <div className="activity-row" key={revision.id}><span className="activity-dot" /><div><details><summary>Revision {revision.revisionNumber}</summary><p>{revision.canonicalPrompt}</p>{revision.variants.map((variant) => <p key={variant.id}>{variant.variantNumber}. {variant.prompt}</p>)}</details><p className="micro">{revision.status} · {revision.preparationMethod} · {revision.variantCount} variants · {dateLabel(revision.createdAt)}</p></div></div>)}</div></div> : null}<div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setPromptEditor(null)}>Cancel</button>{revisionCursor ? <button className="button secondary" type="button" onClick={() => void loadMoreRevisions()}>Earlier revisions</button> : null}<button className="button" type="button" onClick={() => void savePrompt()} disabled={busy === `save-prompt-${promptEditor.id}` || !promptDraft.canonicalPrompt.trim() || promptDraft.variants.length === 0}>{busy === `save-prompt-${promptEditor.id}` ? 'Saving…' : 'Save and approve'}</button></div></div></div></div> : null}

      {settingsOpen ? <div className="modal-backdrop"><form className="modal stack" onSubmit={(event) => { event.preventDefault(); void saveSettings(); }}><div className="modal-header"><div><div className="eyebrow">Book settings</div><h2>Edit book details</h2><p className="muted">New prompt work uses the selected brand and override. The book direction is inferred from its title and subjects.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setSettingsOpen(false)}>×</button></div><div className="field"><label>Title</label><input value={settings.title} onChange={(event) => setSettings((draft) => ({ ...draft, title: event.target.value }))} required /></div><div className="grid grid-2"><div className="field"><label>Audience</label><input value={settings.audience} onChange={(event) => setSettings((draft) => ({ ...draft, audience: event.target.value }))} /></div><div className="field"><label>Variants per model</label><select value={settings.defaultVariantCount} onChange={(event) => setSettings((draft) => ({ ...draft, defaultVariantCount: Number(event.target.value) }))}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select></div></div><ImageModelSelector value={settings.imageModels} onChange={(imageModels) => setSettings((draft) => ({ ...draft, imageModels }))} variants={settings.defaultVariantCount} /><p className="micro">Model changes apply to future generations and imports. Queued and historical candidates keep their model.</p><div className="field"><label>Brand / author style</label><select value={settings.brandId} onChange={(event) => setSettings((draft) => ({ ...draft, brandId: event.target.value }))}><option value="">No brand profile</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select><small><a href="/brands">Manage brand profiles</a> or choose no profile for a generic book style.</small></div><div className="field"><label>Book-specific brand override</label><textarea value={settings.brandOverride} onChange={(event) => setSettings((draft) => ({ ...draft, brandOverride: event.target.value }))} placeholder="Optional differences for this book only." /><small>Overrides are combined with the selected brand for new prompt preparation.</small></div><div className="notice">Book-level direction is inferred automatically from the title and the current subject catalog. Add or edit subjects to refine the collection context.</div><div className="button-row" style={{ justifyContent: 'space-between' }}><button className="button danger" type="button" onClick={() => { setSettingsOpen(false); setDeleteOpen(true); }}>Delete book</button><div className="button-row"><button className="button secondary" type="button" onClick={() => setSettingsOpen(false)}>Cancel</button><button className="button" type="submit" disabled={busy === 'save-settings' || !settings.imageModels.length}>{busy === 'save-settings' ? 'Saving…' : 'Save settings'}</button></div></div></form></div> : null}

      {deleteOpen ? <div className="modal-backdrop" role="presentation"><div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="delete-book-title" aria-describedby="delete-book-description"><div className="modal-header"><div><div className="eyebrow" style={{ color: 'var(--danger)' }}>Permanent action</div><h2 id="delete-book-title">Delete this book?</h2><p id="delete-book-description" className="muted">This permanently removes the book and cannot be undone. Confirm only if you want to remove the entire workspace.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setDeleteOpen(false)}>×</button></div><div className="notice danger">You are about to delete <strong>{book.title}</strong>, including all subjects, prompt history, candidates, generated SVG assets, temporary conversion files, imports, saved mazes with all versions and solutions, export records and ZIP archives.</div><div className="button-row" style={{ justifyContent: 'flex-end' }}><button className="button secondary" type="button" onClick={() => setDeleteOpen(false)}>Keep book</button><button className="button danger" type="button" onClick={() => void deleteBook()} disabled={busy === 'delete-book'}>{busy === 'delete-book' ? 'Deleting…' : 'Delete permanently'}</button></div></div></div> : null}
    </BookShell>
  );
}
