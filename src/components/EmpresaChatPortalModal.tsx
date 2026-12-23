import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FlaskConical,
  GitBranch,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plus,
  Radio,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  buildWhatsappRedirectUrl,
  createPublicChatSession,
  deleteEmpresaSession,
  fetchEmpresaAuthStatus,
  fetchEmpresaLineData,
  fetchEmpresaSessionMessages,
  fetchEmpresaSessions,
  loginEmpresaAccount,
  logoutEmpresaAccount,
  markEmpresaSessionRead,
  openEmpresaEventSource,
  saveEmpresaLineData,
  sendEmpresaReply,
  sendPublicVisitorMessage,
  setupPrimaryEmpresaAccount,
  updateEmpresaSessionStatus,
} from '../security/empresaChatApi';
import {
  DEFAULT_CHAT_FLOW,
  type EmpresaChatMessageDTO,
  type EmpresaChatSessionDTO,
  type EmpresaLineStats,
  type EmpresaOperatorProfile,
  type PublicChatConfig,
} from '../types/empresaChat';
import EmpresaFlowBuilderPanel from './EmpresaFlowBuilderPanel';
import EmpresaConfigUsersPanel from './EmpresaConfigUsersPanel';

interface EmpresaChatPortalModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type EmpresaPanelId = 'linea' | 'chat' | 'flujos' | 'configuracion';
type FilterMode = 'ALL' | 'OPEN' | 'CLOSED';

function formatDateTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return date.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getFirstAllowedPanel(user: EmpresaOperatorProfile): EmpresaPanelId {
  if (user.isOwner || user.permLinea) return 'linea';
  if (user.permChat) return 'chat';
  if (user.permFlujos) return 'flujos';
  return 'configuracion';
}

export default function EmpresaChatPortalModal({
  isOpen,
  onClose,
}: EmpresaChatPortalModalProps) {
  // Server-verified auth state (Bearer token strictly held in React memory)
  const [authChecking, setAuthChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<EmpresaOperatorProfile | null>(null);

  // Login / First-run setup form
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  // Navigation & collapsible icon-only left rail
  const [activePanel, setActivePanel] = useState<EmpresaPanelId>('linea');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Panel 1: Línea state
  const [lineConfig, setLineConfig] = useState<PublicChatConfig>({
    isChatOnline: true,
    whatsappPhone: '573169008561',
    whatsappMessage: 'Hola La Fundación ULEP, me gustaría recibir información.',
    welcomeTitle: 'Chat en línea',
    welcomeSubtitle: 'La Fundación ULEP',
    flowEnabled: true,
    flow: DEFAULT_CHAT_FLOW,
    updatedAt: '',
  });
  const [lineStats, setLineStats] = useState<EmpresaLineStats>({
    totalSessions: 0,
    openSessions: 0,
    totalUnread: 0,
  });
  const [lineSaving, setLineSaving] = useState(false);
  const [lineFeedback, setLineFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Panel 2: Chat inbox state
  const [sessions, setSessions] = useState<EmpresaChatSessionDTO[]>([]);
  const [sessionsError, setSessionsError] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<EmpresaChatMessageDTO[]>([]);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [creatingTestChat, setCreatingTestChat] = useState(false);
  const [simulatingVisitor, setSimulatingVisitor] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedSessionIdRef = useRef<string | null>(null);
  selectedSessionIdRef.current = selectedSessionId;

  // Check server auth configuration & existing memory token when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setAuthChecking(true);
    setAuthError('');

    void fetchEmpresaAuthStatus(authToken)
      .then((res) => {
        if (!active) return;
        setConfigured(res.configured);
        if (res.authenticated && res.user) {
          setCurrentUser(res.user);
          setActivePanel((prev) => {
            const allowed =
              res.user!.isOwner ||
              (prev === 'linea' && res.user!.permLinea) ||
              (prev === 'chat' && res.user!.permChat) ||
              (prev === 'flujos' && res.user!.permFlujos) ||
              (prev === 'configuracion' && res.user!.permConfig);
            return allowed ? prev : getFirstAllowedPanel(res.user!);
          });
        } else {
          setCurrentUser(null);
          if (authToken) setAuthToken(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(
          err instanceof Error ? err.message : 'No se pudo conectar con Modo Empresa.'
        );
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, authToken]);

  // Lock background scroll when open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Load Línea & Chat data upon authentication
  const refreshLineAndSessions = useCallback(
    async (token: string, user: EmpresaOperatorProfile) => {
      if (user.isOwner || user.permLinea) {
        try {
          const lineData = await fetchEmpresaLineData(token);
          setLineConfig(lineData.config);
          setLineStats(lineData.stats);
        } catch {
          // Non-fatal
        }
      }
      if (user.isOwner || user.permChat) {
        try {
          const list = await fetchEmpresaSessions(token);
          setSessions(list);
          setSessionsError('');
        } catch (err) {
          setSessionsError(
            err instanceof Error ? err.message : 'No se pudieron cargar las conversaciones.'
          );
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen || !authToken || !currentUser) return;
    void refreshLineAndSessions(authToken, currentUser);
  }, [isOpen, authToken, currentUser, refreshLineAndSessions]);

  // Real-time SSE connection for authenticated Modo Empresa operators
  useEffect(() => {
    if (!isOpen || !authToken || !currentUser) return;
    let es: EventSource | null = null;
    let cancelled = false;

    void openEmpresaEventSource(authToken)
      .then((source) => {
        if (cancelled) {
          source.close();
          return;
        }
        es = source;

        source.addEventListener('config_updated', (evt: MessageEvent) => {
          try {
            const nextCfg = JSON.parse(evt.data) as PublicChatConfig;
            setLineConfig(nextCfg);
          } catch {
            // Ignore
          }
        });

        source.addEventListener('session_created', (evt: MessageEvent) => {
          try {
            const payload = JSON.parse(evt.data) as { session?: EmpresaChatSessionDTO };
            if (!payload.session) return;
            const created = payload.session;
            setSessions((prev) => {
              const filtered = prev.filter((s) => s.sessionId !== created.sessionId);
              return [created, ...filtered];
            });
            setLineStats((prev) => ({
              totalSessions: prev.totalSessions + 1,
              openSessions: prev.openSessions + (created.status === 'OPEN' ? 1 : 0),
              totalUnread: prev.totalUnread + created.unreadByCompany,
            }));
          } catch {
            // Ignore
          }
        });

        source.addEventListener('message_created', (evt: MessageEvent) => {
          try {
            const payload = JSON.parse(evt.data) as {
              session?: EmpresaChatSessionDTO;
              message?: EmpresaChatMessageDTO;
            };
            if (payload.session) {
              const updatedSess = payload.session;
              setSessions((prev) => {
                const rest = prev.filter((s) => s.sessionId !== updatedSess.sessionId);
                return [updatedSess, ...rest];
              });
            }
            if (
              payload.message &&
              payload.message.sessionId === selectedSessionIdRef.current
            ) {
              const incoming = payload.message;
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
            }
          } catch {
            // Ignore
          }
        });

        source.addEventListener('session_updated', (evt: MessageEvent) => {
          try {
            const payload = JSON.parse(evt.data) as { session?: EmpresaChatSessionDTO };
            if (!payload.session) return;
            const updatedSess = payload.session;
            setSessions((prev) =>
              prev.map((s) => (s.sessionId === updatedSess.sessionId ? updatedSess : s))
            );
          } catch {
            // Ignore
          }
        });

        source.addEventListener('session_deleted', (evt: MessageEvent) => {
          try {
            const payload = JSON.parse(evt.data) as { sessionId?: string };
            if (!payload.sessionId) return;
            setSessions((prev) => prev.filter((s) => s.sessionId !== payload.sessionId));
            if (selectedSessionIdRef.current === payload.sessionId) {
              setSelectedSessionId(null);
              setMessages([]);
            }
          } catch {
            // Ignore
          }
        });
      })
      .catch(() => {
        // SSE optional reconnect handled on next action
      });

    return () => {
      cancelled = true;
      if (es) es.close();
    };
  }, [isOpen, authToken, currentUser]);

  // Load messages when selecting a chat session
  useEffect(() => {
    if (!isOpen || !authToken || !selectedSessionId) {
      setMessages([]);
      return;
    }

    let active = true;
    void fetchEmpresaSessionMessages(authToken, selectedSessionId)
      .then((data) => {
        if (!active) return;
        setMessages(data.messages);
        if (data.session.unreadByCompany > 0) {
          void markEmpresaSessionRead(authToken, selectedSessionId).catch(() => undefined);
          setSessions((prev) =>
            prev.map((s) =>
              s.sessionId === selectedSessionId ? { ...s, unreadByCompany: 0 } : s
            )
          );
        }
      })
      .catch((err) => {
        if (active) {
          setSessionsError(
            err instanceof Error ? err.message : 'No se pudieron cargar los mensajes.'
          );
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, authToken, selectedSessionId]);

  // Auto-scroll active chat
  useEffect(() => {
    if (!selectedSessionId) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [selectedSessionId, messages.length]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.sessionId === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const filteredSessions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filterMode === 'OPEN' && s.status !== 'OPEN') return false;
      if (filterMode === 'CLOSED' && s.status !== 'CLOSED') return false;
      if (!q) return true;
      return (
        s.visitorName.toLowerCase().includes(q) ||
        s.topic.toLowerCase().includes(q) ||
        s.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [sessions, searchTerm, filterMode]);

  const totalUnread = useMemo(
    () => sessions.reduce((acc, s) => acc + s.unreadByCompany, 0),
    [sessions]
  );
  const openCount = useMemo(
    () => sessions.filter((s) => s.status === 'OPEN').length,
    [sessions]
  );
  const closedCount = useMemo(
    () => sessions.filter((s) => s.status === 'CLOSED').length,
    [sessions]
  );

  // Auth submit handler (First-run Setup OR Login)
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const username = usernameInput.trim();
    const password = passwordInput.trim();

    if (!username || !password) {
      setAuthError('Ingresa tu usuario y contraseña.');
      return;
    }

    if (!configured) {
      if (password.length < 6) {
        setAuthError('La contraseña debe tener al menos 6 caracteres.');
        return;
      }
      if (password !== confirmPasswordInput.trim()) {
        setAuthError('Las contraseñas no coinciden.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const res = configured
        ? await loginEmpresaAccount({ username, password })
        : await setupPrimaryEmpresaAccount({
            username,
            displayName: displayNameInput.trim() || username,
            password,
          });

      setConfigured(true);
      setAuthToken(res.token);
      setCurrentUser(res.user);
      setActivePanel(getFirstAllowedPanel(res.user));
      setPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión en Modo Empresa.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutEmpresaAccount(authToken);
    setAuthToken(null);
    setCurrentUser(null);
    setSelectedSessionId(null);
    setSessions([]);
    setMessages([]);
    setReplyDraft('');
    setPasswordInput('');
  };

  // Línea handlers
  const handleSaveLineConfig = async (overrideOnline?: boolean) => {
    if (!authToken) return;
    setLineSaving(true);
    setLineFeedback(null);
    const nextOnline =
      typeof overrideOnline === 'boolean' ? overrideOnline : lineConfig.isChatOnline;
    try {
      const res = await saveEmpresaLineData(authToken, {
        isChatOnline: nextOnline,
        whatsappPhone: lineConfig.whatsappPhone,
        whatsappMessage: lineConfig.whatsappMessage,
        welcomeTitle: lineConfig.welcomeTitle,
        welcomeSubtitle: lineConfig.welcomeSubtitle,
      });
      setLineConfig(res.config);
      setLineStats(res.stats);
      setLineFeedback({
        type: 'ok',
        text: res.config.isChatOnline
          ? 'Chat público ACTIVO. Los visitantes ya ven el botón de Chat en línea.'
          : 'Chat público INACTIVO. Los visitantes ahora ven el botón de WhatsApp.',
      });
    } catch (err) {
      setLineFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo guardar el estado de la línea.',
      });
    } finally {
      setLineSaving(false);
    }
  };

  // Chat handlers
  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!authToken || !selectedSession || !replyDraft.trim() || sendingReply) return;

    const text = replyDraft.trim();
    setReplyDraft('');
    setSendingReply(true);
    setSessionsError('');
    try {
      const res = await sendEmpresaReply(authToken, selectedSession.sessionId, text);
      setSessions((prev) => {
        const rest = prev.filter((s) => s.sessionId !== res.session.sessionId);
        return [res.session, ...rest];
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      setReplyDraft(text);
      setSessionsError(err instanceof Error ? err.message : 'No se pudo enviar la respuesta.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleToggleChatStatus = async () => {
    if (!authToken || !selectedSession || updatingStatus) return;
    setUpdatingStatus(true);
    setSessionsError('');
    try {
      const nextStatus = selectedSession.status === 'OPEN' ? 'CLOSED' : 'OPEN';
      const res = await updateEmpresaSessionStatus(
        authToken,
        selectedSession.sessionId,
        nextStatus
      );
      setSessions((prev) =>
        prev.map((s) => (s.sessionId === res.session.sessionId ? res.session : s))
      );
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : 'No se pudo actualizar el estado.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteChat = async (sessionId: string) => {
    if (!authToken) return;
    setDeleting(true);
    setSessionsError('');
    try {
      await deleteEmpresaSession(authToken, sessionId);
      setSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
      setConfirmDeleteId(null);
      if (selectedSessionId === sessionId) {
        setSelectedSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : 'No se pudo eliminar el chat.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateTestChat = async () => {
    if (creatingTestChat) return;
    setCreatingTestChat(true);
    setSessionsError('');
    try {
      const testNumber = sessions.filter((s) => s.topic === 'Chat de prueba').length + 1;
      const created = await createPublicChatSession({
        visitorName: `Usuario de prueba #${testNumber}`,
        topic: 'Chat de prueba',
        firstMessage:
          'Hola, este es un chat de prueba creado desde administración para verificar la atención en vivo.',
      });
      setFilterMode('ALL');
      setSearchTerm('');
      setSessions((prev) => {
        const rest = prev.filter((s) => s.sessionId !== created.session.sessionId);
        return [created.session, ...rest];
      });
      setSelectedSessionId(created.session.sessionId);
      setMessages(created.messages);
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : 'No se pudo crear el chat de prueba.'
      );
    } finally {
      setCreatingTestChat(false);
    }
  };

  const handleSimulateVisitorMessage = async () => {
    if (!selectedSession || simulatingVisitor || selectedSession.status === 'CLOSED') return;
    setSimulatingVisitor(true);
    setSessionsError('');
    const sampleReplies = [
      'Gracias por responder. ¿Podrían indicarme los requisitos de inscripción?',
      'Perfecto, ¿cuál es el horario de atención y el valor del programa?',
      '¡Excelente atención! Muchas gracias por la información.',
    ];
    const visitorMsgCount = messages.filter((m) => m.sender === 'visitor').length;
    const text = sampleReplies[visitorMsgCount % sampleReplies.length];
    try {
      const res = await sendPublicVisitorMessage(selectedSession.sessionId, {
        visitorName: selectedSession.visitorName,
        text,
      });
      setSessions((prev) => {
        const rest = prev.filter((s) => s.sessionId !== res.session.sessionId);
        return [res.session, ...rest];
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : 'No se pudo simular el mensaje del visitante.'
      );
    } finally {
      setSimulatingVisitor(false);
    }
  };

  if (!isOpen) return null;

  const allSidebarItems: Array<{
    id: EmpresaPanelId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    allowed: boolean;
    badge?: number;
  }> = currentUser
    ? [
        {
          id: 'linea',
          label: 'Línea',
          icon: Radio,
          allowed: currentUser.isOwner || currentUser.permLinea,
        },
        {
          id: 'chat',
          label: 'Chat',
          icon: MessageSquare,
          allowed: currentUser.isOwner || currentUser.permChat,
          badge: totalUnread > 0 ? totalUnread : undefined,
        },
        {
          id: 'flujos',
          label: 'Flujos de Chats',
          icon: GitBranch,
          allowed: currentUser.isOwner || currentUser.permFlujos,
        },
        {
          id: 'configuracion',
          label: 'Configuración',
          icon: Settings,
          allowed: currentUser.isOwner || currentUser.permConfig,
        },
      ]
    : [];
  const sidebarItems = allSidebarItems.filter((item) => item.allowed);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Modo Empresa — La Fundación ULEP"
      className="fixed inset-0 z-[110] w-screen h-screen bg-slate-50 flex flex-col overflow-hidden"
    >
      {authChecking ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-brand-dark bg-white">
          <Loader2 className="w-7 h-7 animate-spin text-brand" />
          <p className="text-[14.5px] font-semibold">Cargando Modo Empresa...</p>
        </div>
      ) : !currentUser || !authToken ? (
        /* FULL-SCREEN USERNAME & PASSWORD AUTHENTICATION VIEW */
        <div className="flex-1 flex flex-col lg:flex-row w-full h-full overflow-y-auto bg-white">
          {/* Left Institutional Brand Panel */}
          <div className="lg:w-[44%] bg-brand-dark text-white p-7 sm:p-12 flex flex-col justify-between shrink-0">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Building2 className="w-5 h-5 text-accent" />
                </span>
                <div>
                  <p className="font-display text-[17px] font-bold tracking-tight text-white">
                    Modo Empresa
                  </p>
                  <p className="text-[12px] text-white/70">La Fundación ULEP</p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="lg:hidden inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 px-3 py-2 text-[12.5px] font-semibold text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Salir</span>
              </button>
            </div>

            <div className="my-10 lg:my-0 space-y-4 max-w-md">
              <h1 className="font-display text-[26px] sm:text-[32px] font-extrabold leading-tight tracking-tight text-white">
                Centro de atención, flujos y control en línea
              </h1>
              <p className="text-[14.5px] text-white/80 leading-relaxed">
                Administra la disponibilidad del chat público, el redireccionamiento automático a WhatsApp, las conversaciones en vivo, los flujos interactivos y los permisos de tu equipo.
              </p>
            </div>

            <p className="text-[12px] text-white/55 hidden lg:block">
              Acceso protegido con usuario y contraseña · La Fundación ULEP
            </p>
          </div>

          {/* Right Form Area */}
          <div className="flex-1 flex flex-col justify-center items-center p-6 sm:p-10 relative bg-slate-50/50">
            <button
              type="button"
              onClick={onClose}
              className="hidden lg:inline-flex items-center gap-2 absolute top-6 right-6 rounded-xl border border-border-subtle bg-white hover:bg-slate-50 px-3.5 py-2 text-[13px] font-semibold text-brand-dark transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Volver al sitio</span>
            </button>

            <form
              onSubmit={handleAuthSubmit}
              className="w-full max-w-md bg-white rounded-2xl border border-border-subtle p-6 sm:p-8 shadow-lg space-y-5"
            >
              <div className="space-y-1.5">
                <h2 className="font-display text-[22px] font-bold text-brand-dark tracking-tight">
                  {configured ? 'Iniciar sesión' : 'Configurar cuenta principal'}
                </h2>
                <p className="text-[13.5px] text-ink-muted leading-relaxed">
                  {configured
                    ? 'Ingresa tu usuario y contraseña autorizados para entrar a Modo Empresa.'
                    : 'Crea por única vez el usuario y contraseña principal de Modo Empresa.'}
                </p>
              </div>

              {authError && (
                <div className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 text-[13px] text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              {!configured && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="empresa-setup-name"
                    className="block text-[12.5px] font-semibold text-brand-dark"
                  >
                    Nombre del administrador
                  </label>
                  <input
                    id="empresa-setup-name"
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    maxLength={100}
                    placeholder="Ej. Coordinación ULEP"
                    required
                    className="w-full rounded-xl border border-border-subtle bg-white px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="empresa-login-user"
                  className="block text-[12.5px] font-semibold text-brand-dark"
                >
                  Usuario
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="empresa-login-user"
                    type="text"
                    autoComplete="username"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    maxLength={50}
                    placeholder="Ej. admin.ulep"
                    required
                    className="w-full rounded-xl border border-border-subtle bg-white pl-10 pr-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="empresa-login-pass"
                  className="block text-[12.5px] font-semibold text-brand-dark"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="empresa-login-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={configured ? 'current-password' : 'new-password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    maxLength={128}
                    placeholder="••••••••"
                    required
                    className="w-full rounded-xl border border-border-subtle bg-white pl-10 pr-10 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-brand-dark cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {!configured && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="empresa-setup-pass2"
                    className="block text-[12.5px] font-semibold text-brand-dark"
                  >
                    Confirmar contraseña
                  </label>
                  <input
                    id="empresa-setup-pass2"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    maxLength={128}
                    placeholder="Repite la contraseña"
                    required
                    className="w-full rounded-xl border border-border-subtle bg-white px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-dark hover:bg-brand disabled:opacity-60 text-white font-semibold text-[14.5px] py-3 px-5 transition-colors cursor-pointer"
              >
                {authSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verificando...</span>
                  </>
                ) : (
                  <span>
                    {configured ? 'Ingresar a Modo Empresa' : 'Guardar acceso e ingresar'}
                  </span>
                )}
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* FULL-SCREEN AUTHENTICATED MODO EMPRESA WORKSPACE */
        <div className="flex-1 flex w-full h-full min-h-0 overflow-hidden">
          {/* Mobile Sidebar Backdrop */}
          {mobileNavOpen && (
            <div
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 z-20 bg-brand-dark/50 lg:hidden"
            />
          )}

          {/* Left Navigation Sidebar (auto-collapses to icon-only rail on section click) */}
          <aside
            className={`${
              mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
            } fixed lg:static inset-y-0 left-0 z-30 ${
              sidebarCollapsed ? 'w-[74px]' : 'w-[252px]'
            } shrink-0 bg-brand-dark text-white flex flex-col transition-all duration-200 ease-out lg:translate-x-0`}
          >
            {/* Brand Header + Expand/Collapse Toggle */}
            <div
              className={`${
                sidebarCollapsed ? 'px-3 justify-center' : 'px-4 justify-between'
              } py-4 border-b border-white/10 flex items-center gap-2 shrink-0`}
            >
              {!sidebarCollapsed && (
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-accent" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-[15px] font-bold text-white leading-tight truncate">
                      Modo Empresa
                    </p>
                    <p className="text-[11.5px] text-white/65 truncate">La Fundación ULEP</p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                title={sidebarCollapsed ? 'Expandir menú' : 'Contraer a solo iconos'}
                aria-label={sidebarCollapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
                className="hidden lg:flex w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 items-center justify-center text-white shrink-0 transition-colors cursor-pointer"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4 text-accent" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Cerrar menú lateral"
                className="lg:hidden w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Line status indicator */}
            <div className={`${sidebarCollapsed ? 'px-3' : 'px-4'} pt-4 pb-2 shrink-0`}>
              <div
                title={lineConfig.isChatOnline ? 'Chat público activo' : 'Redirigiendo a WhatsApp'}
                className={`rounded-xl ${
                  sidebarCollapsed ? 'py-2.5 justify-center' : 'px-3.5 py-2.5 justify-between'
                } border text-[12px] font-semibold flex items-center gap-2 ${
                  lineConfig.isChatOnline
                    ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                }`}
              >
                {!sidebarCollapsed && (
                  <span className="truncate">
                    {lineConfig.isChatOnline ? 'Chat público activo' : 'Redirigiendo a WhatsApp'}
                  </span>
                )}
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    lineConfig.isChatOnline ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </div>
            </div>

            {/* 4 Panels Navigation */}
            <nav
              aria-label="Paneles de Modo Empresa"
              className={`flex-1 ${sidebarCollapsed ? 'px-2.5' : 'px-3'} py-3 space-y-1.5 overflow-y-auto`}
            >
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePanel === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => {
                      setActivePanel(item.id);
                      setSidebarCollapsed(true);
                      setMobileNavOpen(false);
                    }}
                    className={`relative w-full flex items-center ${
                      sidebarCollapsed
                        ? 'justify-center p-3'
                        : 'justify-between gap-3 px-3.5 py-2.5'
                    } rounded-xl text-[14px] font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-brand text-white shadow-sm'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex items-center ${
                        sidebarCollapsed ? 'justify-center' : 'gap-3 min-w-0'
                      }`}
                    >
                      <Icon
                        className={`${
                          sidebarCollapsed ? 'w-5 h-5' : 'w-4 h-4'
                        } shrink-0 ${isActive ? 'text-accent' : 'text-white/75'}`}
                      />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {item.badge !== undefined &&
                      (sidebarCollapsed ? (
                        <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-brand-dark text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                          {item.badge > 9 ? '9+' : item.badge}
                        </span>
                      ) : (
                        <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-accent text-brand-dark text-[11px] font-extrabold flex items-center justify-center tabular-nums">
                          {item.badge}
                        </span>
                      ))}
                  </button>
                );
              })}
            </nav>

            {/* Bottom Account & Exit Controls */}
            <div className={`${sidebarCollapsed ? 'p-2.5' : 'p-4'} border-t border-white/10 space-y-2.5 shrink-0`}>
              {!sidebarCollapsed && (
                <div className="px-1">
                  <p className="text-[13px] font-bold text-white truncate">
                    {currentUser.displayName}
                  </p>
                  <p className="text-[11.5px] text-white/65 truncate">@{currentUser.username}</p>
                </div>
              )}
              <div className={sidebarCollapsed ? 'flex flex-col gap-2' : 'grid grid-cols-2 gap-2'}>
                <button
                  type="button"
                  onClick={onClose}
                  title="Volver al sitio"
                  aria-label="Volver al sitio"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[12px] font-semibold py-2.5 px-2.5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span>Salir</span>}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-red-500/80 text-white text-[12px] font-semibold py-2.5 px-2.5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span>Cerrar</span>}
                </button>
              </div>
            </div>
          </aside>

          {/* Main Workspace Container */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            {/* Mobile Top Header */}
            <div className="lg:hidden bg-brand-dark text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Abrir paneles"
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-display text-[15px] font-bold truncate">
                {activePanel === 'linea'
                  ? 'Línea'
                  : activePanel === 'chat'
                    ? 'Chat'
                    : activePanel === 'flujos'
                      ? 'Flujos de Chats'
                      : 'Configuración'}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Volver al sitio"
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* PANEL 1: LÍNEA */}
            {activePanel === 'linea' && (
              <div className="flex-1 flex flex-col min-h-0 overflow-y-auto bg-slate-50">
                <div className="px-5 sm:px-7 py-4 bg-white border-b border-border-subtle shrink-0">
                  <h1 className="font-display text-[19px] sm:text-[21px] font-bold text-brand-dark tracking-tight">
                    Línea de Atención
                  </h1>
                  <p className="text-[13px] text-ink-muted">
                    Activa el chat en vivo para los visitantes del sitio o desactívalo para mostrar automáticamente el botón de WhatsApp.
                  </p>
                </div>

                {lineFeedback && (
                  <div
                    className={`px-5 sm:px-7 py-2.5 text-[13px] font-medium flex items-center gap-2 border-b shrink-0 ${
                      lineFeedback.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {lineFeedback.type === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{lineFeedback.text}</span>
                  </div>
                )}

                <div className="p-5 sm:p-7 max-w-5xl w-full mx-auto space-y-6">
                  {/* Live Toggle Hero Card */}
                  <div className="bg-white rounded-2xl border border-border-subtle p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="space-y-2 max-w-xl">
                      <div className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider text-brand">
                        <Radio className="w-4 h-4" />
                        <span>Estado actual del botón flotante</span>
                      </div>
                      <h2 className="font-display text-[20px] font-bold text-brand-dark">
                        {lineConfig.isChatOnline
                          ? 'Chat en línea ACTIVADO para el público'
                          : 'Chat INACTIVO — Mostrando icono de WhatsApp'}
                      </h2>
                      <p className="text-[13.5px] text-ink-muted leading-relaxed">
                        {lineConfig.isChatOnline
                          ? 'Las personas que visiten el sitio verán el botón azul de chat en línea y podrán interactuar con tus flujos y asesores.'
                          : 'Cuando el chat está inactivo, el botón flotante se convierte en un icono verde de WhatsApp que redirige al número configurado abajo.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        disabled={lineSaving}
                        onClick={() => void handleSaveLineConfig(!lineConfig.isChatOnline)}
                        className={`inline-flex items-center justify-center gap-2.5 rounded-2xl px-6 py-3.5 text-[14.5px] font-bold transition-colors cursor-pointer shadow-sm ${
                          lineConfig.isChatOnline
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-brand-dark hover:bg-brand text-white'
                        }`}
                      >
                        {lineSaving ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : lineConfig.isChatOnline ? (
                          <MessageCircle className="w-5 h-5" />
                        ) : (
                          <Phone className="w-5 h-5 text-accent" />
                        )}
                        <span>
                          {lineConfig.isChatOnline
                            ? 'Desactivar (Cambiar a WhatsApp)'
                            : 'Activar Chat Público'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Live KPIs */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white rounded-2xl border border-border-subtle p-4 shadow-2xs">
                      <p className="text-[12px] font-semibold text-ink-muted">Conversaciones abiertas</p>
                      <p className="font-display text-[26px] font-extrabold text-brand-dark mt-1 tabular-nums">
                        {openCount || lineStats.openSessions}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-border-subtle p-4 shadow-2xs">
                      <p className="text-[12px] font-semibold text-ink-muted">Mensajes sin leer</p>
                      <p className="font-display text-[26px] font-extrabold text-brand mt-1 tabular-nums">
                        {totalUnread || lineStats.totalUnread}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-border-subtle p-4 shadow-2xs">
                      <p className="text-[12px] font-semibold text-ink-muted">Total histórico de chats</p>
                      <p className="font-display text-[26px] font-extrabold text-brand-dark mt-1 tabular-nums">
                        {sessions.length || lineStats.totalSessions}
                      </p>
                    </div>
                  </div>

                  {/* WhatsApp & Welcome Settings Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveLineConfig();
                    }}
                    className="bg-white rounded-2xl border border-border-subtle p-6 space-y-5 shadow-2xs"
                  >
                    <div>
                      <h3 className="font-display text-[16px] font-bold text-brand-dark">
                        Configuración de WhatsApp de respaldo y encabezado del chat
                      </h3>
                      <p className="text-[12.5px] text-ink-muted mt-0.5">
                        Este número y mensaje se usan cuando la línea está inactiva o cuando un flujo redirige a WhatsApp.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-[12.5px] font-semibold text-brand-dark">
                          Número de WhatsApp (con código de país, solo dígitos)
                        </label>
                        <input
                          type="text"
                          value={lineConfig.whatsappPhone}
                          onChange={(e) =>
                            setLineConfig((prev) => ({
                              ...prev,
                              whatsappPhone: e.target.value.replace(/\D+/g, '').slice(0, 15),
                            }))
                          }
                          placeholder="573169008561"
                          required
                          className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-brand"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[12.5px] font-semibold text-brand-dark">
                          Título visible en la ventana del chat
                        </label>
                        <input
                          type="text"
                          value={lineConfig.welcomeTitle}
                          onChange={(e) =>
                            setLineConfig((prev) => ({ ...prev, welcomeTitle: e.target.value }))
                          }
                          maxLength={60}
                          className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-[12.5px] font-semibold text-brand-dark">
                          Subtítulo de la ventana del chat
                        </label>
                        <input
                          type="text"
                          value={lineConfig.welcomeSubtitle}
                          onChange={(e) =>
                            setLineConfig((prev) => ({
                              ...prev,
                              welcomeSubtitle: e.target.value,
                            }))
                          }
                          maxLength={80}
                          className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[12.5px] font-semibold text-brand-dark">
                          Enlace directo generado
                        </label>
                        <a
                          href={buildWhatsappRedirectUrl(
                            lineConfig.whatsappPhone,
                            lineConfig.whatsappMessage
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block w-full truncate rounded-xl border border-border-subtle bg-slate-50 px-3.5 py-2.5 text-[13px] text-brand hover:underline"
                        >
                          {buildWhatsappRedirectUrl(
                            lineConfig.whatsappPhone,
                            lineConfig.whatsappMessage
                          )}
                        </a>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[12.5px] font-semibold text-brand-dark">
                        Mensaje predeterminado al redirigir a WhatsApp
                      </label>
                      <textarea
                        rows={2}
                        value={lineConfig.whatsappMessage}
                        onChange={(e) =>
                          setLineConfig((prev) => ({
                            ...prev,
                            whatsappMessage: e.target.value,
                          }))
                        }
                        maxLength={300}
                        className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink resize-none focus:outline-none focus:ring-2 focus:ring-brand"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={lineSaving}
                        className="inline-flex items-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-semibold text-[14px] px-5 py-2.5 transition-colors cursor-pointer"
                      >
                        {lineSaving ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>Guardar configuración</span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* PANEL 2: CHAT */}
            {activePanel === 'chat' && (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
                {sessionsError && (
                  <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-[12.5px] text-red-700 flex items-center gap-2 shrink-0">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{sessionsError}</span>
                  </div>
                )}

                <div className="flex-1 flex min-h-0 overflow-hidden">
                  {/* Conversation List Column */}
                  <div
                    className={`${
                      selectedSessionId ? 'hidden md:flex' : 'flex'
                    } w-full md:w-[330px] lg:w-[360px] shrink-0 flex-col border-r border-border-subtle bg-slate-50/70 min-h-0`}
                  >
                    <div className="p-3.5 space-y-2.5 border-b border-border-subtle bg-white shrink-0">
                      <div className="relative">
                        <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          placeholder="Buscar visitante, tema o mensaje..."
                          className="w-full rounded-xl border border-border-subtle bg-slate-50 pl-9 pr-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand focus:bg-white"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'ALL', label: `Todos (${sessions.length})` },
                            { id: 'OPEN', label: `Abiertos (${openCount})` },
                            { id: 'CLOSED', label: `Cerrados (${closedCount})` },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setFilterMode(tab.id)}
                            className={`py-1.5 px-2 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                              filterMode === tab.id
                                ? 'bg-brand text-white'
                                : 'bg-slate-100 text-ink-muted hover:bg-slate-200/70 hover:text-brand-dark'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={creatingTestChat}
                        onClick={() => void handleCreateTestChat()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-brand/25 bg-sky-50/80 hover:bg-sky-100/80 disabled:opacity-60 text-brand-dark text-[12.5px] font-semibold py-2 px-3 transition-colors cursor-pointer"
                      >
                        {creatingTestChat ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand" />
                        ) : (
                          <FlaskConical className="w-3.5 h-3.5 text-brand" />
                        )}
                        <span>{creatingTestChat ? 'Creando chat de prueba...' : 'Crear chat de prueba'}</span>
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto divide-y divide-border-subtle/70">
                      {filteredSessions.length === 0 ? (
                        <div className="px-6 py-12 text-center space-y-2.5">
                          <MessageSquare className="w-8 h-8 text-ink-muted/40 mx-auto" />
                          <p className="text-[13.5px] font-semibold text-brand-dark">
                            Sin conversaciones
                          </p>
                          <p className="text-[12.5px] text-ink-muted">
                            Cada persona que se conecte al chat público aparecerá aquí en vivo.
                          </p>
                          <button
                            type="button"
                            disabled={creatingTestChat}
                            onClick={() => void handleCreateTestChat()}
                            className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[12.5px] font-semibold px-3.5 py-2 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Iniciar chat de prueba</span>
                          </button>
                        </div>
                      ) : (
                        filteredSessions.map((session) => {
                          const isSelected = session.sessionId === selectedSessionId;
                          return (
                            <button
                              key={session.sessionId}
                              type="button"
                              onClick={() => {
                                setSelectedSessionId(session.sessionId);
                                setConfirmDeleteId(null);
                              }}
                              className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50/90 border-l-[3px] border-l-brand'
                                  : 'bg-white hover:bg-slate-50 border-l-[3px] border-l-transparent'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2 mb-1">
                                <span className="font-semibold text-[14px] text-brand-dark truncate">
                                  {session.visitorName}
                                </span>
                                <span className="text-[11px] text-ink-muted shrink-0 tabular-nums">
                                  {formatDateTimeShort(session.updatedAt)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <span className="text-[11.5px] font-medium text-brand truncate">
                                  {session.topic}
                                </span>
                                <span
                                  className={`text-[10.5px] font-bold uppercase shrink-0 ${
                                    session.status === 'OPEN'
                                      ? 'text-emerald-700'
                                      : 'text-ink-muted'
                                  }`}
                                >
                                  {session.status === 'OPEN' ? 'Abierto' : 'Cerrado'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-[12.5px] text-ink-muted truncate">
                                  {session.lastMessageSender === 'company' ? 'Tú: ' : ''}
                                  {session.lastMessageText || 'Sin mensajes'}
                                </p>
                                {session.unreadByCompany > 0 && (
                                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-brand text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                    {session.unreadByCompany}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Active Chat Thread */}
                  <div
                    className={`${
                      selectedSessionId ? 'flex' : 'hidden md:flex'
                    } flex-1 flex-col bg-white min-w-0 min-h-0`}
                  >
                    {!selectedSession ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12 space-y-3 bg-slate-50/40">
                        <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-brand/15 flex items-center justify-center text-brand">
                          <MessageSquare className="w-6 h-6" />
                        </div>
                        <h2 className="font-display text-[17px] font-bold text-brand-dark">
                          Selecciona una conversación
                        </h2>
                        <p className="text-[13.5px] text-ink-muted max-w-sm leading-relaxed">
                          Elige un chat de la columna izquierda para leer los mensajes del visitante y responder en tiempo real, o crea un chat de prueba.
                        </p>
                        <button
                          type="button"
                          disabled={creatingTestChat}
                          onClick={() => void handleCreateTestChat()}
                          className="inline-flex items-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13px] font-semibold px-4 py-2.5 transition-colors cursor-pointer"
                        >
                          {creatingTestChat ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <FlaskConical className="w-4 h-4" />
                          )}
                          <span>Abrir chat de prueba</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="px-4 sm:px-6 py-3.5 border-b border-border-subtle bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedSessionId(null)}
                              aria-label="Volver a la lista"
                              className="md:hidden w-8 h-8 rounded-lg border border-border-subtle flex items-center justify-center text-brand-dark cursor-pointer shrink-0"
                            >
                              <ArrowLeft className="w-4 h-4" />
                            </button>
                            <div className="min-w-0">
                              <h2 className="font-display text-[15.5px] font-bold text-brand-dark truncate">
                                {selectedSession.visitorName}
                              </h2>
                              <p className="text-[12px] text-ink-muted truncate">
                                {selectedSession.topic} · Iniciado{' '}
                                {formatDateTimeShort(selectedSession.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {selectedSession.topic === 'Chat de prueba' &&
                              selectedSession.status === 'OPEN' && (
                                <button
                                  type="button"
                                  disabled={simulatingVisitor}
                                  onClick={() => void handleSimulateVisitorMessage()}
                                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold border border-brand/25 bg-sky-50 text-brand-dark hover:bg-sky-100 disabled:opacity-60 transition-colors cursor-pointer"
                                >
                                  {simulatingVisitor ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-brand" />
                                  ) : (
                                    <FlaskConical className="w-3.5 h-3.5 text-brand" />
                                  )}
                                  <span>Simular visitante</span>
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() => void handleToggleChatStatus()}
                              disabled={updatingStatus}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold border transition-colors cursor-pointer ${
                                selectedSession.status === 'OPEN'
                                  ? 'border-border-subtle bg-white text-brand-dark hover:bg-slate-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {updatingStatus ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : selectedSession.status === 'OPEN' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {selectedSession.status === 'OPEN' ? 'Cerrar chat' : 'Reabrir chat'}
                              </span>
                            </button>

                            {confirmDeleteId === selectedSession.sessionId ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => void handleDeleteChat(selectedSession.sessionId)}
                                  className="rounded-xl bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold px-2.5 py-1.5 cursor-pointer"
                                >
                                  {deleting ? 'Eliminando...' : 'Confirmar'}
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
                                onClick={() => setConfirmDeleteId(selectedSession.sessionId)}
                                aria-label="Eliminar conversación"
                                className="w-8 h-8 rounded-xl border border-border-subtle text-ink-muted hover:text-red-600 hover:border-red-200 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3 bg-slate-50/50">
                          {messages.map((msg) => {
                            if (msg.sender === 'bot') {
                              return (
                                <div key={msg.id} className="text-center px-3">
                                  <span className="inline-block rounded-lg bg-slate-200/80 text-ink-muted text-[12px] px-3 py-1">
                                    {msg.text}
                                  </span>
                                </div>
                              );
                            }
                            const isCompany = msg.sender === 'company';
                            return (
                              <div
                                key={msg.id}
                                className={`flex flex-col ${isCompany ? 'items-end' : 'items-start'}`}
                              >
                                <div
                                  className={`max-w-[82%] sm:max-w-[72%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap break-words ${
                                    isCompany
                                      ? 'bg-brand-dark text-white rounded-br-sm'
                                      : 'bg-white border border-border-subtle text-ink rounded-bl-sm shadow-2xs'
                                  }`}
                                >
                                  <p
                                    className={`text-[11px] font-bold mb-0.5 ${
                                      isCompany ? 'text-accent' : 'text-brand'
                                    }`}
                                  >
                                    {msg.senderName}
                                  </p>
                                  <p>{msg.text}</p>
                                </div>
                                <span className="mt-1 px-1 text-[11px] text-ink-muted tabular-nums">
                                  {formatDateTimeShort(msg.createdAt)}
                                </span>
                              </div>
                            );
                          })}
                          <div ref={messagesEndRef} />
                        </div>

                        <form
                          onSubmit={handleSendReply}
                          className="p-3.5 sm:p-4 bg-white border-t border-border-subtle flex items-end gap-2.5 shrink-0"
                        >
                          <textarea
                            rows={2}
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSendReply();
                              }
                            }}
                            maxLength={1000}
                            placeholder="Escribe tu respuesta como La Fundación ULEP..."
                            className="flex-1 rounded-xl border border-border-subtle bg-slate-50 px-3.5 py-2.5 text-[14px] text-ink resize-none focus:outline-none focus:ring-2 focus:ring-brand focus:bg-white"
                          />
                          <button
                            type="submit"
                            disabled={sendingReply || !replyDraft.trim()}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-45 text-white font-semibold text-[14px] px-4 py-3 transition-colors shrink-0 cursor-pointer"
                          >
                            {sendingReply ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Send className="w-4 h-4" />
                            )}
                            <span className="hidden sm:inline">Enviar</span>
                          </button>
                        </form>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* PANEL 3: FLUJOS DE CHATS */}
            {activePanel === 'flujos' && <EmpresaFlowBuilderPanel token={authToken} />}

            {/* PANEL 4: CONFIGURACIÓN */}
            {activePanel === 'configuracion' && (
              <EmpresaConfigUsersPanel token={authToken} currentUser={currentUser} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
