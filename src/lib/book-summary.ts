type CandidateState = {
  status: string;
  normalizedPath: string | null;
  batch?: { status: string };
};

export type SubjectState = {
  status: string;
  promptError?: string | null;
  currentPromptRevision?: { status: string } | null;
  finalSelection: unknown | null;
  candidates: CandidateState[];
};

const promptWorkStatuses = ['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed'];
const conversionStatuses = ['vectorization_queued', 'vectorizing'];

export function isReadyCandidate(candidate: CandidateState) {
  return candidate.status === 'succeeded' && Boolean(candidate.normalizedPath);
}

function isActiveCandidate(candidate: CandidateState) {
  if (candidate.status === 'running' || conversionStatuses.includes(candidate.status)) return true;
  return candidate.status === 'queued' && !['paused', 'cancelled'].includes(candidate.batch?.status || '');
}

function isPausedSubject(subject: SubjectState) {
  return subject.candidates.some((candidate) => candidate.status === 'queued' && candidate.batch?.status === 'paused');
}

function hasActiveWork(subject: SubjectState) {
  return promptWorkStatuses.includes(subject.status) || subject.candidates.some(isActiveCandidate);
}

export function isReadyForReview(subject: SubjectState) {
  return !subject.finalSelection && subject.candidates.some(isReadyCandidate);
}

export function subjectNeedsAttention(subject: SubjectState) {
  if (subject.status === 'needs_attention' && subject.promptError) return true;
  // A historical failed variant does not block a subject that has usable
  // images, a final selection, or work still running/paused.
  return !subject.finalSelection
    && !subject.candidates.some(isReadyCandidate)
    && !hasActiveWork(subject)
    && !isPausedSubject(subject)
    && (subject.status === 'needs_attention' || subject.candidates.some((candidate) => candidate.status === 'failed'));
}

export function summarizeBookSubjects(subjects: SubjectState[]) {
  return {
    subjectCount: subjects.length,
    selectedCount: subjects.filter((subject) => Boolean(subject.finalSelection)).length,
    candidateCount: subjects.reduce((count, subject) => count + subject.candidates.length, 0),
    readyCandidateCount: subjects.reduce((count, subject) => count + subject.candidates.filter(isReadyCandidate).length, 0),
    reviewSubjectCount: subjects.filter(isReadyForReview).length,
    activeSubjectCount: subjects.filter(hasActiveWork).length,
    promptWorkCount: subjects.filter((subject) => promptWorkStatuses.includes(subject.status)).length,
    imageWorkCount: subjects.filter((subject) => subject.candidates.some(isActiveCandidate)).length,
    pausedSubjectCount: subjects.filter(isPausedSubject).length,
    attentionCount: subjects.filter(subjectNeedsAttention).length,
    promptErrorCount: subjects.filter((subject) => subject.status === 'needs_attention' && subject.promptError).length,
    readyPromptCount: subjects.filter((subject) => !subject.candidates.length && subject.currentPromptRevision?.status === 'approved').length,
  };
}

export type BookProgress = ReturnType<typeof summarizeBookSubjects>;
export type BookSection = 'overview' | 'cover' | 'subjects' | 'prompts' | 'generate' | 'review' | 'exports';
export type BookNavGroup = 'overview' | 'cover' | 'content';
export type BookReviewFilter = 'all' | 'ready' | 'missing' | 'selected' | 'failed' | 'attention';

export const BOOK_SECTIONS: BookSection[] = ['overview', 'cover', 'subjects', 'prompts', 'generate', 'review', 'exports'];
export const BOOK_CONTENT_SECTIONS: BookSection[] = ['subjects', 'prompts', 'generate', 'review', 'exports'];

export function isBookSection(value: string | null): value is BookSection {
  return Boolean(value && (BOOK_SECTIONS as string[]).includes(value));
}

export function bookNavGroup(section: BookSection): BookNavGroup {
  if (section === 'overview' || section === 'cover') return section;
  return 'content';
}

export function bookNavDefaultSection(group: BookNavGroup): BookSection {
  if (group === 'overview') return 'overview';
  if (group === 'cover') return 'cover';
  return 'subjects';
}

export type BookSummary = {
  id: string;
  title: string;
  brand: { id: string; name: string } | null;
  createdAt: string;
  lastActivityAt: string;
  previewImageUrl: string | null;
  progress: BookProgress;
  exports: Array<{ id: string; version: number; exportMode: string; includedCount: number; missingCount: number; createdAt: string }>;
};

type BookAction = { label: string; tab: BookSection; filter?: BookReviewFilter };
type HomeState = { label: string; tone: 'brand' | 'danger' | 'neutral' | 'success'; action: BookAction };

export function bookSectionUrl(bookId: string, tab: BookSection, filter?: BookReviewFilter) {
  const search = new URLSearchParams({ tab });
  if (filter) search.set('filter', filter);
  return `/books/${encodeURIComponent(bookId)}?${search}`;
}

export function getBookHomeState(book: Pick<BookSummary, 'progress' | 'exports'>): HomeState {
  const progress = book.progress;
  const reviewAction: BookAction = {
    label: `Review ${progress.reviewSubjectCount} ${progress.reviewSubjectCount === 1 ? 'subject' : 'subjects'}`,
    tab: 'review', filter: 'ready',
  };
  if (!progress.subjectCount) return { label: 'No subjects yet', tone: 'neutral', action: { label: 'Add subjects', tab: 'subjects' } };
  if (progress.activeSubjectCount) return {
    label: progress.imageWorkCount ? 'Images in progress' : 'Preparing prompts', tone: 'brand',
    action: progress.reviewSubjectCount ? reviewAction : { label: 'View progress', tab: progress.imageWorkCount ? 'generate' : 'prompts' },
  };
  if (progress.attentionCount) return {
    label: `${progress.attentionCount} ${progress.attentionCount === 1 ? 'subject needs' : 'subjects need'} attention`, tone: 'danger',
    action: { label: 'View issues', tab: progress.promptErrorCount ? 'prompts' : 'review', filter: progress.promptErrorCount ? undefined : 'attention' },
  };
  if (progress.pausedSubjectCount) return {
    label: 'Generation paused', tone: 'neutral',
    action: progress.reviewSubjectCount ? reviewAction : { label: 'Open generation', tab: 'generate' },
  };
  if (progress.selectedCount === progress.subjectCount) return { label: 'Final selections complete', tone: 'success', action: { label: 'Open exports', tab: 'exports' } };
  if (book.exports[0]?.exportMode === 'all') return { label: 'All-images export available', tone: 'neutral', action: { label: 'Open gallery', tab: 'review' } };
  if (progress.reviewSubjectCount) return {
    label: `${progress.reviewSubjectCount} ${progress.reviewSubjectCount === 1 ? 'subject needs' : 'subjects need'} a final choice`, tone: 'brand', action: reviewAction,
  };
  return { label: 'No images ready yet', tone: 'neutral', action: progress.readyPromptCount ? { label: 'Open generation', tab: 'generate' } : { label: 'Open prompts', tab: 'prompts' } };
}
