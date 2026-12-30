import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  createEmpresaUser,
  deleteEmpresaUser,
  fetchEmpresaUsers,
  isEmpresaFirestoreMode,
  updateEmpresaUser,
} from '../security/empresaChatApi';
import type { EmpresaOperatorProfile, EmpresaPermissions } from '../types/empresaChat';

interface EmpresaConfigUsersPanelProps {
  token: string;
  currentUser: EmpresaOperatorProfile;
}

const PERMISSION_LABELS: Array<{
  key: keyof EmpresaPermissions;
  label: string;
  desc: string;
}> = [
  {
    key: 'permLinea',
    label: 'Línea',
    desc: 'Activar o pausar el chat público y configurar WhatsApp',
  },
  {
    key: 'permChat',
    label: 'Chat',
    desc: 'Ver y responder conversaciones de los visitantes',
  },
  {
    key: 'permFlujos',
    label: 'Flujos de Chats',
    desc: 'Editar y publicar flujos automáticos de conversación',
  },
  {
    key: 'permConfig',
    label: 'Configuración',
    desc: 'Crear usuarios y administrar permisos de acceso',
  },
];

export default function EmpresaConfigUsersPanel({
  token,
  currentUser,
}: EmpresaConfigUsersPanelProps) {
  const [users, setUsers] = useState<EmpresaOperatorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create form state
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPerms, setNewPerms] = useState<EmpresaPermissions>({
    permLinea: false,
    permChat: true,
    permFlujos: false,
    permConfig: false,
  });
  const [creating, setCreating] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPerms, setEditPerms] = useState<EmpresaPermissions>({
    permLinea: false,
    permChat: true,
    permFlujos: false,
    permConfig: false,
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const list = await fetchEmpresaUsers(token);
      setUsers(list);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudieron cargar los usuarios.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const created = await createEmpresaUser(token, {
        displayName: newDisplayName.trim(),
        username: newUsername.trim().toLowerCase(),
        password: newPassword.trim(),
        ...newPerms,
      });
      setUsers((prev) => [...prev, created]);
      setNewDisplayName('');
      setNewUsername('');
      setNewPassword('');
      setNewPerms({
        permLinea: false,
        permChat: true,
        permFlujos: false,
        permConfig: false,
      });
      setFeedback({
        type: 'ok',
        text: `Usuario @${created.username} creado con éxito.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo crear el usuario.',
      });
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (user: EmpresaOperatorProfile) => {
    setEditingId(user.id);
    setEditDisplayName(user.displayName);
    setEditPassword('');
    setEditPerms({
      permLinea: user.permLinea,
      permChat: user.permChat,
      permFlujos: user.permFlujos,
      permConfig: user.permConfig,
    });
    setConfirmDeleteId(null);
    setFeedback(null);
  };

  const handleSaveEdit = async (user: EmpresaOperatorProfile) => {
    setSavingEdit(true);
    setFeedback(null);
    try {
      const updated = await updateEmpresaUser(token, user.id, {
        displayName: editDisplayName.trim() || user.displayName,
        ...(editPassword.trim() ? { password: editPassword.trim() } : {}),
        ...(!user.isOwner ? editPerms : {}),
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setEditingId(null);
      setEditPassword('');
      setFeedback({
        type: 'ok',
        text: `Cambios guardados para @${updated.username}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo actualizar el usuario.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (user: EmpresaOperatorProfile) => {
    if (user.isOwner || user.id === currentUser.id) return;
    setFeedback(null);
    try {
      const updated = await updateEmpresaUser(token, user.id, {
        isActive: !user.isActive,
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setFeedback({
        type: 'ok',
        text: updated.isActive
          ? `Acceso reactivado para @${updated.username}.`
          : `Acceso suspendido para @${updated.username}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo cambiar el estado.',
      });
    }
  };

  const handleDeleteUser = async (id: number) => {
    setDeletingId(id);
    setFeedback(null);
    try {
      await deleteEmpresaUser(token, id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: 'Usuario eliminado correctamente.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo eliminar el usuario.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50">
      <div className="px-5 sm:px-7 py-4 bg-white border-b border-border-subtle shrink-0">
        <h1 className="font-display text-[19px] sm:text-[21px] font-bold text-brand-dark tracking-tight">
          Configuración de Usuarios y Permisos
        </h1>
        <p className="text-[13px] text-ink-muted">
          Otorga acceso a Modo Empresa con usuario y contraseña, definiendo exactamente qué paneles puede operar cada persona.
        </p>
      </div>

      {feedback && (
        <div
          className={`px-5 sm:px-7 py-2.5 text-[13px] font-medium flex items-center gap-2 border-b shrink-0 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-5 sm:p-7">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create User Card (Express backend) OR Institutional Google Mode Notice (Static Firestore) */}
          {isEmpresaFirestoreMode ? (
            <div className="lg:col-span-5 bg-white rounded-2xl border border-border-subtle p-5 sm:p-6 space-y-3 shadow-2xs h-fit">
              <div className="flex items-center gap-2.5 text-brand-dark">
                <Shield className="w-5 h-5 text-brand shrink-0" />
                <h2 className="font-display text-[16px] font-bold">
                  Acceso directo con Google autorizado
                </h2>
              </div>
              <p className="text-[13px] text-ink-muted leading-relaxed">
                En este dominio estático, Modo Empresa opera directamente con la base de datos en la nube y valida el ingreso únicamente mediante la cuenta de Google institucional autorizada.
              </p>
              <p className="text-[12.5px] text-ink-muted leading-relaxed">
                Todas las funciones de Línea, Chat en vivo, Ficha de contacto, Notas internas, Atajos y Flujos de Chats están activas en tiempo real.
              </p>
            </div>
          ) : (
          <form
            onSubmit={handleCreateUser}
            className="lg:col-span-5 bg-white rounded-2xl border border-border-subtle p-5 sm:p-6 space-y-4 shadow-2xs h-fit"
          >
            <div className="flex items-center gap-2.5 text-brand-dark">
              <span className="w-9 h-9 rounded-xl bg-sky-50 border border-brand/15 flex items-center justify-center text-brand">
                <UserPlus className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-display text-[16px] font-bold">Nuevo usuario</h2>
                <p className="text-[12px] text-ink-muted">
                  Acceso individual con permisos personalizados
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[12.5px] font-semibold text-brand-dark mb-1">
                  Nombre completo
                </label>
                <input
                  type="text"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  maxLength={100}
                  placeholder="Ej. Laura Martínez"
                  required
                  className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-brand-dark mb-1">
                  Usuario de acceso
                </label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  maxLength={50}
                  placeholder="Ej. laura.asesora"
                  required
                  className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-brand-dark mb-1">
                  Contraseña (mínimo 6 caracteres)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={6}
                  maxLength={128}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>
            </div>

            <div className="pt-1 space-y-2.5">
              <p className="text-[12.5px] font-bold text-brand-dark">Permisos asignados</p>
              <div className="space-y-2">
                {PERMISSION_LABELS.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex items-start gap-3 p-2.5 rounded-xl border border-border-subtle bg-slate-50/70 hover:bg-sky-50/40 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={newPerms[perm.key]}
                      onChange={(e) =>
                        setNewPerms((prev) => ({
                          ...prev,
                          [perm.key]: e.target.checked,
                        }))
                      }
                      className="mt-0.5 w-4 h-4 accent-brand rounded cursor-pointer"
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-brand-dark leading-tight">
                        {perm.label}
                      </p>
                      <p className="text-[11.5px] text-ink-muted leading-snug mt-0.5">
                        {perm.desc}
                      </p>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-semibold text-[14px] py-2.5 px-4 transition-colors cursor-pointer"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Crear usuario</span>
            </button>
          </form>
          )}

          {/* Users List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[16px] font-bold text-brand-dark flex items-center gap-2">
                <Shield className="w-4 h-4 text-brand" />
                <span>Usuarios con acceso ({users.length})</span>
              </h2>
            </div>

            {loading ? (
              <div className="bg-white rounded-2xl border border-border-subtle p-8 flex items-center justify-center gap-2 text-ink-muted">
                <Loader2 className="w-5 h-5 animate-spin text-brand" />
                <span className="text-[14px]">Cargando usuarios...</span>
              </div>
            ) : users.length === 0 ? (
              <div className="bg-white rounded-2xl border border-border-subtle p-8 text-center text-[13.5px] text-ink-muted">
                Aún no hay usuarios adicionales registrados en base de datos.
              </div>
            ) : (
              <div className="space-y-3">
                {users.map((u) => {
                  const isEditing = editingId === u.id;
                  const isSelf = u.id === currentUser.id;
                  return (
                    <div
                      key={u.id}
                      className="bg-white rounded-2xl border border-border-subtle p-4 sm:p-5 shadow-2xs space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display text-[15px] font-bold text-brand-dark">
                              {u.displayName}
                            </p>
                            {u.isOwner && (
                              <span className="text-[10.5px] font-bold uppercase px-2 py-0.5 rounded-md bg-brand-dark text-accent">
                                Principal
                              </span>
                            )}
                            {!u.isActive && (
                              <span className="text-[10.5px] font-bold uppercase px-2 py-0.5 rounded-md bg-red-100 text-red-700">
                                Suspendido
                              </span>
                            )}
                          </div>
                          <p className="text-[12.5px] text-ink-muted mt-0.5">@{u.username}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => startEdit(u)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-white hover:bg-slate-50 text-brand-dark text-[12.5px] font-semibold px-3 py-1.5 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-brand" />
                              <span>Editar</span>
                            </button>
                          )}

                          {!u.isOwner && !isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(u)}
                                className={`inline-flex items-center gap-1.5 rounded-xl border text-[12.5px] font-semibold px-3 py-1.5 cursor-pointer ${
                                  u.isActive
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                {u.isActive ? (
                                  <>
                                    <UserX className="w-3.5 h-3.5" />
                                    <span>Suspender</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>Activar</span>
                                  </>
                                )}
                              </button>

                              {confirmDeleteId === u.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingId === u.id}
                                    onClick={() => void handleDeleteUser(u.id)}
                                    className="rounded-xl bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold px-2.5 py-1.5 cursor-pointer"
                                  >
                                    {deletingId === u.id ? 'Borrando...' : 'Confirmar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-xl border border-border-subtle bg-white text-ink-muted text-[12px] font-semibold px-2.5 py-1.5 cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(u.id)}
                                  aria-label={`Eliminar a ${u.displayName}`}
                                  className="w-8 h-8 rounded-xl border border-border-subtle text-ink-muted hover:text-red-600 hover:border-red-200 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {!isEditing ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {PERMISSION_LABELS.map((p) => {
                            const allowed = u.isOwner || u[p.key];
                            return (
                              <span
                                key={p.key}
                                className={`text-[11.5px] font-semibold px-2.5 py-1 rounded-lg border ${
                                  allowed
                                    ? 'bg-sky-50 border-brand/20 text-brand-dark'
                                    : 'bg-slate-50 border-border-subtle text-ink-muted/60 line-through'
                                }`}
                              >
                                {p.label}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="pt-3 border-t border-border-subtle space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11.5px] font-semibold text-ink-muted mb-1">
                                Nombre visible
                              </label>
                              <input
                                type="text"
                                value={editDisplayName}
                                onChange={(e) => setEditDisplayName(e.target.value)}
                                maxLength={100}
                                className="w-full rounded-xl border border-border-subtle px-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-semibold text-ink-muted mb-1">
                                Nueva contraseña (opcional)
                              </label>
                              <input
                                type="password"
                                value={editPassword}
                                onChange={(e) => setEditPassword(e.target.value)}
                                placeholder="Dejar vacío para mantener actual"
                                className="w-full rounded-xl border border-border-subtle px-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                              />
                            </div>
                          </div>

                          {!u.isOwner && (
                            <div className="grid grid-cols-2 gap-2">
                              {PERMISSION_LABELS.map((perm) => (
                                <label
                                  key={perm.key}
                                  className="flex items-center gap-2 p-2 rounded-lg border border-border-subtle bg-slate-50 cursor-pointer text-[12.5px] font-semibold text-brand-dark"
                                >
                                  <input
                                    type="checkbox"
                                    checked={editPerms[perm.key]}
                                    disabled={isSelf && perm.key === 'permConfig'}
                                    onChange={(e) =>
                                      setEditPerms((prev) => ({
                                        ...prev,
                                        [perm.key]: e.target.checked,
                                      }))
                                    }
                                    className="w-4 h-4 accent-brand rounded cursor-pointer"
                                  />
                                  <span>{perm.label}</span>
                                </label>
                              ))}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-xl border border-border-subtle bg-white hover:bg-slate-50 text-ink-muted text-[13px] font-semibold px-3.5 py-2 cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={() => void handleSaveEdit(u)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13px] font-semibold px-4 py-2 cursor-pointer"
                            >
                              {savingEdit ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              <span>Guardar cambios</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
