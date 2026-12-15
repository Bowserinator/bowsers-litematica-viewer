/** Search query parser, evaluator, and block/tag suggestion helpers. */

import type { SliceAxis } from './types';
import { formatBlockName, normalizeBlockId, stripNamespace } from './minecraftData';

export type BlockTagRegistry = ReadonlyMap<string, ReadonlySet<string>>;

export interface LayerOverride {
  axis: SliceAxis;
  min: number;
  max: number;
}

export interface UnknownBlockDiagnostic {
  rawToken: string;
  normalizedId: string;
  start: number;
  end: number;
  suggestions: string[];
  kind?: 'block' | 'tag';
}

export type QueryNode =
  | { kind: 'and'; left: QueryNode; right: QueryNode }
  | { kind: 'or'; left: QueryNode; right: QueryNode }
  | { kind: 'not'; child: QueryNode }
  | { kind: 'block'; raw: string; normalizedId: string; start: number; end: number }
  | { kind: 'tag'; raw: string; tagId: string | null; start: number; end: number }
  | { kind: 'layer'; axis: SliceAxis | 'current'; min: number; max: number; start: number; end: number };

export interface ParsedSearchQuery {
  raw: string;
  ast: QueryNode | null;
  error: string | null;
  hasBlockFilter: boolean;
  hasLayerFilter: boolean;
  layerOverrides: Partial<Record<SliceAxis, { min: number; max: number }>>;
  unknownBlocks: UnknownBlockDiagnostic[];
}

export interface ActiveTagToken {
  start: number;
  end: number;
  prefix: string;
}

interface Token {
  type: 'and' | 'or' | 'not' | 'lparen' | 'rparen' | 'term';
  value: string;
  start: number;
  end: number;
}

const LAYER_REGEX = /^layer([xyz])?:(-?\d+)(?:-(-?\d+))?$/i;
const TAG_PREFIX = /^tag:(.*)$/i;

export function formatTagQueryName(canonicalTagId: string): string {
  const idx = canonicalTagId.indexOf(':');
  if (idx < 0) return canonicalTagId;
  const ns = canonicalTagId.slice(0, idx);
  const path = canonicalTagId.slice(idx + 1);
  return `${ns}/${path}`;
}

/** Resolves a user tag expression such as "c/metal_blocks" or "planks" to a loaded tag ID. */
export function resolveBlockTagId(
  rawValue: string,
  tags?: BlockTagRegistry,
): string | null {
  if (!tags || tags.size === 0) return null;
  const cleaned = rawValue.trim().toLowerCase().replace(/^#/, '');
  if (!cleaned) return null;
  if (tags.has(cleaned)) return cleaned;
  if (!cleaned.includes(':')) {
    const slashIdx = cleaned.indexOf('/');
    if (slashIdx > 0) {
      const asNamespaced = `${cleaned.slice(0, slashIdx)}:${cleaned.slice(slashIdx + 1)}`;
      if (tags.has(asNamespaced)) return asNamespaced;
    }
    const asMinecraft = `minecraft:${cleaned}`;
    if (tags.has(asMinecraft)) return asMinecraft;
  }
  return null;
}

export function findActiveTagToken(query: string, cursorPos: number): ActiveTagToken | null {
  const pos = Math.max(0, Math.min(cursorPos, query.length));
  const isDelim = (ch: string) =>
    /\s/.test(ch) || ch === '(' || ch === ')' || ch === '!' || ch === '&' || ch === '|';
  let start = pos;
  while (start > 0 && !isDelim(query[start - 1])) start--;
  let end = pos;
  while (end < query.length && !isDelim(query[end])) end++;
  const token = query.slice(start, end);
  const match = TAG_PREFIX.exec(token);
  if (!match) return null;
  return { start, end, prefix: match[1] };
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Int32Array(n + 1);
  const curr = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev.set(curr);
  }
  return prev[n];
}

export function findSimilarBlockIds(
  queryId: string,
  schematicBlockIds: string[],
  limit = 3,
): string[] {
  const targetShort = stripNamespace(normalizeBlockId(queryId));
  if (!targetShort || schematicBlockIds.length === 0) return [];

  const scored = schematicBlockIds
    .map((candidate) => {
      const candShort = stripNamespace(candidate);
      let score = levenshtein(targetShort, candShort);
      if (candShort.includes(targetShort) || targetShort.includes(candShort)) {
        score = Math.min(score, 1.5);
      }
      const qWords = targetShort.split('_');
      const cWords = candShort.split('_');
      if (qWords.some((w) => w.length >= 3 && cWords.includes(w))) {
        score -= 1.25;
      }
      return { candidate, score };
    })
    .filter((entry) => entry.score <= Math.max(4, Math.floor(targetShort.length * 0.65)))
    .sort((a, b) => a.score - b.score || a.candidate.localeCompare(b.candidate));

  return scored.slice(0, limit).map((s) => s.candidate);
}

function findSimilarTagIds(rawTag: string, tags: BlockTagRegistry, limit = 3): string[] {
  const target = rawTag.trim().toLowerCase().replace(/^#/, '').replace(/:/g, '/');
  if (!target || tags.size === 0) return [];
  const scored: Array<{ label: string; score: number }> = [];
  for (const tagId of tags.keys()) {
    const label = formatTagQueryName(tagId);
    const short = stripNamespace(tagId);
    let score = Math.min(levenshtein(target, label), levenshtein(target, short));
    if (label.includes(target) || short.includes(target)) {
      score = Math.min(score, 1.2);
    }
    if (score <= Math.max(4, Math.floor(target.length * 0.65))) {
      scored.push({ label: `tag:${label}`, score });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.label.localeCompare(b.label));
  return scored.slice(0, limit).map((s) => s.label);
}

function tokenize(input: string): { tokens: Token[]; error: string | null } {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'not', value: '!', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '&' && input[i + 1] === '&') {
      tokens.push({ type: 'and', value: '&&', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '|' && input[i + 1] === '|') {
      tokens.push({ type: 'or', value: '||', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '&' || ch === '|') {
      return {
        tokens: [],
        error: `Unexpected '${ch}' at position ${i + 1}. Use '${ch}${ch}' for boolean logic.`,
      };
    }

    const start = i;
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < len && input[i] !== quote) i++;
      if (i >= len) {
        return { tokens: [], error: `Unterminated string starting at position ${start + 1}.` };
      }
      const val = input.slice(start + 1, i);
      i++;
      tokens.push({ type: 'term', value: val, start, end: i });
      continue;
    }

    while (
      i < len &&
      !/\s/.test(input[i]) &&
      input[i] !== '(' &&
      input[i] !== ')' &&
      input[i] !== '!' &&
      input[i] !== '&' &&
      input[i] !== '|'
    ) {
      i++;
    }
    const raw = input.slice(start, i);
    tokens.push({ type: 'term', value: raw, start, end: i });
  }

  return { tokens, error: null };
}

export function parseSearchQuery(
  raw: string,
  schematicBlockIds: string[],
  currentAxis: SliceAxis,
  blockTags?: BlockTagRegistry,
): ParsedSearchQuery {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      raw,
      ast: null,
      error: null,
      hasBlockFilter: false,
      hasLayerFilter: false,
      layerOverrides: {},
      unknownBlocks: [],
    };
  }

  const { tokens, error: tokErr } = tokenize(raw);
  if (tokErr) {
    return {
      raw,
      ast: null,
      error: tokErr,
      hasBlockFilter: false,
      hasLayerFilter: false,
      layerOverrides: {},
      unknownBlocks: [],
    };
  }
  if (tokens.length === 0) {
    return {
      raw,
      ast: null,
      error: null,
      hasBlockFilter: false,
      hasLayerFilter: false,
      layerOverrides: {},
      unknownBlocks: [],
    };
  }

  let pos = 0;
  let hasBlockFilter = false;
  let hasLayerFilter = false;
  const layerOverrides: Partial<Record<SliceAxis, { min: number; max: number }>> = {};
  const unknownBlocks: UnknownBlockDiagnostic[] = [];
  const blockSet = new Set(schematicBlockIds.map((id) => normalizeBlockId(id)));

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr(): QueryNode {
    let left = parseAnd();
    while (peek()?.type === 'or') {
      consume();
      const right = parseAnd();
      left = { kind: 'or', left, right };
    }
    return left;
  }

  function parseAnd(): QueryNode {
    let left = parseUnary();
    while (
      peek() &&
      (peek().type === 'and' ||
        peek().type === 'term' ||
        peek().type === 'not' ||
        peek().type === 'lparen')
    ) {
      if (peek().type === 'and') consume();
      const right = parseUnary();
      left = { kind: 'and', left, right };
    }
    return left;
  }

  function parseUnary(): QueryNode {
    if (peek()?.type === 'not') {
      consume();
      const child = parseUnary();
      return { kind: 'not', child };
    }
    return parsePrimary();
  }

  function parsePrimary(): QueryNode {
    const tok = peek();
    if (!tok) {
      throw new Error('Unexpected end of search query.');
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseOr();
      if (peek()?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis ")".');
      }
      consume();
      return inner;
    }
    if (tok.type === 'term') {
      consume();
      const layerMatch = LAYER_REGEX.exec(tok.value);
      if (layerMatch) {
        hasLayerFilter = true;
        const axisRaw = layerMatch[1]?.toLowerCase() as SliceAxis | undefined;
        const n1 = parseInt(layerMatch[2], 10);
        const n2 = layerMatch[3] !== undefined ? parseInt(layerMatch[3], 10) : n1;
        const min = Math.min(n1, n2);
        const max = Math.max(n1, n2);
        const resolvedAxis: SliceAxis = axisRaw ?? currentAxis;
        layerOverrides[resolvedAxis] = { min, max };
        return {
          kind: 'layer',
          axis: axisRaw ?? 'current',
          min,
          max,
          start: tok.start,
          end: tok.end,
        };
      }

      const tagMatch = TAG_PREFIX.exec(tok.value);
      if (tagMatch) {
        hasBlockFilter = true;
        const tagExpr = tagMatch[1];
        const resolvedTagId = resolveBlockTagId(tagExpr, blockTags);
        if (tagExpr.trim().length > 0 && !resolvedTagId && blockTags && blockTags.size > 0) {
          unknownBlocks.push({
            rawToken: tok.value,
            normalizedId: tok.value.toLowerCase(),
            start: tok.start,
            end: tok.end,
            suggestions: findSimilarTagIds(tagExpr, blockTags),
            kind: 'tag',
          });
        }
        return {
          kind: 'tag',
          raw: tok.value,
          tagId: resolvedTagId,
          start: tok.start,
          end: tok.end,
        };
      }

      hasBlockFilter = true;
      const normalizedId = normalizeBlockId(tok.value);
      const matchesAny = schematicBlockIds.some((id) => matchesBlockTerm(id, tok.value, normalizedId));
      if (!matchesAny && schematicBlockIds.length > 0 && !blockSet.has(normalizedId)) {
        unknownBlocks.push({
          rawToken: tok.value,
          normalizedId,
          start: tok.start,
          end: tok.end,
          suggestions: findSimilarBlockIds(normalizedId, schematicBlockIds),
          kind: 'block',
        });
      }
      return {
        kind: 'block',
        raw: tok.value,
        normalizedId,
        start: tok.start,
        end: tok.end,
      };
    }

    throw new Error(`Unexpected token "${tok.value}" at position ${tok.start + 1}.`);
  }

  try {
    const ast = parseOr();
    if (pos < tokens.length) {
      throw new Error(`Unexpected token "${tokens[pos].value}" at position ${tokens[pos].start + 1}.`);
    }
    return {
      raw,
      ast,
      error: null,
      hasBlockFilter,
      hasLayerFilter,
      layerOverrides,
      unknownBlocks,
    };
  } catch (err) {
    return {
      raw,
      ast: null,
      error: err instanceof Error ? err.message : 'Invalid search expression.',
      hasBlockFilter: false,
      hasLayerFilter: false,
      layerOverrides: {},
      unknownBlocks: [],
    };
  }
}

function matchesBlockTerm(blockId: string, rawTerm: string, normalizedTerm: string): boolean {
  const normBlock = normalizeBlockId(blockId);
  if (normBlock === normalizedTerm) return true;
  const termLower = rawTerm.toLowerCase();
  if (termLower.includes(':')) {
    return normBlock === termLower;
  }
  const shortBlock = stripNamespace(normBlock);
  if (shortBlock === termLower) return true;
  const displayLower = formatBlockName(normBlock).toLowerCase();
  if (displayLower === termLower) return true;
  return false;
}

function matchesTagNode(blockId: string, tagId: string | null, blockTags?: BlockTagRegistry): boolean {
  if (!tagId || !blockTags) return false;
  const members = blockTags.get(tagId);
  if (!members) return false;
  return members.has(normalizeBlockId(blockId));
}

export function evaluateSearchQuery(
  ast: QueryNode | null,
  blockId: string,
  x: number,
  y: number,
  z: number,
  currentAxis: SliceAxis,
  blockTags?: BlockTagRegistry,
): boolean {
  if (!ast) return true;
  switch (ast.kind) {
    case 'and':
      return (
        evaluateSearchQuery(ast.left, blockId, x, y, z, currentAxis, blockTags) &&
        evaluateSearchQuery(ast.right, blockId, x, y, z, currentAxis, blockTags)
      );
    case 'or':
      return (
        evaluateSearchQuery(ast.left, blockId, x, y, z, currentAxis, blockTags) ||
        evaluateSearchQuery(ast.right, blockId, x, y, z, currentAxis, blockTags)
      );
    case 'not':
      return !evaluateSearchQuery(ast.child, blockId, x, y, z, currentAxis, blockTags);
    case 'block':
      return matchesBlockTerm(blockId, ast.raw, ast.normalizedId);
    case 'tag':
      return matchesTagNode(blockId, ast.tagId, blockTags);
    case 'layer': {
      const axis = ast.axis === 'current' ? currentAxis : ast.axis;
      const coord = axis === 'x' ? x : axis === 'y' ? y : z;
      return coord >= ast.min && coord <= ast.max;
    }
  }
}

export function evaluateBlockOnlyPredicate(
  ast: QueryNode | null,
  blockId: string,
  blockTags?: BlockTagRegistry,
): boolean {
  if (!ast) return true;
  switch (ast.kind) {
    case 'and':
      return (
        evaluateBlockOnlyPredicate(ast.left, blockId, blockTags) &&
        evaluateBlockOnlyPredicate(ast.right, blockId, blockTags)
      );
    case 'or':
      return (
        evaluateBlockOnlyPredicate(ast.left, blockId, blockTags) ||
        evaluateBlockOnlyPredicate(ast.right, blockId, blockTags)
      );
    case 'not':
      if (ast.child.kind === 'layer') return true;
      return !evaluateBlockOnlyPredicate(ast.child, blockId, blockTags);
    case 'block':
      return matchesBlockTerm(blockId, ast.raw, ast.normalizedId);
    case 'tag':
      return matchesTagNode(blockId, ast.tagId, blockTags);
    case 'layer':
      return true;
  }
}

export function replaceTokenInQuery(
  query: string,
  diag: UnknownBlockDiagnostic,
  replacementId: string,
): string {
  if (diag.kind === 'tag') {
    return `${query.slice(0, diag.start)}${replacementId}${query.slice(diag.end)}`;
  }
  const shortReplacement = diag.rawToken.includes(':')
    ? replacementId
    : stripNamespace(replacementId);
  return `${query.slice(0, diag.start)}${shortReplacement}${query.slice(diag.end)}`;
}
