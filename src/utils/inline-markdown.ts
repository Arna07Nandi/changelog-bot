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

    const pair = text.slice(index, index + 2);
    if (pair === '**' || pair === '__') {
      if (delimiters.at(-1) === pair) delimiters.pop();
      else delimiters.push(pair);
      index += pair.length;
      continue;
    }

    if (char === '*' || char === '_') {
      const previous = text[index - 1] ?? ' ';
      const next = text[index + 1] ?? ' ';
      const canOpen = !/\s/.test(next);
      const canClose = !/\s/.test(previous);

      if (
        char === '_' &&
        /[\p{L}\p{N}]/u.test(previous) &&
        /[\p{L}\p{N}]/u.test(next)
      ) {
        index++;
        continue;
      }

      if (canClose && delimiters.at(-1) === char) delimiters.pop();
      else if (canOpen) delimiters.push(char);
      index++;
      continue;
    }

    index++;
  }

  return !delimiters.length && labelDepth === 0 && destinationDepth === 0;
}
