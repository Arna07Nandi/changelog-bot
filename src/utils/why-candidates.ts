import {
  MAX_WHY_CANDIDATE_LINE_LENGTH,
  MIN_WHY_CANDIDATE_LINE_LENGTH,
} from '@/constants/why.js';
import {
  WHY_SECTION_ALIASES,
  type WhyCanonicalSectionName,
} from '@/constants/why-section-aliases.js';
import { escapeRegExp } from '@/utils/escape.js';
import { hasSafeInlineMarkdown } from '@/utils/inline-markdown.js';
import { isUndefined } from '@/utils/is.js';

const TARGET_SECTION_LABEL_PATTERN = Array.from(WHY_SECTION_ALIASES.keys())
  .sort((left, right) => right.length - left.length)
  .map(escapeRegExp)
  .join('|');
const TARGET_SECTION_LABEL_ONLY_RE = new RegExp(
  `^\\s*(?:[-*]\\s+)?(?:\\*\\*|__)?(?<name>${TARGET_SECTION_LABEL_PATTERN})\\s*[?？]?(?:(?:\\*\\*|__)\\s*[:：]?|[:：]\\s*(?:\\*\\*|__)?)?\\s*$`,
  'iu',
);
const TARGET_INLINE_LABEL_RE = new RegExp(
  `^\\s*(?:[-*]\\s+)?(?:\\*\\*|__)?(?<name>${TARGET_SECTION_LABEL_PATTERN})(?:(?:[.!?。！？]?(?:\\*\\*|__)?)\\s*[:：]\\s*|[.!?。！？](?:\\*\\*|__)\\s+)(?<text>[^\\n]+)$`,
  'iu',
);
const TEMPLATE_LABEL_RE =
  /^\s*(?:[-*]\s+)?(?:\*\*|__)?[\p{L}\p{N}][\p{L}\p{N}\s?/._-]{0,48}(?:(?:\*\*|__)?\s*[:：]|[:：]\s*(?:\*\*|__)?)\s*$/u;
const TEMPLATE_FIELD_LABELS = new Set([
  'approach',
  'implementation',
  'notes',
  'solution',
  'test plan',
  'testing',
  'tests',
]);
const CONTAINER_CANONICAL_SECTION_NAMES = new Set<WhyCanonicalSectionName>([
  'summary',
  'description',
]);
const RATIONALE_CONTEXT_SECTION_NAMES = new Set<WhyCanonicalSectionName>([
  'why',
  'reason',
  'because',
  'motivation',
  'context',
  'problem',
  'rationale',
]);
const PLACEHOLDER_LINE_RE =
  /^(?:n\/a|na|none|no response|not applicable|todo|tbd|please describe\b.*|please explain\b.*|describe the\b.*|add context\b.*|enter details\b.*|_+|-+|\.+)$/i;
const SENTENCE_BOUNDARY_RE = /[.!?]["'”’)]*\s+(?=[A-Z0-9`"'([{])/g;
const COMMON_SENTENCE_ABBREVIATION_RE =
  /^(?:e\.g\.|i\.e\.|etc\.|vs\.|dr\.|mr\.|mrs\.|ms\.|prof\.|inc\.|no\.|approx\.)$/;
const TECHNICAL_IDENTIFIER_END_RE =
  /\b(?:v?\d+(?:\.\d+)+|[\w$]+(?:\.[\w$]+)+)$/;
const QUALIFICATION_CONTINUATION_RE =
  /^(?:although|but|except|however|instead|only|unless|whereas|which|while)\b/i;
const RATIONALE_CONTEXT_RE =
  /\b(?:why|because|so that|in order to|reason|rationale|motivation|to avoid|to prevent|context|problem)\b|,\s*so\b/i;

export type ExtractedSections = {
  /** Extracted text snippets from target sections. */
  sections: ExtractedSection[];
  /** Whether any target section was found. */
  hasTargetSection: boolean;
};

export type ExtractedSection = {
  /** Canonical section name used for trust scoring. */
  name: WhyCanonicalSectionName;
  /** Extracted text from the target section. */
  text: string;
  /** Markdown shape that produced this evidence. */
  source: 'heading' | 'label-block' | 'inline-label';
};

/**
 * Normalize a PR body before extracting rationale candidates.
 * @param body Raw pull request description.
 * @returns Body with comments, media, and template-only markup removed.
 */
export function normalizeWhyBody(body: string): string {
  return body
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/<summary\b[^>]*>([\s\S]*?)<\/summary>/gim, '$1:\n')
    .replace(/<\/?(?:details|summary)\b[^>]*>/gim, '\n')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '\n')
    .replace(/\[!\[[^\]]*]\([^)]*\)]\([^)]*\)/g, '\n')
    .replace(/^\s*[-*]\s+\[[ xX]]\s+.*$/gm, '\n')
    .replace(/^\s*<img\b[^>]*>\s*$/gim, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeHeadingName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/[:：].*$/, '')
    .replace(/\p{P}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function canonicalTargetSectionName(
  value: string,
): WhyCanonicalSectionName | undefined {
  return WHY_SECTION_ALIASES.get(normalizeHeadingName(value));
}

function isTemplateFieldLabel(line: string): boolean {
  if (!TEMPLATE_LABEL_RE.test(line)) return false;
  return TEMPLATE_FIELD_LABELS.has(normalizeHeadingName(line));
}

function isTargetLabelBlock(line: string): boolean {
  const labelMatch = line.match(TARGET_SECTION_LABEL_ONLY_RE);
  return !isUndefined(
    canonicalTargetSectionName(labelMatch?.groups?.name ?? ''),
  );
}

function isInlineTargetLabel(line: string): boolean {
  const match = line.match(TARGET_INLINE_LABEL_RE);
  return !isUndefined(canonicalTargetSectionName(match?.groups?.name ?? ''));
}

function extractInlineTargetLabel(line: string): ExtractedSection | undefined {
  const match = line.match(TARGET_INLINE_LABEL_RE);
  const name = canonicalTargetSectionName(match?.groups?.name ?? '');
  const text = (match?.groups?.text ?? '').trim();
  if (!name || !hasUsableCandidateText(text)) return undefined;
  return { name, text, source: 'inline-label' };
}

function extractInlineTargetLabels(body: string): ExtractedSection[] {
  const sections: ExtractedSection[] = [];
  const lines = body.split('\n');
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    const section = extractInlineTargetLabel(line);
    if (!section) continue;

    const textLines = [section.text];
    if (RATIONALE_CONTEXT_SECTION_NAMES.has(section.name)) {
      for (
        let contentIndex = lineIndex + 1;
        contentIndex < lines.length;
        contentIndex += 1
      ) {
        const contentLine = lines[contentIndex] ?? '';
        if (!contentLine.trim()) break;
        if (
          /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(contentLine) ||
          /^\s*\|.*\|\s*$/.test(contentLine)
        ) {
          textLines.push(contentLine);
          lineIndex = contentIndex;
          continue;
        }
        break;
      }
    }
    sections.push({ ...section, text: textLines.join('\n') });
  }
  return sections;
}

function extractTargetLabelBlocks(body: string): ExtractedSection[] {
  const lines = body.split('\n');
  const sections: ExtractedSection[] = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    const labelMatch = line.match(TARGET_SECTION_LABEL_ONLY_RE);
    const name = canonicalTargetSectionName(labelMatch?.groups?.name ?? '');
    if (!name) continue;

    const textLines: string[] = [];
    for (
      let contentIndex = lineIndex + 1;
      contentIndex < lines.length;
      contentIndex += 1
    ) {
      const contentLine = lines[contentIndex] ?? '';
      if (/^\s*#{1,6}\s+/.test(contentLine)) break;
      if (TARGET_SECTION_LABEL_ONLY_RE.test(contentLine)) break;
      if (isTemplateFieldLabel(contentLine)) break;
      if (isInlineTargetLabel(contentLine)) break;
      textLines.push(contentLine);
    }

    const text = textLines.join('\n').trim();
    if (hasUsableCandidateText(text)) {
      sections.push({ name, text, source: 'label-block' });
    }
  }

  return sections;
}

/**
 * Extract rationale-bearing headings and label blocks from a normalized body.
 * @param body Normalized pull request description.
 * @returns Extracted candidate sections and whether a target field existed.
 */
export function extractWhyTargetSections(body: string): ExtractedSections {
  const headingMatches = Array.from(
    body.matchAll(/^(?<marker>#{1,6})\s+(?<title>.+?)\s*#*\s*$/gm),
  );
  const sections: ExtractedSection[] = [];
  let hasTargetSection = false;
  for (const [matchIndex, match] of headingMatches.entries()) {
    const rawTitle = match.groups?.title ?? '';
    const name = canonicalTargetSectionName(rawTitle);
    if (!name) continue;

    hasTargetSection = true;
    const startIndex = (match.index ?? 0) + match[0].length;
    const endIndex = isUndefined(headingMatches[matchIndex + 1]?.index)
      ? body.length
      : headingMatches[matchIndex + 1].index;
    const text = body.slice(startIndex, endIndex).trim();
    if (!text) continue;

    const nestedLabelSections = extractTargetLabelBlocks(text).filter(
      (section) => hasUsableCandidateText(section.text),
    );
    const nestedInlineSections = extractInlineTargetLabels(text);
    if (
      (nestedLabelSections.length > 0 || nestedInlineSections.length > 0) &&
      CONTAINER_CANONICAL_SECTION_NAMES.has(name)
    ) {
      sections.push(...nestedLabelSections, ...nestedInlineSections);
      continue;
    }

    sections.push(
      { name, text, source: 'heading' },
      ...nestedLabelSections,
      ...nestedInlineSections,
    );
  }

  if (sections.length > 0) return { sections, hasTargetSection: true };

  hasTargetSection =
    hasTargetSection ||
    body
      .split('\n')
      .some((line) => isTargetLabelBlock(line) || isInlineTargetLabel(line));
  sections.push(...extractTargetLabelBlocks(body));
  // WHY: Container fields such as Summary: can contain a later inline Why
  // label; scan the complete body so container prose cannot hide it.
  sections.push(...extractInlineTargetLabels(body));
  return {
    sections,
    hasTargetSection: hasTargetSection || sections.length > 0,
  };
}

function cleanCandidateLine(line: string): string {
  return line
    .replace(/^\s*>\s?/, '')
    .replace(/^[-*]\s+/, '')
    .replace(/^\[[ xX]]\s+/, '')
    .trim();
}

/**
 * Split long paragraphs only at sentence boundaries to keep complete evidence under the candidate limit.
 * @param line Candidate paragraph after Markdown cleanup.
 * @returns Complete sentence snippets; unsplittable long sentences stay intact for the caller to reject.
 */
function splitLongCandidateLine(line: string): string[] {
  if (line.length <= MAX_WHY_CANDIDATE_LINE_LENGTH) return [line];
  if (!hasSafeInlineMarkdown(line)) return [];

  const sentences: string[] = [];
  let sentenceStart = 0;
  for (const match of line.matchAll(SENTENCE_BOUNDARY_RE)) {
    const matchStart = match.index ?? 0;
    const punctuationEndOffset = match[0].search(/\s/);
    if (punctuationEndOffset < 0) continue;
    const punctuationEnd = matchStart + punctuationEndOffset;
    const beforeBoundary = line.slice(sentenceStart, punctuationEnd).trim();
    const afterBoundary = line.slice(matchStart + match[0].length).trimStart();
    if (
      !beforeBoundary ||
      !afterBoundary ||
      isConservativeNonBoundary(beforeBoundary, afterBoundary)
    ) {
      continue;
    }

    // Both halves must remain complete Markdown. This rejects punctuation inside
    // code spans, link labels/destinations, and emphasis that crosses the split.
    const candidate = line.slice(sentenceStart, punctuationEnd).trim();
    if (!hasSafeInlineMarkdown(candidate)) continue;
    sentences.push(candidate);
    sentenceStart = matchStart + match[0].length;
  }

  const finalSentence = line.slice(sentenceStart).trim();
  if (!finalSentence || !hasSafeInlineMarkdown(finalSentence)) return [];
  sentences.push(finalSentence);
  if (
    sentences.some(
      (sentence) => sentence.length > MAX_WHY_CANDIDATE_LINE_LENGTH,
    )
  ) {
    return [];
  }
  return sentences;
}

function isConservativeNonBoundary(before: string, after: string): boolean {
  const finalToken = before.match(/(?:[\p{L}]+\.){1,4}$/u)?.[0]?.toLowerCase();
  if (finalToken && COMMON_SENTENCE_ABBREVIATION_RE.test(finalToken)) {
    return true;
  }
  if (/\b(?:[A-Z]\.){1,3}$/.test(before)) return true;
  if (TECHNICAL_IDENTIFIER_END_RE.test(before)) {
    return true;
  }
  // Keep a qualification with the sentence it qualifies rather than presenting
  // it as independent evidence after splitting.
  return QUALIFICATION_CONTINUATION_RE.test(after);
}

function isPlaceholderLine(line: string): boolean {
  const normalizedLine = line
    .replace(/^[_*~]+|[_*~]+$/g, '')
    .replace(/[.!?。！？]+$/g, '')
    .trim();
  return PLACEHOLDER_LINE_RE.test(normalizedLine);
}

function hasUsableCandidateText(text: string): boolean {
  for (const rawLine of text.split('\n')) {
    const line = cleanCandidateLine(rawLine);
    if (!line) continue;
    if (/^https?:\/\//i.test(line) || isPlaceholderLine(line)) continue;
    if (
      line.replace(/\s+/g, ' ').trim().length >= MIN_WHY_CANDIDATE_LINE_LENGTH
    )
      return true;
  }
  return false;
}

export function boundSnippets(
  snippets: string[],
  maxCharsPerPr: number,
): string[] {
  const bounded: string[] = [];
  let usedChars = 0;
  for (const snippet of snippets) {
    const availableChars = maxCharsPerPr - usedChars;
    if (availableChars <= 0) break;
    // WHY: A prefix can reverse or omit the qualification of a rationale.
    if (snippet.length > availableChars) break;
    bounded.push(snippet);
    usedChars += snippet.length + 1;
  }
  return bounded;
}

/**
 * Convert extracted rationale material into bounded provider snippets.
 * @param sections Extracted target sections.
 * @param body Normalized pull request body used as an optional fallback.
 * @param maxCharsPerPr Maximum combined snippet length.
 * @param allowBodyFallback Whether the full body may supply candidates.
 * @returns Cleaned, bounded candidate lines.
 */
export function buildWhyCandidateSnippets(
  sections: ExtractedSection[],
  body: string,
  maxCharsPerPr: number,
  allowBodyFallback: boolean,
): string[] {
  const sources =
    sections.length > 0
      ? sections.map((section) => ({
          text: section.text,
          stopAtTemplateLabel: true,
          sectionName: section.name,
        }))
      : allowBodyFallback
        ? [{ text: body, stopAtTemplateLabel: false, sectionName: undefined }]
        : [];
  const snippets: string[] = [];

  for (const source of sources) {
    const cleanedLines: string[] = [];
    let evidenceContext: string | undefined;
    let suppressUnintroducedStructuredRows = false;
    for (const rawLine of source.text.split('\n')) {
      const line = cleanCandidateLine(rawLine);
      if (!line) {
        if (
          evidenceContext === undefined &&
          source.sectionName !== undefined &&
          RATIONALE_CONTEXT_SECTION_NAMES.has(source.sectionName) &&
          cleanedLines.length > 0
        ) {
          suppressUnintroducedStructuredRows = true;
        }
        evidenceContext = undefined;
        continue;
      }
      if (isTemplateFieldLabel(line)) {
        if (source.stopAtTemplateLabel) break;
        continue;
      }
      if (/^https?:\/\//i.test(line) || isPlaceholderLine(line)) continue;
      const isStructuredRow =
        /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(rawLine) ||
        /^\s*\|.*\|\s*$/.test(rawLine);
      if (isStructuredRow && suppressUnintroducedStructuredRows) continue;
      if (isStructuredRow && evidenceContext) {
        const contextualCandidate = `${evidenceContext} ${line}`;
        // WHY: Measurement and other structured rows often explain a nearby
        // problem statement. Keep that relationship only when the complete
        // source wording fits the existing candidate budget and Markdown stays balanced.
        if (
          contextualCandidate.length <= MAX_WHY_CANDIDATE_LINE_LENGTH &&
          hasSafeInlineMarkdown(contextualCandidate)
        ) {
          cleanedLines.push(contextualCandidate);
        }
        continue;
      }
      if (!isStructuredRow) suppressUnintroducedStructuredRows = false;
      cleanedLines.push(line);
      // WHY: Inline-label parsing can leave the label's closing emphasis at
      // the start of its extracted text. Drop that unmatched delimiter before
      // joining adjacent evidence so candidates remain valid Markdown.
      const contextLine = line.replace(/^(?:\*\*|__)\s+/, '');
      evidenceContext =
        !isStructuredRow &&
        contextLine.endsWith(':') &&
        (RATIONALE_CONTEXT_RE.test(contextLine) ||
          (source.sectionName !== undefined &&
            RATIONALE_CONTEXT_SECTION_NAMES.has(source.sectionName)))
          ? contextLine
          : undefined;
    }
    for (const line of cleanedLines) {
      for (const sentence of splitLongCandidateLine(line)) {
        // WHY: Long evidence is kept verbatim apart from edge whitespace; internal
        // spacing can be meaningful inside Markdown code spans and link syntax.
        const compactLine =
          line.length > MAX_WHY_CANDIDATE_LINE_LENGTH
            ? sentence.trim()
            : sentence.replace(/\s+/g, ' ').trim();
        if (compactLine.length < MIN_WHY_CANDIDATE_LINE_LENGTH) continue;
        // WHY: Never present a clipped line as complete evidence.
        if (compactLine.length > MAX_WHY_CANDIDATE_LINE_LENGTH) continue;
        if (!hasSafeInlineMarkdown(compactLine)) continue;
        snippets.push(compactLine);
        if (snippets.join('\n').length >= maxCharsPerPr) {
          return boundSnippets(snippets, maxCharsPerPr);
        }
      }
    }
  }

  return boundSnippets(snippets, maxCharsPerPr);
}
