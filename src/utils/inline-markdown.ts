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

/**
 * Check that inline code, links, and emphasis delimiters are balanced.
 * @param text Markdown text to inspect.
 * @returns Whether the text has safe, balanced inline Markdown constructs.
 */
export function hasSafeInlineMarkdown(text: string): boolean {
  let index = 0;
  let labelDepth = 0;
  let destinationDepth = 0;
  const delimiters: string[] = [];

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

    // A shared run can close nested spans in either order. Match individual
    // markers, but decide whether they can open or close at the run boundaries.
    const canOpen = canFlankEmphasis(next, previous);
    const canClose = canFlankEmphasis(previous, next);
    const width = index - start;
    let remaining = width;
    while (canClose && remaining > 0 && delimiters.at(-1) === char) {
      delimiters.pop();
      remaining--;
    }
    if (remaining === 0) continue;
    if (!canOpen) {
      // Keep literal single markers such as the multiplication sign in a * b.
      if (width > 1) return false;
      continue;
    }
    for (let count = 0; count < remaining; count++) delimiters.push(char);
  }

  return !delimiters.length && labelDepth === 0 && destinationDepth === 0;
}
