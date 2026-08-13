import type { ParseResult, ParseWarning, ParsedSubject } from './types';

type CsvRow = string[];

function compact(value: string | undefined) {
  return (value || '').replace(/\s+/g, ' ').trim();
}

function normalizeForDuplicate(value: string) {
  return compact(value)
    .toLowerCase()
    .replace(/^\d{1,3}[.)\-:]\s*/, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

export function normalizeSubjectForComparison(value: string) {
  return normalizeForDuplicate(value);
}

function interiorBlankLineWarnings(input: string): ParseWarning[] {
  const lines = input.split(/\r?\n/);
  return lines.flatMap((line, index) => {
    if (line.trim()) return [];
    const hasContentBefore = lines.slice(0, index).some((item) => item.trim());
    const hasContentAfter = lines.slice(index + 1).some((item) => item.trim());
    return hasContentBefore && hasContentAfter
      ? [{ code: 'empty_row', message: `Line ${index + 1} is empty and will be ignored.`, position: index + 1 }]
      : [];
  });
}

function parseCsvRows(input: string, delimiter = ','): { rows: CsvRow[]; errors: ParseWarning[] } {
  const rows: CsvRow[] = [];
  const errors: ParseWarning[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    const next = input[index + 1];

    if (character === '"') {
      if (quoted && next === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (!quoted && character === delimiter) {
      row.push(field);
      field = '';
      continue;
    }

    if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && next === '\n') index += 1;
      row.push(field);
      field = '';
      if (row.some((value) => compact(value))) rows.push(row);
      row = [];
      continue;
    }

    field += character;
  }

  if (quoted) errors.push({ code: 'csv_unclosed_quote', message: 'CSV contains an unclosed quoted field.' });
  if (field || row.length > 0) {
    row.push(field);
    if (row.some((value) => compact(value))) rows.push(row);
  }

  return { rows, errors };
}

function headerIndex(headers: string[], names: string[]) {
  return headers.findIndex((header) => names.includes(compact(header).toLowerCase()));
}

function parseCsv(input: string): ParseResult {
  const delimiter = input.includes(';') && !input.includes(',') ? ';' : ',';
  const normalizedInput = input.replace(/^\uFEFF/, '');
  const parsed = parseCsvRows(normalizedInput, delimiter);
  const warnings: ParseWarning[] = interiorBlankLineWarnings(input);
  const errors = [...parsed.errors];
  const rows = parsed.rows;

  if (rows.length === 0) {
    return { format: 'csv', subjects: [], warnings, errors: [{ code: 'empty_input', message: 'No subject rows were found.' }], needsLlmFallback: false };
  }

  const first = rows[0].map((value) => compact(value).toLowerCase());
  const hasHeader = first.some((value) => ['subject', 'position', 'constraints', 'variant_notes'].includes(value));
  const singleColumnWithoutHeader = !hasHeader && rows.every((row) => row.length === 1);
  const headers = hasHeader ? first : singleColumnWithoutHeader ? ['subject'] : ['position', 'subject', 'constraints', 'variant_notes'];
  const body = hasHeader ? rows.slice(1) : rows;
  const subjectIndex = headerIndex(headers, ['subject', 'raw_subject', 'name', 'item']);
  const positionIndex = headerIndex(headers, ['position', 'index', 'number']);
  const constraintsIndex = headerIndex(headers, ['constraints', 'constraint', 'notes']);
  const variantNotesIndex = headerIndex(headers, ['variant_notes', 'variant', 'composition']);

  if (subjectIndex < 0) errors.push({ code: 'csv_subject_column_missing', message: 'CSV must contain a subject column.' });

  const subjects: ParsedSubject[] = [];
  body.forEach((values, rowIndex) => {
    const rawSubject = subjectIndex >= 0 ? compact(values[subjectIndex]) : compact(values[0]);
    if (!rawSubject) {
      warnings.push({ code: 'empty_subject', message: `CSV row ${rowIndex + (hasHeader ? 2 : 1)} has no subject.`, position: rowIndex + 1 });
      return;
    }

    const rawPosition = positionIndex >= 0 ? compact(values[positionIndex]) : '';
    const position = rawPosition ? Number.parseInt(rawPosition, 10) : undefined;
    if (rawPosition && (!Number.isInteger(position) || (position as number) < 1)) {
      errors.push({ code: 'invalid_position', message: `CSV row ${rowIndex + (hasHeader ? 2 : 1)} has an invalid position.`, position: rowIndex + 1 });
    }

    subjects.push({
      position: Number.isInteger(position) ? position : undefined,
      rawSubject,
      constraints: constraintsIndex >= 0 ? compact(values[constraintsIndex]) || undefined : undefined,
      variantNotes: variantNotesIndex >= 0 ? compact(values[variantNotesIndex]) || undefined : undefined,
    });
  });

  return { format: 'csv', subjects, warnings, errors, needsLlmFallback: errors.length > 0 };
}

function parseLines(input: string): ParseResult {
  const warnings: ParseWarning[] = interiorBlankLineWarnings(input);
  const subjects: ParsedSubject[] = [];
  let numbered = false;

  input.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const match = trimmed.match(/^(\d{1,3})[.)\-:]\s*(.+)$/);
    if (match) {
      numbered = true;
      subjects.push({ position: Number.parseInt(match[1], 10), rawSubject: compact(match[2]) });
      return;
    }
    if (/^(?:subject|soggetto)\s*:/i.test(trimmed)) {
      subjects.push({ rawSubject: compact(trimmed.replace(/^(?:subject|soggetto)\s*:/i, '')) });
      return;
    }
    subjects.push({ rawSubject: compact(trimmed) });
    if (trimmed.length < 4) warnings.push({ code: 'short_subject', message: `Line ${index + 1} is unusually short.`, position: index + 1 });
  });

  return { format: numbered ? 'numbered' : 'text', subjects, warnings, errors: [], needsLlmFallback: false };
}

function looksLikeAmbiguousText(input: string) {
  const lines = input.split(/\r?\n/);
  const nonEmpty = lines.map((line) => line.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;

  const numberedLines = nonEmpty.filter((line) => /^\d{1,3}[.)\-:]\s+/.test(line));
  const firstNumberedIndex = lines.findIndex((line) => /^\s*\d{1,3}[.)\-:]\s+/.test(line));
  const hasHeading = nonEmpty.some((line) => /^#{1,6}\s+/.test(line));
  const hasMarkdownEmphasis = nonEmpty.some((line) => /(?:\*\*.+\*\*|__.+__)/.test(line));
  const hasSubjectLabel = nonEmpty.some((line) => /^(?:subject|soggetto)\s*:/i.test(line));
  const hasBulletList = nonEmpty.filter((line) => /^[-*•]\s+/.test(line)).length >= 2;
  const hasPreambleBeforeNumberedItems = numberedLines.length >= 2 && firstNumberedIndex > 0;
  const hasTitleLikePreamble = nonEmpty.length >= 3 && /\b(?:book|coloring|interior|order|subject|page|pages|collection|edition|prompt)\b/i.test(nonEmpty[0]);
  const hasSeparatedBlocks = /\r?\n\s*\r?\n/.test(input) && nonEmpty.length >= 3;
  const hasInlineInstructions = nonEmpty.some((line) =>
    /(?:show|showing|use|keep|avoid|without|including|exclude|do not|don't)\b/i.test(line)
    && (/[.!?;]/.test(line) || line.length > 120),
  );

  return hasHeading
    || hasMarkdownEmphasis
    || hasSubjectLabel
    || hasBulletList
    || hasPreambleBeforeNumberedItems
    || hasTitleLikePreamble
    || hasSeparatedBlocks
    || hasInlineInstructions;
}

type EditorialMarker = {
  lineIndex: number;
  position?: number;
  rawSubject: string;
};

function stripMarkdownDecorators(value: string) {
  return value
    .trim()
    .replace(/^(?:\*\*|__|`)+/, '')
    .replace(/(?:\*\*|__|`)+$/, '')
    .trim();
}

function editorialMarker(line: string, lineIndex: number): EditorialMarker | null {
  const cleaned = stripMarkdownDecorators(line);
  const numbered = cleaned.match(/^(\d{1,3})[.)\-:]\s*(?:subject|soggetto)\s*:\s*(.*)$/i);
  if (numbered) {
    return {
      lineIndex,
      position: Number.parseInt(numbered[1], 10),
      rawSubject: compact(numbered[2]),
    };
  }

  const labelled = cleaned.match(/^(?:subject|soggetto)\s*:\s*(.*)$/i);
  return labelled ? { lineIndex, rawSubject: compact(labelled[1]) } : null;
}

function editorialMarkers(lines: string[]) {
  return lines.flatMap((line, lineIndex) => {
    const marker = editorialMarker(line, lineIndex);
    return marker ? [marker] : [];
  });
}

function markdownHeading(value: string) {
  return value.trim().match(/^#{1,6}\s+(.+)$/)?.[1]?.trim() || null;
}

function parseEditorialOrder(input: string): ParseResult {
  const lines = input.split(/\r?\n/);
  const markers = editorialMarkers(lines);
  const firstMarker = markers[0];
  const detectedTitle = lines
    .slice(0, firstMarker?.lineIndex || 0)
    .map((line) => markdownHeading(line))
    .find(Boolean);
  const preamble = lines
    .slice(0, firstMarker?.lineIndex || 0)
    .map((line) => line.trim())
    .filter((line) => line && !markdownHeading(line) && stripMarkdownDecorators(line) !== detectedTitle)
    .join(' ');

  const subjects = markers.map((marker, index) => {
    const nextMarkerLine = markers[index + 1]?.lineIndex ?? lines.length;
    const instructions = lines
      .slice(marker.lineIndex + 1, nextMarkerLine)
      .map((line) => stripMarkdownDecorators(line).replace(/^[-*•]\s+/, '').trim())
      .filter(Boolean)
      .join(' ');

    return {
      position: marker.position,
      rawSubject: marker.rawSubject,
      constraints: instructions || undefined,
    } satisfies ParsedSubject;
  });

  return {
    format: 'editorial_order',
    subjects,
    detectedTitle: detectedTitle ? stripMarkdownDecorators(detectedTitle) : undefined,
    detectedDirections: preamble || undefined,
    warnings: [],
    errors: [],
    needsLlmFallback: false,
  };
}

function looksLikeEditorialOrder(input: string) {
  const markers = editorialMarkers(input.split(/\r?\n/));
  return markers.some((marker) => marker.position !== undefined);
}

function parseCombined(input: string, inputFormatHint?: string): ParseResult | null {
  const delimiters = [/^\s*---\s*subjects\s*---\s*$/im, /^\s*##?\s*subjects\s*$/im, /^\s*##?\s*soggetti\s*$/im];
  for (const delimiter of delimiters) {
    const match = delimiter.exec(input);
    if (!match || match.index === undefined) continue;
    const generalDirections = input.slice(0, match.index).trim();
    const subjectsInput = input.slice(match.index + match[0].length).trim();
    const parsed = inputFormatHint === 'csv' || (inputFormatHint !== 'text' && looksLikeCsv(subjectsInput))
      ? parseCsv(subjectsInput)
      : parseLines(subjectsInput);
    return {
      ...parsed,
      format: 'combined',
      detectedDirections: generalDirections,
      warnings: [{ code: 'combined_input', message: 'Additional import context was detected before the subjects separator.' }, ...parsed.warnings],
    };
  }
  return null;
}

function looksLikeCsv(input: string) {
  const lines = input.split(/\r?\n/).filter((line) => line.trim());
  const firstLine = lines[0]?.toLowerCase().trim() || '';
  if (firstLine === 'subject' || firstLine === 'position,subject' || firstLine === 'position;subject') return true;
  if (!firstLine.includes(',') && !firstLine.includes(';')) return false;
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const firstFields = parseCsvRows(lines[0], delimiter).rows[0]?.length || 0;
  if (firstFields < 2) return false;
  const sampleSize = Math.min(lines.length, 5);
  const matchingRows = lines.slice(0, sampleSize).filter((line) => parseCsvRows(line, delimiter).rows[0]?.length === firstFields);
  return matchingRows.length >= Math.min(2, sampleSize);
}

function normalizeConstraintPhrase(value: string) {
  return compact(value).toLowerCase().replace(/^(?:a|an|the|one)\s+/, '').replace(/\s+/g, ' ');
}

function findConstraintConflict(value: string) {
  const negative = [...value.matchAll(/\b(?:no|without|exclude|excluding|do not include|don't include)\s+(?:(?:a|an|the|one)\s+)?([a-z][a-z\s-]{0,32}?)(?=,|;|\.|!|\?|$|\s+(?:and|but|with|without|no|include|including)\b)/gi)].map((match) => normalizeConstraintPhrase(match[1]));
  const positive = [...value.matchAll(/\b(?:with|include|including|show|showing|add)\s+(?!(?:no|without|exclude|excluding|do not|don't)\b)(?:(?:a|an|the|one)\s+)?([a-z][a-z\s-]{0,32}?)(?=,|;|\.|!|\?|$|\s+(?:and|but|with|without|no|include|including)\b)/gi)].map((match) => normalizeConstraintPhrase(match[1]));
  for (const excluded of negative) {
    for (const included of positive) {
      if (excluded && included && (excluded.includes(included) || included.includes(excluded))) return { excluded, included };
    }
  }
  return null;
}

export function validateParsedSubjects(result: ParseResult): ParseResult {
  const warnings = [...result.warnings];
  const errors = [...result.errors];
  const seenPositions = new Set<number>();
  const seenSubjects = new Map<string, number>();
  let explicitPositionCount = 0;

  result.subjects.forEach((subject, index) => {
    if (!compact(subject.rawSubject)) {
      errors.push({ code: 'empty_subject', message: `Subject ${index + 1} has no usable text.`, position: subject.position || index + 1 });
      return;
    }
    const position = subject.position;
    if (position !== undefined) {
      explicitPositionCount += 1;
      if (seenPositions.has(position)) errors.push({ code: 'duplicate_position', message: `Position ${position} is duplicated.`, position });
      seenPositions.add(position);
    }

    const normalized = normalizeForDuplicate(subject.rawSubject);
    const previous = seenSubjects.get(normalized);
    if (previous) warnings.push({ code: 'duplicate_subject', message: `Subject ${index + 1} duplicates subject ${previous}.`, position: position || index + 1 });
    else seenSubjects.set(normalized, position || index + 1);

    const genericWords = new Set(['object', 'thing', 'item', 'shape', 'design', 'something', 'stuff', 'scene']);
    if (normalized.length < 4 || genericWords.has(normalized)) warnings.push({ code: 'generic_subject', message: `Subject ${index + 1} may be too generic.`, position: position || index + 1 });

    const conflict = findConstraintConflict([subject.constraints, subject.variantNotes].filter(Boolean).join(' '));
    if (conflict) warnings.push({ code: 'contradictory_constraints', message: `Subject ${index + 1} excludes “${conflict.excluded}” but also requests “${conflict.included}”.`, position: position || index + 1 });
  });

  if (result.subjects.length === 0) errors.push({ code: 'empty_input', message: 'At least one usable subject is required.' });
  if (explicitPositionCount > 0 && explicitPositionCount !== result.subjects.length) warnings.push({ code: 'partial_positions', message: 'Some subjects have positions and others will receive positions when added to the book.' });
  return { ...result, warnings, errors, needsLlmFallback: result.needsLlmFallback || errors.length > 0 };
}

export function parseSubjectInput(subjectsInput: string, inputFormatHint = 'auto'): ParseResult {
  const input = subjectsInput.trim();
  if (!input) return validateParsedSubjects({ format: 'text', subjects: [], warnings: [], errors: [{ code: 'empty_input', message: 'Subjects input is empty.' }], needsLlmFallback: false });

  // Editorial orders are a common source format: a markdown title, followed
  // by numbered "SUBJECT:" blocks and one or more local instruction lines.
  // Detect them before the generic line parser so metadata is not imported as
  // subjects and the instructions remain attached to the correct subject.
  if (inputFormatHint !== 'csv' && (inputFormatHint === 'editorial_order' || looksLikeEditorialOrder(input))) {
    return validateParsedSubjects(parseEditorialOrder(input));
  }

  const combined = parseCombined(input, inputFormatHint);
  if (combined) return validateParsedSubjects(combined);

  const result = inputFormatHint === 'csv'
    ? parseCsv(input)
    : inputFormatHint === 'text' || inputFormatHint === 'numbered'
      ? parseLines(input)
      : looksLikeCsv(input) ? parseCsv(input) : parseLines(input);
  const validated = validateParsedSubjects(result);
  if (inputFormatHint === 'auto' && (result.format === 'text' || result.format === 'numbered') && looksLikeAmbiguousText(input)) {
    return {
      ...validated,
      warnings: [
        ...validated.warnings,
        { code: 'ambiguous_structure', message: 'The source mixes editorial text and subject data. An AI interpretation will be proposed for review.' },
      ],
      needsLlmFallback: true,
    };
  }
  return validated;
}
