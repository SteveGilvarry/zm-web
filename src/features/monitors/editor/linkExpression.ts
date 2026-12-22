/**
 * Legacy's Linked Monitors builder (`js/MonitorLinkExpression.js`), minus
 * the DOM: a `LinkedMonitors` expression as the row of selects it is drawn
 * as, and back. `&`, `|` and `,` (the same as `|`) join links; a link is a
 * monitor id, or `monitor:zone`.
 */

export interface LinkPart {
  /**
   * `open` and `close` are the bracket slots at either end or already in the
   * expression; `bracket` is an empty slot beside a link that can take either.
   */
  kind: 'link' | 'op' | 'open' | 'close' | 'bracket';
  value: string;
}

/** Links, operators and runs of one bracket, in order. */
export function tokenizeLinks(expr: string): LinkPart[] {
  return (expr.match(/[&|,]|\(+|\)+|[^&|,()]+/g) ?? []).map((value) => ({
    kind: /^[&|,]$/.test(value) ? 'op' : value[0] === '(' ? 'open' : value[0] === ')' ? 'close' : 'link',
    value,
  }));
}

const isBracket = (p: LinkPart | undefined) => p != null && p.kind !== 'link' && p.kind !== 'op';

/** The selects to draw. An expression of more than three parts gets a bracket slot on both sides of every link. */
export function linkParts(expr: string): LinkPart[] {
  const tokens = tokenizeLinks(expr);
  if (tokens.length <= 3) return tokens;
  if (tokens[0].kind !== 'open') tokens.unshift({ kind: 'open', value: '' });
  if (tokens[tokens.length - 1].kind !== 'close') tokens.push({ kind: 'close', value: '' });
  return tokens.flatMap((token, i) => {
    if (token.kind !== 'link') return [token];
    const slot: LinkPart = { kind: 'bracket', value: '' };
    return [...(isBracket(tokens[i - 1]) ? [] : [slot]), token, ...(isBracket(tokens[i + 1]) ? [] : [slot])];
  });
}

/** The values a bracket slot offers, blank first: up to one fewer than the links, or as many as are already in a row. */
export function bracketOptions(part: LinkPart, parts: LinkPart[]): string[] {
  const links = parts.filter((p) => p.kind === 'link').length;
  const depth = Math.max(links - 1, ...parts.filter(isBracket).map((p) => p.value.length));
  const runs = (c: string) => Array.from({ length: depth }, (_, i) => c.repeat(i + 1));
  if (part.kind === 'open') return ['', ...runs('(')];
  if (part.kind === 'close') return ['', ...runs(')')];
  return ['', ...runs('('), ...runs(')')];
}

/** The expression with one select changed. */
export function setLinkPart(parts: LinkPart[], index: number, value: string): string {
  return parts.map((p, i) => (i === index ? value : p.kind === 'op' && p.value === ',' ? '|' : p.value)).join('');
}

/** "Add MonitorLink": another link, joined with "or". */
export const addLink = (expr: string, link: string): string => (expr === '' ? link : `${expr}|${link}`);
