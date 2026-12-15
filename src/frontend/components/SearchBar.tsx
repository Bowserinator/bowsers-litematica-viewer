/** Search bar supporting block/layer boolean queries, unknown-token suggestions, and block tag autocomplete. */

import React, { useEffect, useMemo, useState } from 'react';
import { normalizeBlockId } from '../../common/minecraftData';
import {
  findActiveTagToken,
  formatTagQueryName,
  replaceTokenInQuery,
  type BlockTagRegistry,
  type ParsedSearchQuery,
  type UnknownBlockDiagnostic,
} from '../../common/searchDsl';
import { IconClose, IconSearch } from './CarbonIcons';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  parsed: ParsedSearchQuery;
  blockTags: BlockTagRegistry;
  schematicBlockIds: string[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  matchCount?: number;
}

interface TagSuggestion {
  tagId: string;
  queryLabel: string;
  inSchematicCount: number;
  totalCount: number;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  parsed,
  blockTags,
  schematicBlockIds,
  inputRef,
  disabled = false,
  matchCount,
}) => {
  const [focused, setFocused] = useState(false);
  const [cursorPos, setCursorPos] = useState(0);
  const [hoveredDiagIdx, setHoveredDiagIdx] = useState<number | null>(null);
  const [tagMenuIdx, setTagMenuIdx] = useState(0);
  const [tagMenuDismissed, setTagMenuDismissed] = useState(false);

  const schematicBlockSet = useMemo(
    () => new Set(schematicBlockIds.map((id) => normalizeBlockId(id))),
    [schematicBlockIds],
  );

  const activeTagToken = useMemo(
    () => (focused && !disabled ? findActiveTagToken(value, cursorPos) : null),
    [focused, disabled, value, cursorPos],
  );

  const tagSuggestions = useMemo<TagSuggestion[]>(() => {
    if (!activeTagToken || blockTags.size === 0) return [];
    const prefix = activeTagToken.prefix.trim().toLowerCase().replace(/^#/, '');
    const normalizedPrefix = prefix.replace(/:/g, '/');

    const matches: TagSuggestion[] = [];
    for (const [tagId, members] of blockTags.entries()) {
      const queryLabel = formatTagQueryName(tagId);
      const colonLower = tagId.toLowerCase();
      if (
        normalizedPrefix &&
        !queryLabel.includes(normalizedPrefix) &&
        !colonLower.includes(prefix)
      ) {
        continue;
      }
      let inSchematicCount = 0;
      for (const b of members) {
        if (schematicBlockSet.has(b)) inSchematicCount++;
      }
      matches.push({
        tagId,
        queryLabel,
        inSchematicCount,
        totalCount: members.size,
      });
    }

    matches.sort((a, b) => {
      const aStarts = normalizedPrefix
        ? a.queryLabel.startsWith(normalizedPrefix) || a.tagId.endsWith(`:${normalizedPrefix}`)
        : false;
      const bStarts = normalizedPrefix
        ? b.queryLabel.startsWith(normalizedPrefix) || b.tagId.endsWith(`:${normalizedPrefix}`)
        : false;
      if (aStarts !== bStarts) return aStarts ? -1 : 1;
      if ((a.inSchematicCount > 0) !== (b.inSchematicCount > 0)) {
        return a.inSchematicCount > 0 ? -1 : 1;
      }
      return b.inSchematicCount - a.inSchematicCount || a.queryLabel.localeCompare(b.queryLabel);
    });

    return matches.slice(0, 12);
  }, [activeTagToken, blockTags, schematicBlockSet]);

  useEffect(() => {
    setTagMenuIdx(0);
    setTagMenuDismissed(false);
  }, [activeTagToken?.prefix, activeTagToken?.start]);

  const showTagDropdown = Boolean(
    activeTagToken && tagSuggestions.length > 0 && !tagMenuDismissed && !parsed.error,
  );

  const applyTagSuggestion = (sug: TagSuggestion) => {
    if (!activeTagToken) return;
    const inserted = `tag:${sug.queryLabel}`;
    const next = `${value.slice(0, activeTagToken.start)}${inserted}${value.slice(activeTagToken.end)}`;
    const nextCursor = activeTagToken.start + inserted.length;
    onChange(next);
    setTagMenuDismissed(true);
    setCursorPos(nextCursor);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const activeDiag: UnknownBlockDiagnostic | null = useMemo(() => {
    if (showTagDropdown || parsed.unknownBlocks.length === 0) return null;
    if (hoveredDiagIdx !== null && parsed.unknownBlocks[hoveredDiagIdx]) {
      return parsed.unknownBlocks[hoveredDiagIdx];
    }
    if (focused) return parsed.unknownBlocks[0];
    return null;
  }, [showTagDropdown, parsed.unknownBlocks, hoveredDiagIdx, focused]);

  const highlightedSegments = useMemo(() => {
    if (!value || parsed.unknownBlocks.length === 0) return null;
    const parts: Array<{ text: string; diagIndex: number | null }> = [];
    let cursor = 0;
    parsed.unknownBlocks.forEach((d, idx) => {
      if (d.start > cursor) {
        parts.push({ text: value.slice(cursor, d.start), diagIndex: null });
      }
      parts.push({ text: value.slice(d.start, d.end), diagIndex: idx });
      cursor = d.end;
    });
    if (cursor < value.length) {
      parts.push({ text: value.slice(cursor), diagIndex: null });
    }
    return parts;
  }, [value, parsed.unknownBlocks]);

  const syncCursor = (el: HTMLInputElement) => {
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showTagDropdown) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setTagMenuIdx((i) => (i + 1) % tagSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setTagMenuIdx((i) => (i - 1 + tagSuggestions.length) % tagSuggestions.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      const chosen = tagSuggestions[tagMenuIdx];
      if (chosen) {
        e.preventDefault();
        applyTagSuggestion(chosen);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setTagMenuDismissed(true);
    }
  };

  return (
    <div
      className="relative h-full flex-1 min-w-0 max-w-[540px]"
      onMouseLeave={() => setHoveredDiagIdx(null)}
    >
      <div
        className={`relative flex h-full items-center border-x bg-[var(--bg-input)] ${
          parsed.error
            ? 'border-[#d13438]'
            : focused
              ? 'border-[var(--accent)]'
              : 'border-[var(--border-strong)]'
        }`}
      >
        <span className="flex h-full items-center pl-2.5 text-[var(--text-muted)] pointer-events-none">
          <IconSearch size={14} />
        </span>

        <div className="relative flex h-full flex-1 min-w-0 items-center">
          {highlightedSegments && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2 text-xs leading-[31px] font-mono text-transparent"
            >
              <div className="whitespace-pre">
                {highlightedSegments.map((seg, i) =>
                  seg.diagIndex !== null ? (
                    <span
                      key={i}
                      className="border-b-2 border-[var(--warn-underline)]"
                    >
                      {seg.text}
                    </span>
                  ) : (
                    <span key={i}>{seg.text}</span>
                  ),
                )}
              </div>
            </div>
          )}

          <input
            ref={inputRef}
            type="text"
            value={value}
            disabled={disabled}
            onFocus={(e) => {
              setFocused(true);
              syncCursor(e.currentTarget);
            }}
            onBlur={() => {
              window.setTimeout(() => setFocused(false), 160);
            }}
            onChange={(e) => {
              onChange(e.target.value);
              syncCursor(e.currentTarget);
            }}
            onClick={(e) => syncCursor(e.currentTarget)}
            onKeyUp={(e) => syncCursor(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onMouseEnter={() => {
              if (parsed.unknownBlocks.length > 0) setHoveredDiagIdx(0);
            }}
            placeholder={
              disabled
                ? 'Open a schematic to search blocks (Ctrl+K, /)'
                : 'Search blocks, tags, or layers — e.g. tag:c/metal_blocks && layery:0-3'
            }
            aria-label="Search blocks and layers"
            aria-autocomplete={showTagDropdown ? 'list' : undefined}
            className="h-full w-full bg-transparent px-2 py-0 text-xs leading-[31px] font-mono text-[var(--text-primary)] placeholder:font-sans placeholder:leading-[31px] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        {value && parsed.hasBlockFilter && !parsed.error && matchCount !== undefined && (
          <span className="px-2 text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
            {matchCount.toLocaleString()}
          </span>
        )}

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            title="Clear search (restores previous layer selection)"
            className="flex h-full items-center px-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <IconClose size={13} />
          </button>
        )}
      </div>

      {showTagDropdown && (
        <ul
          role="listbox"
          aria-label="Block tag suggestions"
          data-testid="search-tag-autocomplete"
          className="absolute left-0 right-0 top-full z-50 max-h-56 overflow-y-auto border border-t-0 border-[var(--border-strong)] bg-[var(--bg-surface)] py-0.5 text-xs shadow-md"
        >
          {tagSuggestions.map((sug, idx) => {
            const active = idx === tagMenuIdx;
            return (
              <li
                key={sug.tagId}
                role="option"
                aria-selected={active}
                onMouseEnter={() => setTagMenuIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyTagSuggestion(sug);
                }}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="font-mono truncate">tag:{sug.queryLabel}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums shrink-0 ${
                    active ? 'opacity-85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {sug.inSchematicCount > 0
                    ? `${sug.inSchematicCount} in build`
                    : `${sug.totalCount} blocks`}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {activeDiag && !parsed.error && (
        <div className="absolute left-3 top-full pt-2 z-50 max-w-full">
          <div
            role="tooltip"
            data-testid="search-unknown-tooltip"
            className="relative border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)] px-3 py-2 text-xs shadow-md"
          >
            <span
              aria-hidden="true"
              className="absolute -top-[6px] left-5 h-2.5 w-2.5 rotate-45 border-l border-t border-[var(--warn-border)] bg-[var(--warn-bg)]"
            />
            <div>
              <code className="font-mono font-medium">{activeDiag.normalizedId}</code>{' '}
              {activeDiag.kind === 'tag'
                ? "doesn't exist in loaded block tags."
                : "doesn't exist in this schematic."}
            </div>
            {activeDiag.suggestions.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="italic">Did you mean</span>
                {activeDiag.suggestions.map((sug, idx) => (
                  <button
                    key={sug}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange(replaceTokenInQuery(value, activeDiag, sug));
                    }}
                    className="font-mono italic underline decoration-[var(--warn-border)] hover:bg-[var(--bg-hover)] px-1 py-0.5 cursor-pointer"
                  >
                    {sug}
                    {idx < activeDiag.suggestions.length - 1 ? ',' : '?'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {parsed.error && (
        <div
          role="alert"
          className="absolute left-0 right-0 top-full mt-1.5 z-50 border border-[#d13438] bg-[var(--bg-surface)] text-[#d13438] dark:text-[#ff8a8c] px-3 py-1.5 text-xs shadow-md"
        >
          {parsed.error}
        </div>
      )}
    </div>
  );
};
