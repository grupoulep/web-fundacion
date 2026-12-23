import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  MessageSquareLock,
  Save,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {
  addEmpresaInternalNote,
  buildWhatsappRedirectUrl,
  deleteEmpresaInternalNote,
  saveEmpresaSessionContact,
} from '../security/empresaChatApi';
import {
  EMPTY_VISITOR_CONTACT,
  type EmpresaChatSessionDTO,
  type VisitorContactInfo,
} from '../types/empresaChat';

interface EmpresaChatSidePanelProps {
  token: string;
  session: EmpresaChatSessionDTO;
  activeTab: 'datos' | 'notas';
  onTabChange: (tab: 'datos' | 'notas') => void;
  onSessionUpdated: (session: EmpresaChatSessionDTO) => void;
  onCloseMobile?: () => void;
}

const PERSON_TYPES = ['Persona', 'Estudiante', 'Empresa', 'Donante', 'Aliado'];

function formatNoteTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function EmpresaChatSidePanel({
  token,
  session,
  activeTab,
  onTabChange,
  onSessionUpdated,
  onCloseMobile,
}: EmpresaChatSidePanelProps) {
  const [contact, setContact] = useState<VisitorContactInfo>(() => ({
    ...EMPTY_VISITOR_CONTACT,
    fullName: session.visitorName,
    ...(session.contact ?? {}),
  }));
  const [savingContact, setSavingContact] = useState(false);
  const [contactFeedback, setContactFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [noteError, setNoteError] = useState('');

  useEffect(() => {
    setContact({
      ...EMPTY_VISITOR_CONTACT,
      fullName: session.visitorName,
      ...(session.contact ?? {}),
    });
    setContactFeedback(null);
    setNoteError('');
  }, [session.sessionId, session.visitorName, session.contact]);

  const notes = session.internalNotes ?? [];

  const handleCopy = (field: string, value: string) => {
    if (!value.trim()) return;
    void navigator.clipboard?.writeText(value.trim()).then(() => {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1500);
    });
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingContact) return;
    setSavingContact(true);
    setContactFeedback(null);
    try {
      const res = await saveEmpresaSessionContact(token, session.sessionId, contact);
      onSessionUpdated(res.session);
      setContactFeedback({ type: 'ok', text: 'Datos personales guardados.' });
    } catch (err) {
      setContactFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudieron guardar los datos.',
      });
    } finally {
      setSavingContact(false);
    }
  };

  const handleAddNote = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = noteDraft.trim();
    if (!text || savingNote) return;
    setSavingNote(true);
    setNoteError('');
    try {
      const res = await addEmpresaInternalNote(token, session.sessionId, text);
      onSessionUpdated(res.session);
      setNoteDraft('');
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'No se pudo guardar el comentario.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (deletingNoteId) return;
    setDeletingNoteId(noteId);
    setNoteError('');
    try {
      const res = await deleteEmpresaInternalNote(token, session.sessionId, noteId);
      onSessionUpdated(res.session);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'No se pudo eliminar el comentario.');
    } finally {
      setDeletingNoteId(null);
    }
  };

  const phoneDigits = contact.phone.replace(/\D+/g, '');

  return (
    <aside
      aria-label="Datos personales y comentarios internos"
      className="w-full xl:w-[340px] shrink-0 border-l border-border-subtle bg-white flex flex-col min-h-0 overflow-hidden"
    >
      {/* Top Tabs + Close on smaller viewports */}
      <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between gap-2 bg-slate-50/70 shrink-0">
        <div className="flex-1 grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => onTabChange('datos')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'datos'
                ? 'bg-white text-brand-dark shadow-2xs'
                : 'text-ink-muted hover:text-brand-dark'
            }`}
          >
            <UserRound className="w-3.5 h-3.5 shrink-0" />
            <span>Datos</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('notas')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'notas'
                ? 'bg-white text-brand-dark shadow-2xs'
                : 'text-ink-muted hover:text-brand-dark'
            }`}
          >
            <MessageSquareLock className="w-3.5 h-3.5 shrink-0" />
            <span>Interno ({notes.length})</span>
          </button>
        </div>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar panel de datos"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 text-ink-muted hover:text-brand-dark flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {activeTab === 'datos' ? (
        <form
          onSubmit={handleSaveContact}
          className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0"
        >
          <div className="space-y-0.5">
            <h3 className="font-display text-[14px] font-bold text-brand-dark">
              Ficha personal del visitante
            </h3>
            <p className="text-[11.5px] text-ink-muted">
              Guarda los datos de esta persona para seguimiento interno.
            </p>
          </div>

          {contactFeedback && (
            <div
              className={`rounded-xl px-3 py-2 text-[12px] font-medium flex items-center gap-2 border ${
                contactFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {contactFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{contactFeedback.text}</span>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11.5px] font-semibold text-brand-dark">
              Nombre completo
            </label>
            <input
              type="text"
              value={contact.fullName}
              onChange={(e) => setContact((prev) => ({ ...prev, fullName: e.target.value }))}
              maxLength={120}
              placeholder="Ej. María Gómez Pérez"
              className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11.5px] font-semibold text-brand-dark">
                  Cédula / ID
                </label>
                {contact.documentId.trim() && (
                  <button
                    type="button"
                    onClick={() => handleCopy('doc', contact.documentId)}
                    title="Copiar cédula"
                    className="text-brand hover:text-brand-dark cursor-pointer"
                  >
                    {copiedField === 'doc' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={contact.documentId}
                onChange={(e) => setContact((prev) => ({ ...prev, documentId: e.target.value }))}
                maxLength={40}
                placeholder="1061..."
                className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11.5px] font-semibold text-brand-dark">
                Tipo de persona
              </label>
              <select
                value={PERSON_TYPES.includes(contact.personType) ? contact.personType : 'Persona'}
                onChange={(e) => setContact((prev) => ({ ...prev, personType: e.target.value }))}
                className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-2.5 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
              >
                {PERSON_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11.5px] font-semibold text-brand-dark">
                Teléfono / WhatsApp
              </label>
              <div className="flex items-center gap-2">
                {contact.phone.trim() && (
                  <button
                    type="button"
                    onClick={() => handleCopy('phone', contact.phone)}
                    title="Copiar teléfono"
                    className="text-brand hover:text-brand-dark cursor-pointer"
                  >
                    {copiedField === 'phone' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                )}
                {phoneDigits.length >= 7 && (
                  <a
                    href={buildWhatsappRedirectUrl(
                      phoneDigits.length === 10 ? `57${phoneDigits}` : phoneDigits,
                      `Hola ${contact.fullName || ''}, te escribimos de La Fundación ULEP.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 hover:underline"
                  >
                    <span>WhatsApp</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
            </div>
            <input
              type="tel"
              value={contact.phone}
              onChange={(e) => setContact((prev) => ({ ...prev, phone: e.target.value }))}
              maxLength={40}
              placeholder="Ej. 316 900 8561"
              className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11.5px] font-semibold text-brand-dark">
                Correo electrónico
              </label>
              {contact.email.trim() && (
                <button
                  type="button"
                  onClick={() => handleCopy('email', contact.email)}
                  title="Copiar correo"
                  className="text-brand hover:text-brand-dark cursor-pointer"
                >
                  {copiedField === 'email' ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
            <input
              type="email"
              value={contact.email}
              onChange={(e) => setContact((prev) => ({ ...prev, email: e.target.value }))}
              maxLength={120}
              placeholder="correo@ejemplo.com"
              className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11.5px] font-semibold text-brand-dark">
              Ciudad / Municipio
            </label>
            <input
              type="text"
              value={contact.city}
              onChange={(e) => setContact((prev) => ({ ...prev, city: e.target.value }))}
              maxLength={80}
              placeholder="Ej. Popayán, Cauca"
              className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11.5px] font-semibold text-brand-dark">
              Resumen / Observaciones
            </label>
            <textarea
              rows={3}
              value={contact.observations}
              onChange={(e) => setContact((prev) => ({ ...prev, observations: e.target.value }))}
              maxLength={600}
              placeholder="Ej. Interesado en curso virtual, llamar en la tarde..."
              className="w-full rounded-xl border border-border-subtle bg-slate-50/70 focus:bg-white px-3 py-2 text-[13px] text-ink resize-none focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand"
            />
          </div>

          <button
            type="submit"
            disabled={savingContact}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13px] font-semibold py-2.5 px-4 transition-colors cursor-pointer"
          >
            {savingContact ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>Guardar datos personales</span>
          </button>
        </form>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-2.5 bg-amber-50/90 border-b border-amber-200/80 flex items-start gap-2 shrink-0">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-[11.5px] text-amber-900 leading-snug">
              Comentarios privados del equipo. Solo se ven desde Modo Empresa y nunca le llegan al visitante.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 min-h-0 bg-slate-50/50">
            {notes.length === 0 ? (
              <div className="py-10 text-center space-y-1.5 px-3">
                <MessageSquareLock className="w-7 h-7 text-amber-500/60 mx-auto" />
                <p className="text-[13px] font-semibold text-brand-dark">
                  Sin comentarios internos
                </p>
                <p className="text-[12px] text-ink-muted">
                  Deja anotaciones para otros asesores sobre seguimiento, pagos o acuerdos.
                </p>
              </div>
            ) : (
              notes.map((note) => (
                <div
                  key={note.id}
                  className="rounded-xl bg-amber-50/85 border border-amber-200/90 p-3 space-y-1.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-bold text-amber-950 truncate">
                        {note.authorName}
                      </p>
                      <p className="text-[10.5px] text-amber-800/75 tabular-nums">
                        {formatNoteTime(note.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deletingNoteId === note.id}
                      onClick={() => void handleDeleteNote(note.id)}
                      aria-label="Eliminar comentario interno"
                      className="text-amber-700/70 hover:text-red-600 p-1 rounded-lg hover:bg-white/70 transition-colors cursor-pointer shrink-0"
                    >
                      {deletingNoteId === note.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <p className="text-[12.5px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                    {note.text}
                  </p>
                </div>
              ))
            )}
          </div>

          {noteError && (
            <div className="px-3.5 py-2 bg-red-50 border-t border-red-200 text-[11.5px] text-red-700 flex items-center gap-1.5 shrink-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{noteError}</span>
            </div>
          )}

          <form
            onSubmit={handleAddNote}
            className="p-3 bg-white border-t border-border-subtle space-y-2 shrink-0"
          >
            <textarea
              rows={2}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleAddNote();
                }
              }}
              maxLength={1000}
              placeholder="Escribe un comentario solo para el equipo..."
              className="w-full rounded-xl border border-amber-300/90 bg-amber-50/40 focus:bg-white px-3 py-2 text-[13px] text-ink placeholder:text-amber-900/45 resize-none focus:outline-none focus:ring-2 focus:ring-amber-400/50"
            />
            <button
              type="submit"
              disabled={savingNote || !noteDraft.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[12.5px] font-semibold py-2 px-3 transition-colors cursor-pointer"
            >
              {savingNote ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span>Guardar comentario interno</span>
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
