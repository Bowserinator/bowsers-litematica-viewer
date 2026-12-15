/** Sortable schematic material list modal with Deepslate item icons and text/CSV/JSON export. */

import React, { useEffect, useMemo, useState } from 'react';
import { buildMaterialList, formatMaterialsExport } from '../../common/minecraftData';
import type { BiomeDefinition, SchematicData, ToastType } from '../../common/types';
import {
  copyTextToClipboard,
  saveTextFileWithPicker,
  triggerFileDownload,
} from '../../backend/api';
import type { ResourcePackManager } from '../viewer/resourcePack';
import {
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconExport,
} from './CarbonIcons';
import { CustomSelect, Modal } from './CommonUI';
import { ItemModelIcon } from './ItemModelIcon';

interface MaterialListModalProps {
  open: boolean;
  onClose: () => void;
  schematic: SchematicData;
  biome: BiomeDefinition;
  resourcePack: ResourcePackManager;
  packVersion: number;
  onNotify: (type: ToastType, message: string) => void;
}

type SortField = 'name' | 'count';
type SortDir = 'asc' | 'desc';
type ExportFmt = 'text' | 'csv' | 'json';

const FORMAT_OPTIONS: Array<{ value: ExportFmt; label: string }> = [
  { value: 'text', label: 'Text (.txt)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'json', label: 'JSON (.json)' },
];

function getFormatMeta(fmt: ExportFmt): { ext: string; mime: string; filterName: string } {
  if (fmt === 'json') return { ext: 'json', mime: 'application/json', filterName: 'JSON file' };
  if (fmt === 'csv') return { ext: 'csv', mime: 'text/csv', filterName: 'CSV file' };
  return { ext: 'txt', mime: 'text/plain', filterName: 'Text file' };
}

export const MaterialListModal: React.FC<MaterialListModalProps> = ({
  open,
  onClose,
  schematic,
  biome,
  resourcePack,
  packVersion,
  onNotify,
}) => {
  const [sortField, setSortField] = useState<SortField>('count');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [exportFormat, setExportFormat] = useState<ExportFmt>('text');
  const [copyFormat, setCopyFormat] = useState<ExportFmt>('text');
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveFileName, setSaveFileName] = useState('');

  const rows = useMemo(() => {
    const base = buildMaterialList(schematic.blockCounts);
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      if (sortField === 'name') {
        return mult * a.displayName.localeCompare(b.displayName);
      }
      return mult * (a.count - b.count) || a.displayName.localeCompare(b.displayName);
    });
  }, [schematic.blockCounts, sortField, sortDir]);

  useEffect(() => {
    if (!open || rows.length === 0) return;
    void resourcePack.ensureItemsLoaded(rows.map((r) => r.blockId));
  }, [open, rows, resourcePack, packVersion]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'count' ? 'desc' : 'asc');
    }
  };

  const handleCopy = async () => {
    try {
      const content = formatMaterialsExport(rows, copyFormat, schematic.metadata.name);
      await copyTextToClipboard(content);
      onNotify('success', `Copied material list as ${copyFormat.toUpperCase()}.`);
    } catch {
      onNotify('error', 'Failed to copy material list to clipboard.');
    }
  };

  const defaultExportFilename = (fmt: ExportFmt) => {
    const safeName = schematic.metadata.name.replace(/[^a-z0-9_-]+/gi, '_');
    const { ext } = getFormatMeta(fmt);
    return `${safeName}_materials.${ext}`;
  };

  const handleExport = async () => {
    const { ext, mime, filterName } = getFormatMeta(exportFormat);
    const defaultName = defaultExportFilename(exportFormat);
    const content = formatMaterialsExport(rows, exportFormat, schematic.metadata.name);
    try {
      const outcome = await saveTextFileWithPicker({
        title: 'Save Material List',
        defaultName,
        filterName,
        extension: ext,
        mimeType: mime,
        content,
      });
      if (outcome.status === 'saved') {
        onNotify('success', `Exported ${outcome.target}.`);
      } else if (outcome.status === 'unsupported') {
        setSaveFileName(defaultName);
        setSaveDialogOpen(true);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to export material list.');
    }
  };

  const handleConfirmFallbackSave = (e: React.FormEvent) => {
    e.preventDefault();
    const { ext, mime } = getFormatMeta(exportFormat);
    const trimmed = saveFileName.trim() || defaultExportFilename(exportFormat);
    const finalName = trimmed.toLowerCase().endsWith(`.${ext}`) ? trimmed : `${trimmed}.${ext}`;
    const content = formatMaterialsExport(rows, exportFormat, schematic.metadata.name);
    triggerFileDownload(finalName, content, mime);
    setSaveDialogOpen(false);
    onNotify('success', `Exported ${finalName}.`);
  };

  const footer = (
    <div className="w-full flex flex-col gap-2 text-xs">
      <div className="text-[var(--text-secondary)] tabular-nums">
        {rows.length} unique block types · {schematic.totalBlocks.toLocaleString()} total blocks
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center">
          <CustomSelect<ExportFmt>
            ariaLabel="Copy format"
            value={copyFormat}
            onChange={setCopyFormat}
            options={FORMAT_OPTIONS}
            dropUp
            className="w-[112px]"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 border border-l-0 border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconCopy size={13} />
            Copy
          </button>
        </div>

        <div className="flex items-center">
          <CustomSelect<ExportFmt>
            ariaLabel="Export format"
            value={exportFormat}
            onChange={setExportFormat}
            options={FORMAT_OPTIONS}
            dropUp
            className="w-[112px]"
          />
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 border border-l-0 border-[var(--accent)] bg-[var(--accent)] px-2.5 py-1.5 font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <IconExport size={13} />
            Export
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Material List"
        widthClass="w-[min(420px,94vw)]"
        footer={footer}
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-[var(--bg-toolbar)] border-b border-[var(--border-strong)]">
            <tr>
              <th className="text-left font-semibold px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleSort('name')}
                  className="inline-flex items-center gap-1 text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                >
                  Item
                  {sortField === 'name' &&
                    (sortDir === 'asc' ? <IconChevronUp size={12} /> : <IconChevronDown size={12} />)}
                </button>
              </th>
              <th className="text-right font-semibold px-3 py-2 w-[116px]">
                <button
                  type="button"
                  onClick={() => toggleSort('count')}
                  className="inline-flex items-center justify-end gap-1 text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer ml-auto"
                >
                  Count
                  {sortField === 'count' &&
                    (sortDir === 'asc' ? <IconChevronUp size={12} /> : <IconChevronDown size={12} />)}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.map((row) => (
              <tr key={row.blockId} className="hover:bg-[var(--bg-hover)]/60">
                <td className="px-3 py-2 min-w-0 max-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ItemModelIcon
                      itemId={row.blockId}
                      alt={row.displayName}
                      biome={biome}
                      resourcePack={resourcePack}
                      packVersion={packVersion}
                      size={28}
                      className="shrink-0 bg-[var(--bg-toolbar)] border border-[var(--border-subtle)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {row.displayName}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                        {row.blockId}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-primary)] align-middle whitespace-nowrap">
                  {row.stackFormatted}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Modal>

      <Modal
        open={saveDialogOpen}
        onClose={() => setSaveDialogOpen(false)}
        title="Save Material List"
        widthClass="w-[min(380px,92vw)]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSaveDialogOpen(false)}
              className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="material-save-form"
              className="border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Save
            </button>
          </>
        }
      >
        <form id="material-save-form" onSubmit={handleConfirmFallbackSave} className="p-4 space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="material-save-name" className="block font-medium text-[var(--text-primary)]">
              File name
            </label>
            <input
              id="material-save-name"
              type="text"
              value={saveFileName}
              onChange={(e) => setSaveFileName(e.target.value)}
              autoFocus
              className="w-full border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
            />
          </div>
          <div className="space-y-1">
            <span className="block font-medium text-[var(--text-primary)]">Format</span>
            <CustomSelect<ExportFmt>
              ariaLabel="Save file format"
              value={exportFormat}
              onChange={(fmt) => {
                setExportFormat(fmt);
                const { ext } = getFormatMeta(fmt);
                setSaveFileName((prev) =>
                  prev ? prev.replace(/\.(txt|csv|json)$/i, `.${ext}`) : defaultExportFilename(fmt),
                );
              }}
              options={FORMAT_OPTIONS}
              className="w-full"
            />
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-snug">
            Native folder selection is unavailable in this browser context; saving downloads the file to your browser downloads folder.
          </p>
        </form>
      </Modal>
    </>
  );
};
