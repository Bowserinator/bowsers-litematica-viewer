import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ToastMessage } from '../../common/types';
import { IconChevronDown, IconChevronUp, IconClose, IconWarning } from './CarbonIcons';

/* -------------------------------------------------------------------------- */
/* Reusable Modal (Escape closes, accessible dialog, square flat styling)     */
/* -------------------------------------------------------------------------- */

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  widthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  widthClass = 'w-[min(780px,92vw)]',
  children,
  footer,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${widthClass} max-h-[86vh] flex flex-col border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] outline-none`}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-toolbar)] px-4 py-2.5 shrink-0">
          <h2 id={titleId} className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <IconClose size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-toolbar)] px-4 py-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Custom Square Dropdown (replaces native <select>, supports dropUp & keys)  */
/* -------------------------------------------------------------------------- */

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  dropUp?: boolean;
  className?: string;
}

export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  dropUp = false,
  className = 'min-w-[140px]',
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(Math.max(0, options.findIndex((o) => o.value === value)));
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const picked = options[activeIndex];
      if (picked) onChange(picked.value);
      setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        onClick={() => {
          setActiveIndex(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen((o) => !o);
        }}
        onKeyDown={handleKeyDown}
        className="w-full flex items-center justify-between gap-2 border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
      >
        <span className="truncate">{selectedOption?.label}</span>
        {dropUp ? <IconChevronUp size={12} /> : <IconChevronDown size={12} />}
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className={`absolute left-0 right-0 z-50 border border-[var(--border-strong)] bg-[var(--bg-surface)] max-h-56 overflow-auto ${
            dropUp ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 text-xs block whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : isActive
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Square Segmented Toggle Button Group                                       */
/* -------------------------------------------------------------------------- */

interface ToggleGroupOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  title?: string;
}

interface ToggleGroupProps<T extends string> {
  value: T;
  options: Array<ToggleGroupOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  compact?: boolean;
}

export function ToggleGroup<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  compact = false,
}: ToggleGroupProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex border border-[var(--border-strong)] bg-[var(--bg-input)]"
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title ?? opt.label}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer ${
              compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
            } ${idx > 0 ? 'border-l border-[var(--border-subtle)]' : ''} ${
              active
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {opt.icon}
            {opt.label && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Flat Square Toggle Switch                                                  */
/* -------------------------------------------------------------------------- */

interface FlatSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  id?: string;
}

export const FlatSwitch: React.FC<FlatSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  id,
}) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-10 items-center border transition-colors cursor-pointer shrink-0 ${
      checked
        ? 'border-[var(--accent)] bg-[var(--accent)]'
        : 'border-[var(--border-strong)] bg-[var(--bg-input)]'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transition-transform ${
        checked
          ? 'translate-x-[21px] bg-[var(--accent-fg)]'
          : 'translate-x-[2px] bg-[var(--text-secondary)]'
      }`}
    />
  </button>
);

/* -------------------------------------------------------------------------- */
/* Top Toast Notifications (3s default, high-contrast Light/Dark colors)      */
/* -------------------------------------------------------------------------- */

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-11 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 w-[min(560px,92vw)] pointer-events-none"
    >
      {toasts.map((t) => {
        const bgVar =
          t.type === 'error'
            ? 'var(--toast-error-bg)'
            : t.type === 'success'
              ? 'var(--toast-success-bg)'
              : t.type === 'warning'
                ? 'var(--toast-warn-bg)'
                : 'var(--toast-info-bg)';
        const fgVar =
          t.type === 'error'
            ? 'var(--toast-error-fg)'
            : t.type === 'success'
              ? 'var(--toast-success-fg)'
              : t.type === 'warning'
                ? 'var(--toast-warn-fg)'
                : 'var(--toast-info-fg)';

        return (
          <div
            key={t.id}
            role="status"
            style={{ backgroundColor: bgVar, color: fgVar }}
            className="pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs font-medium shadow-md"
          >
            <div className="flex items-center gap-2 min-w-0">
              {t.type === 'error' || t.type === 'warning' ? (
                <span className="shrink-0">
                  <IconWarning size={15} />
                </span>
              ) : null}
              <span className="select-text min-w-0 leading-snug [overflow-wrap:anywhere]">
                {t.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-0.5 opacity-85 hover:opacity-100 cursor-pointer shrink-0"
              style={{ color: fgVar }}
            >
              <IconClose size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Square Color Picker (saturation/value plane, hue slider, hex input)        */
/* -------------------------------------------------------------------------- */

type Hsv = { h: number; s: number; v: number };

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function hexToHsv(hex: string): Hsv {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(5))}${toHex(f(3))}${toHex(f(1))}`;
}

function useDragOnElement(onPoint: (fx: number, fy: number) => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = ref.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const apply = (ev: { clientX: number; clientY: number }) => {
      const rect = el.getBoundingClientRect();
      onPoint(
        clamp01((ev.clientX - rect.left) / rect.width),
        clamp01((ev.clientY - rect.top) / rect.height),
      );
    };
    apply(e);
    const move = (ev: PointerEvent) => apply(ev);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return { ref, handlePointerDown };
}

const PICKER_WIDTH = 208;
const PICKER_MARGIN = 8;

/** Visible region of an element after clipping by all of its scrollable ancestors and the viewport. */
function getVisibleClipRect(el: HTMLElement): DOMRect {
  let left = 0;
  let top = 0;
  let right = window.innerWidth;
  let bottom = window.innerHeight;
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if (/(auto|scroll|hidden|clip)/.test(`${overflowX} ${overflowY}`)) {
      const r = node.getBoundingClientRect();
      left = Math.max(left, r.left);
      top = Math.max(top, r.top);
      right = Math.min(right, r.right);
      bottom = Math.min(bottom, r.bottom);
    }
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel: string;
  id?: string;
  selected?: boolean;
  align?: 'left' | 'right';
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  value,
  onChange,
  ariaLabel,
  id,
  selected = false,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [popupPos, setPopupPos] = useState({ left: 0, top: 0, visible: false });
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [hexText, setHexText] = useState(value);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hsvToHex(hsv).toLowerCase() !== value.toLowerCase()) {
      setHsv(hexToHsv(value));
    }
    setHexText(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the popup attached to the swatch while ancestors scroll or the window resizes
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = rootRef.current;
      if (!anchor) return;
      const a = anchor.getBoundingClientRect();
      const pw = popupRef.current?.offsetWidth ?? PICKER_WIDTH;
      const ph = popupRef.current?.offsetHeight ?? 220;

      const rawLeft = align === 'left' ? a.left : a.right - pw;
      const left = Math.max(
        PICKER_MARGIN,
        Math.min(rawLeft, window.innerWidth - pw - PICKER_MARGIN),
      );
      const roomBelow = window.innerHeight - a.bottom - PICKER_MARGIN;
      const roomAbove = a.top - PICKER_MARGIN;
      const rawTop = roomBelow >= ph || roomBelow >= roomAbove ? a.bottom + 4 : a.top - ph - 4;
      const top = Math.max(
        PICKER_MARGIN,
        Math.min(rawTop, window.innerHeight - ph - PICKER_MARGIN),
      );

      const clip = getVisibleClipRect(anchor);
      const visible =
        a.right > clip.left && a.left < clip.right && a.bottom > clip.top && a.top < clip.bottom;

      setPopupPos((prev) =>
        prev.left === left && prev.top === top && prev.visible === visible
          ? prev
          : { left, top, visible },
      );
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, align]);

  const commit = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    setHexText(hex);
    onChange(hex);
  };

  const plane = useDragOnElement((fx, fy) => commit({ ...hsv, s: fx, v: 1 - fy }));
  const hueBar = useDragOnElement((fx) => commit({ ...hsv, h: fx * 360 }));

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ backgroundColor: value }}
        className={`block h-6 w-10 border-2 cursor-pointer ${
          selected ? 'border-[var(--accent)]' : 'border-[var(--border-strong)]'
        }`}
      />

      {open &&
        createPortal(
          <div
            ref={popupRef}
            role="dialog"
            aria-label={ariaLabel}
            style={{
              left: popupPos.left,
              top: popupPos.top,
              width: PICKER_WIDTH,
              visibility: popupPos.visible ? 'visible' : 'hidden',
            }}
            className="fixed z-[70] space-y-2 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 shadow-lg"
          >
            <div
              ref={plane.ref}
              onPointerDown={plane.handlePointerDown}
              className="relative h-[130px] w-full touch-none cursor-crosshair"
              style={{
                backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
                backgroundImage:
                  'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
              }}
            >
              <span
                className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border border-white outline outline-1 outline-black"
                style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
              />
            </div>

            <div
              ref={hueBar.ref}
              onPointerDown={hueBar.handlePointerDown}
              className="relative h-3.5 w-full touch-none cursor-pointer"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
              }}
            >
              <span
                className="pointer-events-none absolute top-0 h-full w-1.5 -translate-x-1/2 border border-white outline outline-1 outline-black"
                style={{ left: `${(hsv.h / 360) * 100}%` }}
              />
            </div>

            <div className="flex items-center gap-2">
              <span
                className="h-6 w-6 shrink-0 border border-[var(--border-strong)]"
                style={{ backgroundColor: hsvToHex(hsv) }}
              />
              <input
                type="text"
                aria-label={`${ariaLabel} hex value`}
                value={hexText}
                spellCheck={false}
                onChange={(e) => {
                  const text = e.target.value;
                  setHexText(text);
                  if (/^#?[0-9a-f]{6}$/i.test(text.trim())) {
                    commit(hexToHsv(text));
                  }
                }}
                className="min-w-0 flex-1 border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]"
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
