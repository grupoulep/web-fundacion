import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  Link2,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PazYSalvoRecord } from '../security/firestoreTramites';
import { sanitizeExternalUrl } from '../security/security';
import { EXCEL_FILE_ACCEPT } from '../utils/spreadsheetParser';

export type PazSubTab = 'certificados' | 'registrar' | 'carga-masiva';
type PazFilterKey = 'todos' | 'con-cedula' | 'sin-cedula';
type PazSortKey = 'recientes' | 'cedula-asc' | 'registro-asc' | 'nombre-asc';

export interface SavePazYSalvoInput {
  cedula: string;
  registrationNumber: string;
  name: string;
  description: string;
  downloadUrl: string;
}

interface AdminPazYSalvoSectionProps {
  items: PazYSalvoRecord[];
  loading: boolean;
  isFirebaseAdmin: boolean;
  importing: boolean;
  notice: { type: 'ok' | 'err'; text: string } | null;
  onClearNotice: () => void;
  onSavePaz: (
    input: SavePazYSalvoInput,
    editingTarget?: PazYSalvoRecord | null
  ) => Promise<{ ok: boolean; message: string }>;
  onUploadBulkFile: (file: File) => Promise<void>;
  onImportDriveUrl?: (url: string) => Promise<boolean>;
  onDownloadTemplate: () => void;
  onExportCsv: (rows: PazYSalvoRecord[], label?: string) => void;
  onDeletePaz: (item: PazYSalvoRecord) => Promise<void>;
  onDeletePazBulk?: (
    items: PazYSalvoRecord[]
  ) => Promise<{ ok: boolean; deletedCount: number }>;
  formatDateTime: (isoStr: string) => string;
  topBanner?: React.ReactNode;
}

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const HTTPS_URL_REGEX = /^https:\/\/.+/;

function getShortUrlDisplay(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    const combined = `${host}${path}`;
    return combined.length > 36 ? `${combined.slice(0, 36)}…` : combined;
  } catch {
    return rawUrl.length > 36 ? `${rawUrl.slice(0, 36)}…` : rawUrl;
  }
}

export default function AdminPazYSalvoSection({
  items,
  loading,
  isFirebaseAdmin,
  importing,
  notice,
  onClearNotice,
  onSavePaz,
  onUploadBulkFile,
  onImportDriveUrl,
  onDownloadTemplate,
  onExportCsv,
  onDeletePaz,
  onDeletePazBulk,
  formatDateTime,
  topBanner,
}: AdminPazYSalvoSectionProps) {
  const [subTab, setSubTab] = useState<PazSubTab>('certificados');

  // Table search, filter & sort
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKey, setFilterKey] = useState<PazFilterKey>('todos');
  const [sortBy, setSortBy] = useState<PazSortKey>('recientes');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  // Multi-select & bulk deletion state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Create form state ("Registrar certificado")
  const [psCedula, setPsCedula] = useState('');
  const [psRegNumber, setPsRegNumber] = useState('');
  const [psName, setPsName] = useState('');
  const [psDownloadUrl, setPsDownloadUrl] = useState('');
  const [psDescription, setPsDescription] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const [formLocalError, setFormLocalError] = useState('');

  // Edit modal state
  const [editingItem, setEditingItem] = useState<PazYSalvoRecord | null>(null);
  const [editCedula, setEditCedula] = useState('');
  const [editRegNumber, setEditRegNumber] = useState('');
  const [editName, setEditName] = useState('');
  const [editDownloadUrl, setEditDownloadUrl] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  // Bulk Excel/CSV & External Google Drive state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveUrlError, setDriveUrlError] = useState('');

  useEffect(() => {
    const validIds = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  const summaryStats = useMemo(() => {
    const uniqueCedulas = new Set<string>();
    let withoutCedula = 0;
    for (const item of items) {
      if (item.cedula && CEDULA_REGEX.test(item.cedula)) {
        uniqueCedulas.add(item.cedula);
      } else {
        withoutCedula += 1;
      }
    }
    return {
      total: items.length,
      uniqueCedulas: uniqueCedulas.size,
      withCedula: items.length - withoutCedula,
      withoutCedula,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (filterKey === 'con-cedula' && !item.cedula) return false;
      if (filterKey === 'sin-cedula' && Boolean(item.cedula)) return false;

      if (!q) return true;
      return (
        item.cedula.toLowerCase().includes(q) ||
        item.registrationNumber.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.downloadUrl.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'cedula-asc') {
        return (a.cedula || 'zzzz').localeCompare(b.cedula || 'zzzz', 'es', { numeric: true });
      }
      if (sortBy === 'registro-asc') {
        return a.registrationNumber.localeCompare(b.registrationNumber, 'es', { numeric: true });
      }
      if (sortBy === 'nombre-asc') {
        return a.name.localeCompare(b.name, 'es');
      }
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return tb - ta;
    });
    return sorted;
  }, [items, searchQuery, filterKey, sortBy]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || filterKey !== 'todos' || sortBy !== 'recientes';

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds]
  );

  const selectedUniqueCedulasCount = useMemo(
    () => new Set(selectedItems.map((item) => item.cedula).filter((c) => Boolean(c))).size,
    [selectedItems]
  );

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIds.has(item.id));
  const someFilteredSelected =
    !allFilteredSelected && filteredItems.some((item) => selectedIds.has(item.id));

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const item of filteredItems) {
          next.delete(item.id);
        }
      } else {
        for (const item of filteredItems) {
          next.add(item.id);
        }
      }
      return next;
    });
  };

  const selectEveryItem = () => {
    setSelectedIds(new Set(items.map((item) => item.id)));
  };

  const handleConfirmBulkDelete = async () => {
    if (!onDeletePazBulk || selectedItems.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const result = await onDeletePazBulk(selectedItems);
      if (result.ok) {
        setSelectedIds(new Set());
        setBulkDeleteConfirmOpen(false);
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleCopyDownloadUrl = async (item: PazYSalvoRecord) => {
    const safeUrl = sanitizeExternalUrl(item.downloadUrl);
    if (safeUrl === '#') return;
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopiedLinkId(item.id);
      window.setTimeout(() => {
        setCopiedLinkId((current) => (current === item.id ? null : current));
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleSuggestRegistrationNumber = () => {
    const now = new Date();
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rand = String(Math.floor(1000 + Math.random() * 9000));
    setPsRegNumber(`PS-${ym}-${rand}`);
  };

  const resetCreateForm = () => {
    setPsCedula('');
    setPsRegNumber('');
    setPsName('');
    setPsDownloadUrl('');
    setPsDescription('');
    setFormLocalError('');
  };

  const handleCreateSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormLocalError('');
    onClearNotice();

    const cleanCedula = psCedula.replace(/\D/g, '');
    const cleanReg = psRegNumber.trim().slice(0, 60);
    const cleanName = psName.trim().slice(0, 140);
    const cleanUrl = psDownloadUrl.trim().slice(0, 500);
    const cleanDesc = psDescription.trim().slice(0, 500);

    if (!CEDULA_REGEX.test(cleanCedula)) {
      setFormLocalError('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
      return;
    }
    if (!cleanReg) {
      setFormLocalError('Ingresa el número de registro del Paz y Salvo.');
      return;
    }
    if (!cleanName) {
      setFormLocalError('Ingresa el nombre del Paz y Salvo.');
      return;
    }
    if (!HTTPS_URL_REGEX.test(cleanUrl) || sanitizeExternalUrl(cleanUrl) === '#') {
      setFormLocalError('Ingresa un link de descarga válido que inicie con https://');
      return;
    }

    setSavingNew(true);
    try {
      const result = await onSavePaz(
        {
          cedula: cleanCedula,
          registrationNumber: cleanReg,
          name: cleanName,
          description: cleanDesc,
          downloadUrl: cleanUrl,
        },
        null
      );
      if (result.ok) {
        resetCreateForm();
      } else {
        setFormLocalError(result.message);
      }
    } finally {
      setSavingNew(false);
    }
  };

  const openEditModal = (item: PazYSalvoRecord) => {
    setEditingItem(item);
    setEditCedula(item.cedula);
    setEditRegNumber(item.registrationNumber);
    setEditName(item.name);
    setEditDownloadUrl(item.downloadUrl);
    setEditDescription(item.description);
    setEditError('');
  };

  const handleEditSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingItem) return;
    setEditError('');

    const cleanCedula = editCedula.replace(/\D/g, '');
    const cleanReg = editRegNumber.trim().slice(0, 60);
    const cleanName = editName.trim().slice(0, 140);
    const cleanUrl = editDownloadUrl.trim().slice(0, 500);
    const cleanDesc = editDescription.trim().slice(0, 500);

    if (!CEDULA_REGEX.test(cleanCedula)) {
      setEditError('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
      return;
    }
    if (!cleanReg) {
      setEditError('Ingresa el número de registro del Paz y Salvo.');
      return;
    }
    if (!cleanName) {
      setEditError('Ingresa el nombre del Paz y Salvo.');
      return;
    }
    if (!HTTPS_URL_REGEX.test(cleanUrl) || sanitizeExternalUrl(cleanUrl) === '#') {
      setEditError('Ingresa un link de descarga válido que inicie con https://');
      return;
    }

    setEditSaving(true);
    try {
      const result = await onSavePaz(
        {
          cedula: cleanCedula,
          registrationNumber: cleanReg,
          name: cleanName,
          description: cleanDesc,
          downloadUrl: cleanUrl,
        },
        editingItem
      );
      if (result.ok) {
        setEditingItem(null);
      } else {
        setEditError(result.message);
      }
    } finally {
      setEditSaving(false);
    }
  };

  const handleConfirmDelete = async (item: PazYSalvoRecord) => {
    setDeletingId(item.id);
    try {
      await onDeletePaz(item);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void onUploadBulkFile(file);
    }
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (importing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void onUploadBulkFile(file);
    }
  };

  const handleDriveUrlSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!onImportDriveUrl || importing) return;
    const cleaned = driveUrlInput.trim();
    if (!cleaned) {
      setDriveUrlError('Pega primero el enlace compartido de Google Drive o Google Sheets.');
      return;
    }
    setDriveUrlError('');
    const ok = await onImportDriveUrl(cleaned);
    if (ok) {
      setDriveUrlInput('');
    }
  };

  return (
    <div>
      {/* Sticky Full-Width Panel Header with Task-Separation Tabs */}
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-xs border-b border-border-subtle">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3 flex items-center justify-center overflow-x-auto">
          <div
            role="tablist"
            aria-label="Subsecciones de Paz y Salvo"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-secondary/80 border border-border-subtle"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'certificados'}
              onClick={() => {
                setSubTab('certificados');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'certificados'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <FileCheck2 className="w-4 h-4 shrink-0" />
              <span>Certificados</span>
              <span
                className={`text-[11px] tabular-nums font-bold px-1.5 py-0.5 rounded ${
                  subTab === 'certificados'
                    ? 'bg-on-brand/20 text-on-brand'
                    : 'bg-surface text-ink-muted'
                }`}
              >
                {items.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'registrar'}
              onClick={() => {
                setSubTab('registrar');
                setFormLocalError('');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'registrar'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>Registrar certificado</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'carga-masiva'}
              onClick={() => {
                setSubTab('carga-masiva');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'carga-masiva'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Carga masiva</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Paz y Salvo Workspace Body */}
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
        {topBanner}

        {/* Global Paz y Salvo Feedback Banner */}
        {notice && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
              notice.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <span>{notice.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {notice.type === 'ok' && subTab !== 'certificados' && (
                <button
                  type="button"
                  onClick={() => setSubTab('certificados')}
                  className="text-xs font-bold underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  Ver certificados
                </button>
              )}
              <button
                type="button"
                onClick={onClearNotice}
                aria-label="Cerrar notificación"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* SUB-TAB 1: CERTIFICADOS (LISTA + BÚSQUEDA + EDICIÓN EN MODAL)       */}
        {/* =================================================================== */}
        {subTab === 'certificados' && (
          <div className="space-y-5">
            {/* Compact Summary Metadata + Action Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                <span className="font-semibold text-brand-dark tabular-nums">
                  {summaryStats.total}{' '}
                  {summaryStats.total === 1 ? 'certificado' : 'certificados'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {summaryStats.uniqueCedulas}{' '}
                  {summaryStats.uniqueCedulas === 1 ? 'titular único' : 'titulares únicos'}
                </span>
                {summaryStats.withoutCedula > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-700 tabular-nums">
                      {summaryStats.withoutCedula} sin cédula asignada
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredItems.length === 0}
                  onClick={() => onExportCsv(filteredItems, filterKey)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-50 text-ink text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 text-brand" />
                  <span>Exportar CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('registrar');
                    setFormLocalError('');
                    onClearNotice();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuevo certificado</span>
                </button>
              </div>
            </div>

            {/* Search, Filter & Sort Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por cédula, registro, nombre o descripción..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {summaryStats.withoutCedula > 0 && (
                  <select
                    aria-label="Filtrar certificados por cédula"
                    value={filterKey}
                    onChange={(e) => setFilterKey(e.target.value as PazFilterKey)}
                    className="px-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs font-semibold text-ink focus:outline-none focus:bg-surface focus:border-brand"
                  >
                    <option value="todos">Todos ({summaryStats.total})</option>
                    <option value="con-cedula">Con cédula ({summaryStats.withCedula})</option>
                    <option value="sin-cedula">Sin cédula ({summaryStats.withoutCedula})</option>
                  </select>
                )}

                <select
                  aria-label="Ordenar certificados"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as PazSortKey)}
                  className="px-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs font-semibold text-ink focus:outline-none focus:bg-surface focus:border-brand"
                >
                  <option value="recientes">Orden: Más recientes</option>
                  <option value="cedula-asc">Cédula: Ascendente</option>
                  <option value="registro-asc">Registro: A–Z</option>
                  <option value="nombre-asc">Nombre: A–Z</option>
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFilterKey('todos');
                      setSortBy('recientes');
                    }}
                    className="px-3 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            </div>

            {/* Bulk Selection Action Bar */}
            {selectedItems.length > 0 && (
              <div className="rounded-xl border border-brand/25 bg-brand/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  <span className="font-bold text-brand-dark tabular-nums">
                    {selectedItems.length} certificado(s) seleccionado(s)
                  </span>
                  {selectedUniqueCedulasCount > 0 && (
                    <span className="text-ink-muted tabular-nums">
                      · {selectedUniqueCedulasCount} titular(es)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedItems.length < items.length && (
                    <button
                      type="button"
                      onClick={selectEveryItem}
                      className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-brand transition-colors cursor-pointer"
                    >
                      Seleccionar todos ({items.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onExportCsv(selectedItems, 'seleccionados')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-brand shrink-0" />
                    <span>Exportar seleccionados</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    Limpiar selección
                  </button>
                  {onDeletePazBulk && (
                    <button
                      type="button"
                      disabled={!isFirebaseAdmin || bulkDeleting}
                      onClick={() => setBulkDeleteConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Eliminar seleccionados ({selectedItems.length})</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Certificates Data Table */}
            {loading ? (
              <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center text-sm text-ink-muted">
                Cargando certificados de Paz y Salvo...
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center space-y-3">
                <p className="text-sm font-semibold text-ink">
                  {items.length === 0
                    ? 'Aún no hay certificados de Paz y Salvo registrados.'
                    : 'No se encontraron certificados con los filtros aplicados.'}
                </p>
                <p className="text-xs text-ink-muted">
                  {items.length === 0
                    ? 'Usa "Registrar certificado" o "Carga masiva" en la barra superior para agregar los primeros registros.'
                    : 'Prueba cambiando el término de búsqueda o limpiando los filtros.'}
                </p>
                {items.length === 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setSubTab('registrar')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Registrar primer Paz y Salvo</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[820px]">
                    <thead>
                      <tr className="bg-surface-secondary border-b border-border-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                        <th className="py-3 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            aria-label="Seleccionar todos los certificados visibles"
                            checked={allFilteredSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someFilteredSelected;
                            }}
                            onChange={toggleSelectAllFiltered}
                            className="w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                          />
                        </th>
                        <th className="py-3 px-4">Cédula</th>
                        <th className="py-3 px-4">Registro</th>
                        <th className="py-3 px-4">Certificado</th>
                        <th className="py-3 px-4">Enlace</th>
                        <th className="py-3 px-4 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle text-xs sm:text-sm">
                      {filteredItems.map((item) => {
                        const safeHref = sanitizeExternalUrl(item.downloadUrl);
                        const isConfirmingDelete = confirmDeleteId === item.id;
                        const isDeleting = deletingId === item.id;
                        const isRowSelected = selectedIds.has(item.id);
                        const isLinkCopied = copiedLinkId === item.id;

                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              isRowSelected
                                ? 'bg-brand/5 hover:bg-brand/10'
                                : 'hover:bg-surface-secondary/60'
                            }`}
                          >
                            <td className="py-3.5 pl-4 pr-2 w-10 align-top">
                              <input
                                type="checkbox"
                                aria-label={`Seleccionar certificado ${item.registrationNumber}${
                                  item.cedula ? ` de ${item.cedula}` : ''
                                }`}
                                checked={isRowSelected}
                                onChange={() => toggleSelectItem(item.id)}
                                className="w-4 h-4 mt-0.5 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                              />
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap align-top">
                              {item.cedula ? (
                                <span className="font-bold text-brand-dark tabular-nums">
                                  {item.cedula}
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-amber-700">
                                  Sin cédula
                                </span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 font-semibold text-brand tabular-nums whitespace-nowrap align-top">
                              {item.registrationNumber}
                            </td>

                            <td className="py-3.5 px-4 max-w-[300px] align-top">
                              <p className="font-bold text-ink leading-snug">{item.name}</p>
                              {item.description && (
                                <p className="text-xs text-ink-muted line-clamp-2 mt-0.5 leading-relaxed">
                                  {item.description}
                                </p>
                              )}
                              {item.createdAt && (
                                <p className="text-[11px] text-ink-muted/80 tabular-nums mt-1">
                                  {formatDateTime(item.createdAt)}
                                </p>
                              )}
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap align-top">
                              {safeHref !== '#' ? (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={item.downloadUrl}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-hover hover:underline"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                  <span>{getShortUrlDisplay(item.downloadUrl)}</span>
                                </a>
                              ) : (
                                <span className="text-xs text-ink-muted">Enlace inválido</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap align-top">
                              {isConfirmingDelete ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => void handleConfirmDelete(item)}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    {isDeleting ? 'Eliminando...' : 'Confirmar'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  {safeHref !== '#' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyDownloadUrl(item)}
                                      title={isLinkCopied ? 'Enlace copiado' : 'Copiar enlace'}
                                      aria-label={`Copiar enlace de ${item.name}`}
                                      className="p-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink-muted hover:text-brand transition-colors cursor-pointer"
                                    >
                                      {isLinkCopied ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => openEditModal(item)}
                                    aria-label={`Editar ${item.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-brand text-xs font-semibold transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>Editar</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    aria-label={`Eliminar ${item.name}`}
                                    className="p-1.5 rounded-lg border border-border-subtle hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Table Footer */}
                <div className="px-4 py-2.5 bg-surface-secondary/70 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span className="tabular-nums">
                    Mostrando <strong className="text-ink">{filteredItems.length}</strong> de{' '}
                    <strong className="text-ink">{items.length}</strong> certificado(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubTab('carga-masiva')}
                    className="font-semibold text-brand hover:underline cursor-pointer"
                  >
                    Ir a carga masiva / exportar →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* SUB-TAB 2: REGISTRAR CERTIFICADO (FORMULARIO POR SECCIONES)         */}
        {/* =================================================================== */}
        {subTab === 'registrar' && (
          <form
            onSubmit={handleCreateSubmit}
            className="max-w-4xl mx-auto space-y-5"
            noValidate
          >
            {formLocalError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formLocalError}</span>
              </div>
            )}

            {/* Section 1: Titular y certificado */}
            <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-2.5 pb-3 border-b border-border-subtle">
                <span className="text-xs font-extrabold text-brand tabular-nums mt-0.5">01</span>
                <div>
                  <h4 className="text-sm font-bold text-brand-dark">Titular y certificado</h4>
                  <p className="text-xs text-ink-muted">
                    Solo la persona que consulte su cédula exacta podrá ver y descargar este Paz y Salvo.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="ps-cedula"
                    className="block text-xs font-semibold text-ink mb-1.5"
                  >
                    Número de cédula *
                  </label>
                  <input
                    id="ps-cedula"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    value={psCedula}
                    onChange={(e) => setPsCedula(e.target.value.replace(/\D/g, '').slice(0, 15))}
                    placeholder="Ej. 1061700001"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="ps-registro"
                      className="block text-xs font-semibold text-ink"
                    >
                      Número de registro *
                    </label>
                    <button
                      type="button"
                      onClick={handleSuggestRegistrationNumber}
                      className="text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                    >
                      Generar código
                    </button>
                  </div>
                  <input
                    id="ps-registro"
                    type="text"
                    maxLength={60}
                    value={psRegNumber}
                    onChange={(e) => setPsRegNumber(e.target.value)}
                    placeholder="Ej. PS-2026-001"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ps-nombre"
                    className="block text-xs font-semibold text-ink mb-1.5"
                  >
                    Nombre del Paz y Salvo *
                  </label>
                  <input
                    id="ps-nombre"
                    type="text"
                    maxLength={140}
                    value={psName}
                    onChange={(e) => setPsName(e.target.value)}
                    placeholder="Ej. Paz y Salvo Académico"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Enlace y descripción */}
            <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-2.5 pb-3 border-b border-border-subtle">
                <span className="text-xs font-extrabold text-brand tabular-nums mt-0.5">02</span>
                <div>
                  <h4 className="text-sm font-bold text-brand-dark">Enlace y descripción</h4>
                  <p className="text-xs text-ink-muted">
                    Agrega el enlace seguro de descarga y una nota opcional para el titular.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="ps-link" className="block text-xs font-semibold text-ink mb-1.5">
                  Link de descarga (https://) *
                </label>
                <input
                  id="ps-link"
                  type="url"
                  maxLength={500}
                  value={psDownloadUrl}
                  onChange={(e) => setPsDownloadUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="ps-descripcion" className="text-xs font-semibold text-ink">
                    Descripción desplegable (opcional)
                  </label>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {psDescription.length} / 500
                  </span>
                </div>
                <textarea
                  id="ps-descripcion"
                  rows={3}
                  maxLength={500}
                  value={psDescription}
                  onChange={(e) => setPsDescription(e.target.value)}
                  placeholder="Escribe una breve descripción o instrucciones que se mostrarán al desplegar este Paz y Salvo..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
                />
              </div>
            </section>

            {/* Actions Bar */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={resetCreateForm}
                className="px-4 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-sm font-semibold transition-colors cursor-pointer"
              >
                Limpiar campos
              </button>

              <button
                type="submit"
                disabled={savingNew || !isFirebaseAdmin}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{savingNew ? 'Guardando...' : 'Agregar Paz y Salvo'}</span>
              </button>
            </div>
          </form>
        )}

        {/* =================================================================== */}
        {/* SUB-TAB 3: CARGA MASIVA (PLANTILLA + EXCEL/DRIVE + EXPORTAR)        */}
        {/* =================================================================== */}
        {subTab === 'carga-masiva' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Card 1: Download CSV Template */}
            <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className="w-5 h-5 text-brand shrink-0" />
                  <div>
                    <h4 className="text-base font-bold text-brand-dark">1. Descargar plantilla</h4>
                    <p className="text-xs text-ink-muted">plantilla_paz_y_salvo_ulep.csv</p>
                  </div>
                </div>

                <p className="text-xs text-ink-muted leading-relaxed">
                  Usa esta plantilla oficial en Excel o Google Sheets para preparar múltiples Paz y
                  Salvos antes de cargarlos.
                </p>

                <div className="rounded-xl bg-surface border border-border-subtle p-3.5 text-xs space-y-1.5 text-ink-muted">
                  <p className="font-semibold text-brand-dark">Columnas del archivo:</p>
                  <p>
                    <strong className="text-ink">cedula</strong>: solo dígitos (5 a 15 números)
                  </p>
                  <p>
                    <strong className="text-ink">numero_registro</strong>: código del certificado
                  </p>
                  <p>
                    <strong className="text-ink">nombre</strong>: título visible del Paz y Salvo
                  </p>
                  <p>
                    <strong className="text-ink">descripcion</strong>: texto breve opcional
                  </p>
                  <p>
                    <strong className="text-ink">link_descarga</strong>: enlace{' '}
                    <code>https://</code>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onDownloadTemplate}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-sm font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar plantilla CSV</span>
              </button>
            </div>

            {/* Card 2: Upload Any Excel Workbook, CSV, or External Google Drive Link */}
            <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <Upload className="w-5 h-5 text-brand shrink-0" />
                  <div>
                    <h4 className="text-base font-bold text-brand-dark">
                      2. Subir libro Excel o Drive
                    </h4>
                    <p className="text-xs text-ink-muted">Hasta 500 registros · máx. 10 MB</p>
                  </div>
                </div>

                <p className="text-xs text-ink-muted leading-relaxed">
                  Carga cualquier formato de libro de Excel o CSV desde tu equipo, o importa
                  directamente desde un enlace externo de Google Drive o Google Sheets.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept={EXCEL_FILE_ACCEPT}
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDropFile}
                  onClick={() => !importing && fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !importing) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                    dragActive
                      ? 'border-brand bg-brand/5'
                      : 'border-border-subtle bg-surface hover:border-brand/60'
                  }`}
                >
                  <FileSpreadsheet className="w-6 h-6 text-brand mx-auto mb-2" />
                  <p className="text-xs font-bold text-ink">
                    {importing
                      ? 'Procesando y subiendo certificados...'
                      : 'Arrastra cualquier libro Excel o CSV aquí'}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-1">
                    Compatible con .xlsx, .xls, .xlsm, .xlsb, .ods, .csv y .tsv
                  </p>
                </div>

                <button
                  type="button"
                  disabled={importing || !isFirebaseAdmin}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {importing ? 'Subiendo registros...' : 'Seleccionar libro Excel / CSV'}
                  </span>
                </button>
              </div>

              {onImportDriveUrl && (
                <form
                  onSubmit={handleDriveUrlSubmit}
                  className="pt-4 border-t border-border-subtle space-y-2.5"
                  noValidate
                >
                  <label
                    htmlFor="paz-bulk-drive-url-input"
                    className="flex items-center gap-1.5 text-xs font-bold text-brand-dark"
                  >
                    <Link2 className="w-4 h-4 text-brand shrink-0" />
                    <span>O importar desde enlace externo de Google Drive</span>
                  </label>
                  <input
                    id="paz-bulk-drive-url-input"
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    value={driveUrlInput}
                    onChange={(e) => {
                      setDriveUrlInput(e.target.value);
                      if (driveUrlError) setDriveUrlError('');
                    }}
                    disabled={importing || !isFirebaseAdmin}
                    placeholder="https://drive.google.com/file/d/... o Google Sheets"
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-border-subtle text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-brand"
                  />
                  {driveUrlError && (
                    <p role="alert" className="text-[11px] font-medium text-red-700">
                      {driveUrlError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={importing || !isFirebaseAdmin || !driveUrlInput.trim()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-brand/30 bg-surface hover:bg-brand/5 disabled:opacity-50 text-brand-dark text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-brand shrink-0" />
                    <span>
                      {importing ? 'Importando desde Drive...' : 'Cargar desde Google Drive'}
                    </span>
                  </button>
                  <p className="text-[11px] text-ink-muted leading-snug">
                    Comparte el libro en Drive como <strong>Cualquier persona con el enlace</strong>{' '}
                    (Lector).
                  </p>
                </form>
              )}
            </div>

            {/* Card 3: Export Certificates CSV */}
            <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <Download className="w-5 h-5 text-brand shrink-0" />
                  <div>
                    <h4 className="text-base font-bold text-brand-dark">3. Exportar registros</h4>
                    <p className="text-xs text-ink-muted">Respaldo completo en CSV</p>
                  </div>
                </div>

                <p className="text-xs text-ink-muted leading-relaxed">
                  Descarga un reporte actualizado con todos los Paz y Salvos registrados, sus
                  enlaces de descarga y fecha de creación.
                </p>

                <div className="rounded-xl bg-surface border border-border-subtle p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Certificados publicados</span>
                    <span className="font-bold text-brand-dark tabular-nums">
                      {summaryStats.total}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Titulares únicos</span>
                    <span className="font-bold text-brand-dark tabular-nums">
                      {summaryStats.uniqueCedulas}
                    </span>
                  </div>
                  {summaryStats.withoutCedula > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-amber-700">Pendientes de cédula</span>
                      <span className="font-bold text-amber-800 tabular-nums">
                        {summaryStats.withoutCedula}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => onExportCsv(items, 'todos')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-50 text-brand-dark text-sm font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-brand" />
                <span>Exportar CSV ({items.length})</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* EDIT PAZ Y SALVO MODAL                                              */}
      {/* =================================================================== */}
      {editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar Paz y Salvo"
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-2xl border border-border-subtle bg-surface shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
              <div>
                <h4 className="text-base font-extrabold text-brand-dark">Editar Paz y Salvo</h4>
                <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                  Reg. {editingItem.registrationNumber}
                  {editingItem.cedula ? ` · C.C. ${editingItem.cedula}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Cerrar editor"
                className="p-2 rounded-lg text-ink-muted hover:bg-surface-secondary hover:text-ink transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4" noValidate>
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-ps-cedula"
                    className="block text-xs font-semibold text-ink mb-1.5"
                  >
                    Número de cédula *
                  </label>
                  <input
                    id="edit-ps-cedula"
                    type="text"
                    inputMode="numeric"
                    value={editCedula}
                    onChange={(e) => setEditCedula(e.target.value.replace(/\D/g, '').slice(0, 15))}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-ps-registro"
                    className="block text-xs font-semibold text-ink mb-1.5"
                  >
                    Número de registro *
                  </label>
                  <input
                    id="edit-ps-registro"
                    type="text"
                    maxLength={60}
                    value={editRegNumber}
                    onChange={(e) => setEditRegNumber(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-ps-nombre"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Nombre del Paz y Salvo *
                </label>
                <input
                  id="edit-ps-nombre"
                  type="text"
                  maxLength={140}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-ps-link"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Link de descarga (https://) *
                </label>
                <input
                  id="edit-ps-link"
                  type="url"
                  maxLength={500}
                  value={editDownloadUrl}
                  onChange={(e) => setEditDownloadUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="edit-ps-desc" className="text-xs font-semibold text-ink">
                    Descripción desplegable
                  </label>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {editDescription.length} / 500
                  </span>
                </div>
                <textarea
                  id="edit-ps-desc"
                  rows={3}
                  maxLength={500}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-on-brand text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editSaving ? 'Guardando...' : 'Guardar cambios'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* BULK DELETE CERTIFICATES CONFIRMATION MODAL                         */}
      {/* =================================================================== */}
      {bulkDeleteConfirmOpen && selectedItems.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-paz-modal-title"
          onClick={() => {
            if (!bulkDeleting) setBulkDeleteConfirmOpen(false);
          }}
          className="fixed inset-0 z-[10000] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-red-600 shrink-0" />
                <h3
                  id="bulk-delete-paz-modal-title"
                  className="text-base font-extrabold text-brand-dark"
                >
                  Eliminar certificados masivamente
                </h3>
              </div>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                aria-label="Cerrar ventana"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-ink leading-relaxed">
                Estás a punto de eliminar permanentemente{' '}
                <strong className="text-red-700">{selectedItems.length} certificado(s)</strong>
                {selectedUniqueCedulasCount > 0 ? (
                  <>
                    {' '}
                    correspondientes a{' '}
                    <strong className="text-brand-dark">
                      {selectedUniqueCedulasCount} titular(es)
                    </strong>
                  </>
                ) : null}
                . Esta acción no se puede deshacer.
              </p>

              <div className="rounded-xl border border-border-subtle bg-surface-secondary p-3 space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {selectedItems.slice(0, 6).map((item) => (
                  <p key={item.id} className="text-ink truncate tabular-nums">
                    <strong>{item.cedula ? `C.C. ${item.cedula}` : 'Sin cédula'}</strong> · Reg.{' '}
                    {item.registrationNumber} · {item.name}
                  </p>
                ))}
                {selectedItems.length > 6 && (
                  <p className="text-ink-muted font-semibold pt-0.5">
                    + {selectedItems.length - 6} certificado(s) adicional(es)
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-border-subtle flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setBulkDeleteConfirmOpen(false)}
                  className="px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => void handleConfirmBulkDelete()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>
                    {bulkDeleting ? 'Eliminando...' : `Sí, eliminar (${selectedItems.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
