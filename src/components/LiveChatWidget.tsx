import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Headphones,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  Smile,
  X,
} from 'lucide-react';
import {
  buildWhatsappRedirectUrl,
  createPublicChatEventSource,
  createPublicChatSession,
  fetchPublicChatConfig,
  fetchPublicChatSession,
  loadStoredVisitorSession,
  markPublicSessionRead,
  saveStoredVisitorSession,
  sendPublicVisitorMessage,
  type StoredVisitorSession,
} from '../security/empresaChatApi';
import { withBase } from '../security/paths';
import { getMediaData } from '../security/vault';
import {
  DEFAULT_CHAT_FLOW,
  type ChatFlowOption,
  type EmpresaChatMessageDTO,
  type EmpresaChatSessionDTO,
  type PublicChatConfig,
} from '../types/empresaChat';

const DEFAULT_PUBLIC_CONFIG: PublicChatConfig = {
  isChatOnline: true,
  whatsappPhone: '573169008561',
  whatsappMessage: 'Hola Fundación ULEP, me gustaría recibir información.',
  welcomeTitle: 'Atención en línea',
  welcomeSubtitle: 'Fundación ULEP',
  flowEnabled: true,
  flow: DEFAULT_CHAT_FLOW,
  updatedAt: '',
};

const CHAT_TOPICS = [
  'Información general',
  'Cursos y formación',
  'Pagos y trámites',
  'Convenios para empresas',
  'Donaciones y becas',
];

const QUICK_EMOJIS = ['😊', '👋', '👍', '🙏', '✅', '📄', '❤️', '🤝', '🎓', '💬'];

interface FlowTranscriptItem {
  id: string;
  sender: 'bot' | 'visitor';
  text: string;
  createdAt: string;
}

interface PendingOutgoingMessage {
  tempId: string;
  text: string;
  createdAt: string;
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateDivider(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Hoy';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return 'Hoy';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return 'Ayer';

  return date.toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'short',
  });
}

function getDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'today';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'UL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function areMessagesGrouped(
  a: { sender: string; senderName?: string; createdAt: string },
  b: { sender: string; senderName?: string; createdAt: string }
): boolean {
  if (a.sender !== b.sender) return false;
  if (a.sender === 'company' && a.senderName !== b.senderName) return false;
  const timeA = new Date(a.createdAt).getTime();
  const timeB = new Date(b.createdAt).getTime();
  if (Number.isNaN(timeA) || Number.isNaN(timeB)) return true;
  return Math.abs(timeB - timeA) <= 3 * 60 * 1000;
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M16.002 3.2c-7.058 0-12.8 5.742-12.8 12.8 0 2.255.59 4.455 1.71 6.395L3.1 28.9l6.678-1.752a12.75 12.75 0 0 0 6.224 1.622h.005c7.057 0 12.798-5.742 12.798-12.8 0-3.42-1.332-6.635-3.75-9.052A12.715 12.715 0 0 0 16.002 3.2Zm0 23.404h-.004a10.61 10.61 0 0 1-5.412-1.482l-.388-.23-3.963 1.04 1.058-3.864-.252-.4a10.585 10.585 0 0 1-1.626-5.666c0-5.85 4.76-10.61 10.613-10.61 2.834 0 5.498 1.105 7.5 3.11a10.54 10.54 0 0 1 3.104 7.503c0 5.85-4.76 10.6-10.63 10.6Zm5.82-7.947c-.318-.16-1.886-.93-2.178-1.037-.292-.106-.505-.16-.718.16-.212.318-.824 1.036-1.01 1.249-.186.212-.372.239-.691.08-.319-.16-1.346-.496-2.564-1.582-.948-.845-1.588-1.89-1.774-2.208-.186-.319-.02-.491.14-.65.143-.142.318-.372.478-.558.16-.186.213-.319.319-.531.106-.213.053-.399-.027-.558-.08-.16-.718-1.73-.984-2.369-.259-.622-.523-.538-.718-.548l-.611-.011c-.213 0-.558.08-.85.399-.293.318-1.117 1.091-1.117 2.661s1.143 3.087 1.303 3.3c.16.212 2.25 3.435 5.45 4.817.761.329 1.355.525 1.818.672.764.243 1.46.208 2.01.126.613-.092 1.886-.771 2.152-1.516.266-.744.266-1.383.186-1.516-.08-.133-.292-.213-.611-.372Z" />
    </svg>
  );
}

function OrgAvatar({
  logoSrc,
  logoFailed,
  onLogoError,
  size = 'sm',
}: {
  logoSrc: string;
  logoFailed: boolean;
  onLogoError: () => void;
  size?: 'sm' | 'md';
}) {
  const dims = size === 'md' ? 'w-11 h-11 p-0.5' : 'w-7 h-7 p-0.5';
  const textSize = size === 'md' ? 'text-[12px]' : 'text-[10px]';
  return (
    <div
      className={`${dims} rounded-full bg-white border border-slate-200/90 shadow-xs flex items-center justify-center shrink-0 overflow-hidden`}
    >
      {!logoFailed ? (
        <img
          src={logoSrc}
          alt="Fundación ULEP"
          referrerPolicy="no-referrer"
          onError={onLogoError}
          className="w-full h-full object-contain scale-[1.16]"
        />
      ) : (
        <span className={`${textSize} font-extrabold text-brand-dark tracking-tight`}>
          UL
        </span>
      )}
    </div>
  );
}

function DateSeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-1.5 select-none">
      <span className="h-px flex-1 max-w-[56px] bg-slate-300/70" aria-hidden="true" />
      <span className="text-[11px] font-medium text-slate-500 tracking-tight">
        {label}
      </span>
      <span className="h-px flex-1 max-w-[56px] bg-slate-300/70" aria-hidden="true" />
    </div>
  );
}

function TypingIndicatorBubble({
  logoSrc,
  logoFailed,
  onLogoError,
}: {
  logoSrc: string;
  logoFailed: boolean;
  onLogoError: () => void;
}) {
  return (
    <div className="flex items-end gap-2 chat-msg-in" aria-live="polite" aria-label="Escribiendo respuesta">
      <OrgAvatar
        logoSrc={logoSrc}
        logoFailed={logoFailed}
        onLogoError={onLogoError}
        size="sm"
      />
      <div className="rounded-[18px] rounded-bl-[4px] bg-white border border-slate-200/80 px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.06)] inline-flex items-center gap-1.5">
        <span
          className="w-1.5 h-1.5 rounded-full bg-slate-400 chat-typing-dot"
          style={{ animationDelay: '0ms' }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full bg-slate-400 chat-typing-dot"
          style={{ animationDelay: '160ms' }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full bg-slate-400 chat-typing-dot"
          style={{ animationDelay: '320ms' }}
        />
      </div>
    </div>
  );
}

export default function LiveChatWidget() {
  const media = useMemo(() => getMediaData(), []);
  const logoSrc = useMemo(() => withBase(media.logoPrimary), [media.logoPrimary]);
  const [logoFailed, setLogoFailed] = useState(false);

  const [config, setConfig] = useState<PublicChatConfig>(DEFAULT_PUBLIC_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);

  const [isOpen, setIsOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('ulep_live_chat_open_v1') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (isOpen) {
        window.sessionStorage.setItem('ulep_live_chat_open_v1', '1');
      } else {
        window.sessionStorage.removeItem('ulep_live_chat_open_v1');
      }
    } catch {
      // Ignore storage errors
    }
  }, [isOpen]);

  const [storedSession, setStoredSession] = useState<StoredVisitorSession | null>(() =>
    loadStoredVisitorSession()
  );
  const [liveSession, setLiveSession] = useState<EmpresaChatSessionDTO | null>(null);
  const [messages, setMessages] = useState<EmpresaChatMessageDTO[]>([]);
  const [pendingOutgoing, setPendingOutgoing] = useState<PendingOutgoingMessage | null>(null);

  // Flow navigation before handoff
  const [flowNodeId, setFlowNodeId] = useState<string>(DEFAULT_CHAT_FLOW.startNodeId);
  const [flowHistory, setFlowHistory] = useState<FlowTranscriptItem[]>([]);
  const [isBotTyping, setIsBotTyping] = useState(false);
  const [showHandoffForm, setShowHandoffForm] = useState(false);
  const [flowQuickDraft, setFlowQuickDraft] = useState('');

  // Start form state
  const [visitorName, setVisitorName] = useState('');
  const [topic, setTopic] = useState(CHAT_TOPICS[0]);
  const [firstMessage, setFirstMessage] = useState('');

  // Active composer state
  const [draftMessage, setDraftMessage] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const liveInputRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const activeSessionId = storedSession?.sessionId ?? null;

  const clearTypingTimer = useCallback(() => {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTypingTimer();
    };
  }, [clearTypingTimer]);

  // Load initial public config (line status, WhatsApp fallback, published flow)
  useEffect(() => {
    let active = true;
    void fetchPublicChatConfig()
      .then((loaded) => {
        if (!active) return;
        setConfig(loaded);
        setFlowNodeId(loaded.flow.startNodeId);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (active) setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load existing visitor session & messages if stored
  useEffect(() => {
    if (!activeSessionId) {
      setLiveSession(null);
      setMessages([]);
      return;
    }

    let active = true;
    void fetchPublicChatSession(activeSessionId)
      .then((data) => {
        if (!active) return;
        setLiveSession(data.session);
        setMessages(data.messages);
      })
      .catch(() => {
        if (!active) return;
        saveStoredVisitorSession(null);
        setStoredSession(null);
        setLiveSession(null);
        setMessages([]);
      });

    return () => {
      active = false;
    };
  }, [activeSessionId]);

  // Real-time SSE connection for public config (Online <-> WhatsApp switch + flows) and live chat replies
  useEffect(() => {
    const es = createPublicChatEventSource(activeSessionId);

    const onConfigUpdated = (evt: MessageEvent) => {
      try {
        const nextConfig = JSON.parse(evt.data) as PublicChatConfig;
        setConfig(nextConfig);
        if (!nextConfig.isChatOnline) {
          setIsOpen(false);
        }
      } catch {
        // Ignore malformed event
      }
    };

    const onMessageCreated = (evt: MessageEvent) => {
      try {
        const payload = JSON.parse(evt.data) as {
          session?: EmpresaChatSessionDTO;
          message?: EmpresaChatMessageDTO;
        };
        if (payload.session) {
          setLiveSession(payload.session);
        }
        if (payload.message) {
          const incomingMsg = payload.message;
          setMessages((prev) =>
            prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg]
          );
        }
      } catch {
        // Ignore malformed event
      }
    };

    const onSessionUpdated = (evt: MessageEvent) => {
      try {
        const payload = JSON.parse(evt.data) as { session?: EmpresaChatSessionDTO };
        if (payload.session) {
          setLiveSession(payload.session);
        }
      } catch {
        // Ignore
      }
    };

    const onSessionDeleted = () => {
      saveStoredVisitorSession(null);
      setStoredSession(null);
      setLiveSession(null);
      setMessages([]);
    };

    es.addEventListener('config_updated', onConfigUpdated);
    es.addEventListener('message_created', onMessageCreated);
    es.addEventListener('session_updated', onSessionUpdated);
    es.addEventListener('session_deleted', onSessionDeleted);

    return () => {
      es.removeEventListener('config_updated', onConfigUpdated);
      es.removeEventListener('message_created', onMessageCreated);
      es.removeEventListener('session_updated', onSessionUpdated);
      es.removeEventListener('session_deleted', onSessionDeleted);
      es.close();
    };
  }, [activeSessionId]);

  // Initialize flow greeting naturally with a short typing pulse when drawer opens
  const currentFlowNode = useMemo(() => {
    const found = config.flow.nodes.find((n) => n.id === flowNodeId);
    return found ?? config.flow.nodes[0] ?? DEFAULT_CHAT_FLOW.nodes[0];
  }, [config.flow.nodes, flowNodeId]);

  useEffect(() => {
    if (!isOpen || storedSession || !config.flowEnabled) return;
    if (flowHistory.length === 0 && currentFlowNode && !isBotTyping) {
      setIsBotTyping(true);
      clearTypingTimer();
      typingTimerRef.current = window.setTimeout(() => {
        setFlowHistory([
          {
            id: `bot_init_${currentFlowNode.id}`,
            sender: 'bot',
            text: currentFlowNode.message,
            createdAt: new Date().toISOString(),
          },
        ]);
        setIsBotTyping(false);
        typingTimerRef.current = null;
      }, 360);
    }
  }, [isOpen, storedSession, config.flowEnabled, flowHistory.length, currentFlowNode, isBotTyping, clearTypingTimer]);

  // Mark replies read when visitor opens drawer
  useEffect(() => {
    if (
      !isOpen ||
      !activeSessionId ||
      !liveSession ||
      liveSession.unreadByVisitor <= 0
    ) {
      return;
    }

    void markPublicSessionRead(activeSessionId)
      .then(() => {
        setLiveSession((prev) => (prev ? { ...prev, unreadByVisitor: 0 } : prev));
      })
      .catch(() => undefined);
  }, [isOpen, activeSessionId, liveSession]);

  // Auto-scroll to latest message
  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
      block: 'end',
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    scrollToBottom(true);
  }, [
    isOpen,
    messages.length,
    flowHistory.length,
    isBotTyping,
    showHandoffForm,
    pendingOutgoing,
    scrollToBottom,
  ]);

  // Auto-grow live composer textarea smoothly up to 4 lines
  useEffect(() => {
    const el = liveInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draftMessage]);

  // Escape to close drawer (or emoji picker first)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showEmojiPicker) {
          setShowEmojiPicker(false);
        } else {
          setIsOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showEmojiPicker]);

  const handleScrollArea = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 90);
  };

  const whatsappUrl = useMemo(
    () => buildWhatsappRedirectUrl(config.whatsappPhone, config.whatsappMessage),
    [config.whatsappPhone, config.whatsappMessage]
  );

  // Detect active human advisor name from live thread messages
  const activeAgentName = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].sender === 'company' && messages[i].senderName.trim()) {
        return messages[i].senderName.trim();
      }
    }
    return null;
  }, [messages]);

  const handleFlowOptionClick = (opt: ChatFlowOption) => {
    if (isBotTyping) return;
    setErrorText('');
    const nowIso = new Date().toISOString();
    const visitorChoice: FlowTranscriptItem = {
      id: `vis_${Date.now()}_${opt.id}`,
      sender: 'visitor',
      text: opt.label,
      createdAt: nowIso,
    };

    setFlowHistory((prev) => [...prev, visitorChoice]);

    if (opt.action === 'whatsapp') {
      setIsBotTyping(true);
      clearTypingTimer();
      typingTimerRef.current = window.setTimeout(() => {
        setFlowHistory((prev) => [
          ...prev,
          {
            id: `bot_wa_${Date.now()}`,
            sender: 'bot',
            text: 'Te abrimos nuestro canal de WhatsApp para continuar la conversación.',
            createdAt: new Date().toISOString(),
          },
        ]);
        setIsBotTyping(false);
        typingTimerRef.current = null;
        const link = document.createElement('a');
        link.href = whatsappUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
      }, 480);
      return;
    }

    if (opt.action === 'handoff') {
      setTopic(currentFlowNode?.title || opt.label || 'Información general');
      setIsBotTyping(true);
      clearTypingTimer();
      typingTimerRef.current = window.setTimeout(() => {
        setFlowHistory((prev) => [
          ...prev,
          {
            id: `bot_handoff_${Date.now()}`,
            sender: 'bot',
            text: 'Perfecto. Compártenos tu nombre y tu consulta para conectarte de inmediato con un asesor.',
            createdAt: new Date().toISOString(),
          },
        ]);
        setIsBotTyping(false);
        setShowHandoffForm(true);
        typingTimerRef.current = null;
      }, 480);
      return;
    }

    // action === 'next'
    const nextNode =
      config.flow.nodes.find((n) => n.id === opt.nextNodeId) ??
      config.flow.nodes[0];

    if (nextNode) {
      setIsBotTyping(true);
      clearTypingTimer();
      typingTimerRef.current = window.setTimeout(() => {
        setFlowNodeId(nextNode.id);
        setFlowHistory((prev) => [
          ...prev,
          {
            id: `bot_${Date.now()}_${nextNode.id}`,
            sender: 'bot',
            text: nextNode.message,
            createdAt: new Date().toISOString(),
          },
        ]);
        setIsBotTyping(false);
        typingTimerRef.current = null;
      }, 520);
    }
  };

  const handleFlowQuickSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = flowQuickDraft.trim();
    if (!trimmed) {
      setShowHandoffForm(true);
      return;
    }
    setFirstMessage(trimmed);
    setFlowQuickDraft('');
    setShowHandoffForm(true);
  };

  const handleStartLiveChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    const cleanName = visitorName.trim();
    const cleanMsg = firstMessage.trim();

    if (!cleanName) {
      setErrorText('Ingresa tu nombre para iniciar el chat.');
      return;
    }
    if (!cleanMsg) {
      setErrorText('Escribe tu mensaje para que un asesor pueda ayudarte.');
      return;
    }

    const visitorChoices = flowHistory
      .filter((item) => item.sender === 'visitor')
      .map((item) => item.text);
    const flowSummary =
      visitorChoices.length > 0
        ? `Ruta seleccionada en el flujo: ${visitorChoices.join(' → ')}`
        : '';

    setSubmitting(true);
    try {
      const created = await createPublicChatSession({
        visitorName: cleanName,
        topic,
        firstMessage: cleanMsg,
        flowSummary,
      });
      const stored: StoredVisitorSession = {
        sessionId: created.session.sessionId,
        visitorName: created.session.visitorName,
        topic: created.session.topic,
      };
      saveStoredVisitorSession(stored);
      setStoredSession(stored);
      setLiveSession(created.session);
      setMessages(created.messages);
      setFirstMessage('');
      setVisitorName('');
      setShowHandoffForm(false);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'No fue posible iniciar el chat. Intenta nuevamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!storedSession || !draftMessage.trim() || submitting) return;
    if (liveSession?.status === 'CLOSED') return;

    setErrorText('');
    setShowEmojiPicker(false);
    const textToSend = draftMessage.trim();
    const optimistic: PendingOutgoingMessage = {
      tempId: `pending_${Date.now()}`,
      text: textToSend,
      createdAt: new Date().toISOString(),
    };
    setDraftMessage('');
    setPendingOutgoing(optimistic);
    setSubmitting(true);

    try {
      const result = await sendPublicVisitorMessage(storedSession.sessionId, {
        visitorName: storedSession.visitorName,
        text: textToSend,
      });
      setLiveSession(result.session);
      setMessages((prev) =>
        prev.some((m) => m.id === result.message.id) ? prev : [...prev, result.message]
      );
      setPendingOutgoing(null);
    } catch (err) {
      setPendingOutgoing(null);
      setDraftMessage(textToSend);
      setErrorText(
        err instanceof Error ? err.message : 'No se pudo enviar el mensaje. Intenta de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraftMessage((prev) => `${prev}${emoji}`);
    setShowEmojiPicker(false);
    liveInputRef.current?.focus();
  };

  const handleResetConversation = () => {
    clearTypingTimer();
    setIsBotTyping(false);
    setPendingOutgoing(null);
    setShowEmojiPicker(false);
    saveStoredVisitorSession(null);
    setStoredSession(null);
    setLiveSession(null);
    setMessages([]);
    setDraftMessage('');
    setFlowQuickDraft('');
    setErrorText('');
    setShowHandoffForm(false);
    setFlowNodeId(config.flow.startNodeId);
    const startNode =
      config.flow.nodes.find((n) => n.id === config.flow.startNodeId) ?? config.flow.nodes[0];
    setFlowHistory(
      config.flowEnabled && startNode
        ? [
            {
              id: `bot_reset_${Date.now()}`,
              sender: 'bot',
              text: startNode.message,
              createdAt: new Date().toISOString(),
            },
          ]
        : []
    );
  };

  if (!configLoaded) return null;

  // WHEN CHAT LINE IS INACTIVE -> SHOW WHATSAPP FLOATING REDIRECT ICON
  if (!config.isChatOnline) {
    return (
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chatear por WhatsApp con la FUNDACIÓN ULEP"
        title="Escríbenos por WhatsApp"
        className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[90] w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white flex items-center justify-center shadow-[0_12px_30px_-6px_rgba(37,211,102,0.55)] hover:shadow-[0_16px_34px_-6px_rgba(37,211,102,0.65)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2"
      >
        <WhatsAppIcon className="w-7 h-7" />
      </a>
    );
  }

  const unreadCount = !isOpen ? (liveSession?.unreadByVisitor ?? 0) : 0;
  const isClosed = liveSession?.status === 'CLOSED';
  const showInteractiveFlow = !storedSession && config.flowEnabled && !showHandoffForm;
  const headerTitle =
    storedSession && activeAgentName
      ? activeAgentName
      : config.welcomeTitle || 'Atención en línea';
  const headerSubtitle = isBotTyping
    ? 'escribiendo...'
    : isClosed
      ? 'Conversación finalizada'
      : storedSession && activeAgentName
        ? 'Asesor · Fundación ULEP'
        : storedSession
          ? 'En línea · Un asesor responderá pronto'
          : `En línea · ${config.welcomeSubtitle || 'Fundación ULEP'}`;

  return (
    <>
      {isOpen && (
        <section
          aria-label="Chat de atención de la FUNDACIÓN ULEP"
          className="chat-drawer-in fixed bottom-[82px] sm:bottom-[92px] right-4 sm:right-6 z-[90] w-[calc(100vw-2rem)] sm:w-[400px] h-[min(600px,calc(100dvh-6.75rem))] flex flex-col rounded-[22px] bg-white border border-slate-200/90 shadow-[0_28px_70px_-18px_rgba(15,23,42,0.34),0_4px_16px_-4px_rgba(15,23,42,0.08)] overflow-hidden"
        >
          {/* Realistic Messenger Header */}
          <div className="bg-gradient-to-r from-brand-dark via-[#1b316e] to-brand-dark text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                {storedSession && activeAgentName ? (
                  <div className="w-10 h-10 rounded-full bg-sky-400/20 border border-white/25 text-white font-display font-bold text-[13px] flex items-center justify-center shadow-xs">
                    {getInitials(activeAgentName)}
                  </div>
                ) : (
                  <OrgAvatar
                    logoSrc={logoSrc}
                    logoFailed={logoFailed}
                    onLogoError={() => setLogoFailed(true)}
                    size="md"
                  />
                )}
                {!isClosed && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-brand-dark"
                  />
                )}
              </div>

              <div className="min-w-0">
                <h2 className="font-display text-[14.5px] font-bold tracking-tight text-white leading-tight truncate">
                  {headerTitle}
                </h2>
                <p
                  className={`text-[12px] leading-snug truncate mt-0.5 ${
                    isBotTyping ? 'text-sky-200 italic font-medium' : 'text-white/80'
                  }`}
                >
                  {headerSubtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {(storedSession || flowHistory.length > 1 || showHandoffForm) && (
                <button
                  type="button"
                  onClick={handleResetConversation}
                  title="Nueva conversación"
                  aria-label="Reiniciar conversación"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Cerrar ventana de chat"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* STATE 1: Automated Conversation Flow (Realistic Messenger Experience) */}
          {showInteractiveFlow ? (
            <div className="flex-1 flex flex-col min-h-0 relative chat-wallpaper">
              <div
                ref={scrollContainerRef}
                onScroll={handleScrollArea}
                className="flex-1 overflow-y-auto px-3.5 py-3.5 min-h-0"
              >
                <DateSeparator label="Hoy" />

                <div className="mt-1">
                  {flowHistory.map((item, idx) => {
                    const isVisitor = item.sender === 'visitor';
                    const prev = idx > 0 ? flowHistory[idx - 1] : null;
                    const next = idx < flowHistory.length - 1 ? flowHistory[idx + 1] : null;
                    const groupedWithPrev = prev ? areMessagesGrouped(prev, item) : false;
                    const groupedWithNext = next ? areMessagesGrouped(item, next) : false;

                    return (
                      <div
                        key={item.id}
                        className={`chat-msg-in flex items-end gap-2 ${
                          isVisitor ? 'justify-end' : 'justify-start'
                        } ${groupedWithPrev ? 'mt-1' : 'mt-3'}`}
                      >
                        {!isVisitor && (
                          <div className="w-7 shrink-0">
                            {!groupedWithNext && (
                              <OrgAvatar
                                logoSrc={logoSrc}
                                logoFailed={logoFailed}
                                onLogoError={() => setLogoFailed(true)}
                                size="sm"
                              />
                            )}
                          </div>
                        )}

                        <div
                          className={`max-w-[82%] px-3.5 py-2 text-[13.5px] leading-[1.45] whitespace-pre-wrap break-words ${
                            isVisitor
                              ? `bg-gradient-to-br from-brand to-[#183b9c] text-white shadow-[0_2px_6px_rgba(29,78,216,0.22)] rounded-[18px] ${
                                  !groupedWithNext ? 'rounded-br-[4px]' : ''
                                }`
                              : `bg-white border border-slate-200/80 text-ink shadow-[0_1px_2px_rgba(15,23,42,0.06)] rounded-[18px] ${
                                  !groupedWithNext ? 'rounded-bl-[4px]' : ''
                                }`
                          }`}
                        >
                          {!isVisitor && !groupedWithPrev && (
                            <p className="text-[11px] font-bold text-brand mb-0.5 leading-tight">
                              Fundación ULEP
                            </p>
                          )}
                          <span>{item.text}</span>
                          <span
                            className={`inline-flex items-center gap-1 float-right ml-2.5 mt-1.5 text-[10px] leading-none tabular-nums select-none ${
                              isVisitor ? 'text-sky-200/90' : 'text-slate-400'
                            }`}
                          >
                            <span>{formatShortTime(item.createdAt)}</span>
                            {isVisitor && <CheckCheck className="w-3.5 h-3.5 text-sky-200" />}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {isBotTyping && (
                    <div className="mt-3">
                      <TypingIndicatorBubble
                        logoSrc={logoSrc}
                        logoFailed={logoFailed}
                        onLogoError={() => setLogoFailed(true)}
                      />
                    </div>
                  )}

                  {/* Quick-Reply Interactive Options */}
                  {!isBotTyping &&
                    flowHistory.length > 0 &&
                    currentFlowNode &&
                    currentFlowNode.options.length > 0 && (
                      <div className="mt-3 pl-9 flex flex-col gap-1.5 chat-msg-in">
                        {currentFlowNode.options.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleFlowOptionClick(opt)}
                            className="group w-full text-left px-3.5 py-2.5 rounded-2xl bg-white/95 hover:bg-sky-50/90 border border-brand/20 hover:border-brand/50 text-[13px] font-semibold text-brand-dark transition-all duration-150 flex items-center justify-between gap-2.5 cursor-pointer shadow-[0_1px_3px_rgba(23,37,84,0.06)] active:scale-[0.99]"
                          >
                            <span className="leading-snug">{opt.label}</span>
                            {opt.action === 'whatsapp' ? (
                              <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
                            ) : opt.action === 'handoff' ? (
                              <Headphones className="w-3.5 h-3.5 text-brand shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-brand/60 group-hover:text-brand group-hover:translate-x-0.5 transition-transform shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                </div>

                <div ref={messagesEndRef} className="h-1" />
              </div>

              {/* Realistic Messenger Composer Bar in Flow Mode */}
              <div className="bg-white border-t border-slate-200/90 px-3 py-2.5 shrink-0">
                <form
                  onSubmit={handleFlowQuickSend}
                  className="flex items-center gap-2 rounded-full bg-slate-100/90 border border-slate-200/80 focus-within:bg-white focus-within:border-brand/45 focus-within:ring-2 focus-within:ring-brand/15 pl-4 pr-1.5 py-1 transition-all"
                >
                  <input
                    type="text"
                    value={flowQuickDraft}
                    onChange={(e) => setFlowQuickDraft(e.target.value)}
                    maxLength={500}
                    placeholder="Escribe un mensaje..."
                    aria-label="Escribe tu consulta para un asesor"
                    className="flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-slate-400 focus:outline-none py-1.5"
                  />
                  <button
                    type="submit"
                    aria-label="Continuar con asesor"
                    className="w-8 h-8 rounded-full bg-brand hover:bg-brand-dark text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer active:scale-95"
                  >
                    <Send className="w-3.5 h-3.5 translate-x-[0.5px]" />
                  </button>
                </form>
              </div>
            </div>
          ) : !storedSession ? (
            /* STATE 2: Conversational In-Thread Handoff Card */
            <div className="flex-1 flex flex-col min-h-0 chat-wallpaper">
              <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3 min-h-0">
                <DateSeparator label="Hoy" />

                {/* Keep conversational feel with advisor welcome bubble */}
                <div className="flex items-end gap-2 chat-msg-in">
                  <OrgAvatar
                    logoSrc={logoSrc}
                    logoFailed={logoFailed}
                    onLogoError={() => setLogoFailed(true)}
                    size="sm"
                  />
                  <div className="max-w-[85%] rounded-[18px] rounded-bl-[4px] bg-white border border-slate-200/80 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
                    <p className="text-[11px] font-bold text-brand mb-0.5">
                      Equipo de atención · Fundación ULEP
                    </p>
                    <p>
                      ¡Hola! Déjanos tu nombre y mensaje para conectarte ahora mismo con un asesor en vivo.
                    </p>
                  </div>
                </div>

                {/* Inline conversational card */}
                <form
                  onSubmit={handleStartLiveChat}
                  className="ml-9 rounded-2xl bg-white border border-slate-200/90 p-3.5 shadow-[0_4px_16px_-6px_rgba(15,23,42,0.12)] space-y-3 chat-msg-in"
                >
                  {errorText && (
                    <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[12px] text-red-700">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{errorText}</span>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor="ulep-chat-name"
                      className="block text-[12px] font-semibold text-brand-dark"
                    >
                      Tu nombre
                    </label>
                    <input
                      id="ulep-chat-name"
                      type="text"
                      value={visitorName}
                      onChange={(e) => setVisitorName(e.target.value)}
                      maxLength={100}
                      placeholder="Ej. María Gómez"
                      required
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-[13.5px] text-ink placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand transition-colors"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="ulep-chat-topic"
                      className="block text-[12px] font-semibold text-brand-dark"
                    >
                      Tema de consulta
                    </label>
                    <select
                      id="ulep-chat-topic"
                      value={CHAT_TOPICS.includes(topic) ? topic : CHAT_TOPICS[0]}
                      onChange={(e) => setTopic(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand transition-colors"
                    >
                      {CHAT_TOPICS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="ulep-chat-first-msg"
                      className="block text-[12px] font-semibold text-brand-dark"
                    >
                      Tu mensaje
                    </label>
                    <textarea
                      id="ulep-chat-first-msg"
                      rows={3}
                      value={firstMessage}
                      onChange={(e) => setFirstMessage(e.target.value)}
                      maxLength={1000}
                      placeholder="Cuéntanos brevemente en qué te ayudamos..."
                      required
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-[13.5px] text-ink placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand transition-colors"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {config.flowEnabled ? (
                      <button
                        type="button"
                        onClick={() => setShowHandoffForm(false)}
                        className="text-[12px] font-semibold text-slate-500 hover:text-brand transition-colors cursor-pointer px-1 py-1"
                      >
                        Volver a opciones
                      </button>
                    ) : (
                      <span />
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-semibold text-[13px] py-2 px-4 transition-colors cursor-pointer shadow-xs"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Conectando...</span>
                        </>
                      ) : (
                        <>
                          <span>Enviar y conectar</span>
                          <Send className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </form>

                <div ref={messagesEndRef} className="h-1" />
              </div>
            </div>
          ) : (
            /* STATE 3: Live Connected Chat Thread */
            <div className="flex-1 flex flex-col min-h-0 relative chat-wallpaper">
              {/* Scrollable Messages Stream */}
              <div
                ref={scrollContainerRef}
                onScroll={handleScrollArea}
                className="flex-1 overflow-y-auto px-3.5 py-3.5 min-h-0"
              >
                {messages.map((msg, idx) => {
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const next = idx < messages.length - 1 ? messages[idx + 1] : null;
                  const showDateHeader =
                    !prev || getDateKey(prev.createdAt) !== getDateKey(msg.createdAt);

                  if (msg.sender === 'bot') {
                    return (
                      <React.Fragment key={msg.id}>
                        {showDateHeader && (
                          <DateSeparator label={formatDateDivider(msg.createdAt)} />
                        )}
                        <div className="my-2.5 flex justify-center px-3 chat-msg-in">
                          <span className="rounded-xl bg-white/80 border border-slate-200/80 text-slate-600 text-[11.5px] px-3 py-1 text-center shadow-2xs">
                            {msg.text}
                          </span>
                        </div>
                      </React.Fragment>
                    );
                  }

                  const isVisitor = msg.sender === 'visitor';
                  const groupedWithPrev =
                    !showDateHeader && prev && prev.sender !== 'bot'
                      ? areMessagesGrouped(prev, msg)
                      : false;
                  const groupedWithNext =
                    next &&
                    next.sender !== 'bot' &&
                    getDateKey(next.createdAt) === getDateKey(msg.createdAt)
                      ? areMessagesGrouped(msg, next)
                      : false;

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateHeader && (
                        <DateSeparator label={formatDateDivider(msg.createdAt)} />
                      )}
                      <div
                        className={`chat-msg-in flex items-end gap-2 ${
                          isVisitor ? 'justify-end' : 'justify-start'
                        } ${groupedWithPrev ? 'mt-1' : 'mt-3'}`}
                      >
                        {!isVisitor && (
                          <div className="w-7 shrink-0">
                            {!groupedWithNext && (
                              <div
                                title={msg.senderName}
                                className="w-7 h-7 rounded-full bg-brand-dark text-white text-[10px] font-bold flex items-center justify-center shadow-2xs"
                              >
                                {getInitials(msg.senderName || 'ULEP')}
                              </div>
                            )}
                          </div>
                        )}

                        <div
                          className={`max-w-[82%] px-3.5 py-2 text-[13.5px] leading-[1.45] whitespace-pre-wrap break-words ${
                            isVisitor
                              ? `bg-gradient-to-br from-brand to-[#183b9c] text-white shadow-[0_2px_6px_rgba(29,78,216,0.22)] rounded-[18px] ${
                                  !groupedWithNext ? 'rounded-br-[4px]' : ''
                                }`
                              : `bg-white border border-slate-200/80 text-ink shadow-[0_1px_2px_rgba(15,23,42,0.06)] rounded-[18px] ${
                                  !groupedWithNext ? 'rounded-bl-[4px]' : ''
                                }`
                          }`}
                        >
                          {!isVisitor && !groupedWithPrev && (
                            <p className="text-[11px] font-bold text-brand mb-0.5 leading-tight">
                              {msg.senderName}
                            </p>
                          )}
                          <span>{msg.text}</span>
                          <span
                            className={`inline-flex items-center gap-1 float-right ml-2.5 mt-1.5 text-[10px] leading-none tabular-nums select-none ${
                              isVisitor ? 'text-sky-200/90' : 'text-slate-400'
                            }`}
                          >
                            <span>{formatShortTime(msg.createdAt)}</span>
                            {isVisitor && <CheckCheck className="w-3.5 h-3.5 text-sky-200" />}
                          </span>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}

                {/* Optimistic Outgoing Message While Sending */}
                {pendingOutgoing && (
                  <div className="chat-msg-in flex items-end justify-end gap-2 mt-1.5">
                    <div className="max-w-[82%] px-3.5 py-2 text-[13.5px] leading-[1.45] whitespace-pre-wrap break-words bg-gradient-to-br from-brand/90 to-[#183b9c]/90 text-white rounded-[18px] rounded-br-[4px] shadow-xs">
                      <span>{pendingOutgoing.text}</span>
                      <span className="inline-flex items-center gap-1 float-right ml-2.5 mt-1.5 text-[10px] leading-none tabular-nums text-sky-200/80 select-none">
                        <span>{formatShortTime(pendingOutgoing.createdAt)}</span>
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} className="h-1" />
              </div>

              {/* Scroll-to-Bottom Floating Helper */}
              {showScrollBottom && (
                <button
                  type="button"
                  onClick={() => scrollToBottom(true)}
                  aria-label="Ir al último mensaje"
                  className="absolute right-3.5 bottom-[74px] w-8 h-8 rounded-full bg-white border border-slate-200 text-brand-dark shadow-md hover:bg-slate-50 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}

              {errorText && (
                <div className="px-3.5 py-2 bg-red-50 border-t border-red-200 text-[12px] text-red-700 flex items-center gap-2 shrink-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{errorText}</span>
                </div>
              )}

              {isClosed ? (
                <div className="p-3.5 bg-white border-t border-slate-200/90 space-y-2.5 shrink-0">
                  <div className="flex items-center gap-2 text-[12.5px] text-slate-600">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Esta conversación fue finalizada por el equipo de atención.</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetConversation}
                    className="w-full rounded-full bg-brand-dark hover:bg-brand text-white text-[13px] font-semibold py-2.5 px-4 transition-colors cursor-pointer"
                  >
                    Iniciar nueva conversación
                  </button>
                </div>
              ) : (
                <div className="bg-white border-t border-slate-200/90 px-3 py-2.5 shrink-0 relative">
                  {/* Quick Emoji Popover */}
                  {showEmojiPicker && (
                    <div
                      role="menu"
                      aria-label="Emojis rápidos"
                      className="chat-msg-in absolute bottom-full left-3 mb-2 rounded-2xl bg-white border border-slate-200 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.22)] px-2 py-1.5 flex items-center gap-0.5"
                    >
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleInsertEmoji(emoji)}
                          className="w-8 h-8 rounded-xl hover:bg-slate-100 text-[17px] flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                    <div className="flex-1 flex items-end gap-1 rounded-[22px] bg-slate-100/90 border border-slate-200/80 focus-within:bg-white focus-within:border-brand/45 focus-within:ring-2 focus-within:ring-brand/15 pl-1.5 pr-3 py-1 transition-all">
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker((prev) => !prev)}
                        aria-label="Insertar emoji"
                        aria-expanded={showEmojiPicker}
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          showEmojiPicker
                            ? 'bg-sky-100 text-brand'
                            : 'text-slate-500 hover:text-brand-dark hover:bg-slate-200/70'
                        }`}
                      >
                        <Smile className="w-[18px] h-[18px]" />
                      </button>

                      <textarea
                        ref={liveInputRef}
                        rows={1}
                        value={draftMessage}
                        onChange={(e) => setDraftMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendMessage();
                          }
                        }}
                        maxLength={1000}
                        placeholder="Escribe un mensaje..."
                        aria-label="Escribe tu mensaje"
                        className="flex-1 bg-transparent py-1.5 text-[13.5px] leading-[1.35] text-ink placeholder:text-slate-400 resize-none max-h-24 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !draftMessage.trim()}
                      aria-label="Enviar mensaje"
                      className="w-10 h-10 rounded-full bg-brand hover:bg-brand-dark disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 shadow-xs disabled:shadow-none"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4 translate-x-[0.5px]" />
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Floating Online Chat Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Cerrar chat' : 'Abrir chat en línea'}
        aria-expanded={isOpen}
        className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[90] w-14 h-14 rounded-full bg-brand-dark hover:bg-brand text-white flex items-center justify-center shadow-[0_12px_30px_-6px_rgba(23,37,84,0.48)] hover:shadow-[0_16px_34px_-6px_rgba(29,78,216,0.52)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        {isOpen ? <X className="w-6 h-6" /> : <MessageCircle className="w-6 h-6" />}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-brand-dark text-[11px] font-extrabold flex items-center justify-center shadow-sm border-2 border-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
    </>
  );
}
