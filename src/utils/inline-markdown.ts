// Only an equally long backtick run closes a Markdown code span.
function findCodeSpanEnd(text: string, start: number): number {
  let index = start;
  while (text[index] === '`') index++;
  const width = index - start;

  while (index < text.length) {
    if (text[index] !== '`') {
      index++;
      continue;
    }
    const runStart = index;
    while (text[index] === '`') index++;
    if (index - runStart === width) return index;
  }
  return -1;
}

// In "(*word*)", punctuation outside the span must not make the first
// marker close an enclosing span. Apply the same test in reverse for closers.
function canFlankEmphasis(inside: string, outside: string): boolean {
  return (
    !/\s/.test(inside) &&
    (!/[\p{P}\p{S}]/u.test(inside) || /[\s\p{P}\p{S}]/u.test(outside))
  );
}

type EmphasisRun = {
  marker: string;
  width: number;
  remaining: number;
  canClose: boolean;
};

// Markdown's rule of three keeps the first inner * in **pre*mid*post**
// from closing the outer **. It uses the original widths even after a
// shared run has been partially consumed.
function canPairRuns(
  opener: EmphasisRun,
  width: number,
  canOpen: boolean,
): boolean {
  if (!opener.canClose && !canOpen) return true;
  return (
    (opener.width + width) % 3 !== 0 ||
    (opener.width % 3 === 0 && width % 3 === 0)
  );
}

/**
 * Check that inline code, links, and emphasis delimiters are balanced.
 * @param text Markdown text to inspect.
 * @returns Whether the text has safe, balanced inline Markdown constructs.
 */
export function hasSafeInlineMarkdown(text: string): boolean {
  let index = 0;
  let labelDepth = 0;
  let destinationDepth = 0;
  const delimiters: EmphasisRun[] = [];

  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2;
      continue;
    }

    if (text[index] === '`') {
      index = findCodeSpanEnd(text, index);
      if (index < 0) return false;
      continue;
    }

    const char = text[index];
    if (destinationDepth > 0) {
      if (char === '(') destinationDepth++;
      if (char === ')') destinationDepth--;
      index++;
      continue;
    }
    if (char === '[') labelDepth++;
    if (char === ']' && labelDepth > 0) {
      labelDepth--;
      if (text[index + 1] === '(') {
        destinationDepth = 1;
        index += 2;
        continue;
      }
    }

    if (char !== '*' && char !== '_') {
      index++;
      continue;
    }

    const start = index;
    while (text[index] === char) index++;
    const previous = text[start - 1] ?? ' ';
    const next = text[index] ?? ' ';
    if (
      char === '_' &&
      /[\p{L}\p{N}]/u.test(previous) &&
      /[\p{L}\p{N}]/u.test(next)
    ) {
      continue;
    }

    // A shared run can close multiple spans and leave markers for a new one.
    const canOpen = canFlankEmphasis(next, previous);
    const canClose = canFlankEmphasis(previous, next);
    const width = index - start;
    let remaining = width;
    while (canClose && remaining > 0) {
      const opener = delimiters.at(-1);
      if (
        !opener ||
        opener.marker !== char ||
        !canPairRuns(opener, width, canOpen)
      ) {
        break;
      }
      const matched = Math.min(opener.remaining, remaining);
      opener.remaining -= matched;
      remaining -= matched;
      if (!opener.remaining) delimiters.pop();
    }
    if (remaining === 0) continue;
    if (!canOpen) {
      // Keep literal single markers such as the multiplication sign in a * b.
      if (width === 1) continue;
      // In path__prefix__, the first __ is literal inside the identifier.
      // Treat its matching suffix as literal only if it closed no emphasis.
      if (char === '_' && remaining === width) {
        const internal = /[\p{L}\p{N}](_+)[\p{L}\p{N}]+$/u.exec(
          text.slice(0, start),
        );
        if (internal?.[1].length === width) continue;
      }
      return false;
    }
    delimiters.push({ marker: char, width, remaining, canClose });
  }

  return !delimiters.length && labelDepth === 0 && destinationDepth === 0;
}
