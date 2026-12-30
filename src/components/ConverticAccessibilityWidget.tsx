import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Contrast,
  Eye,
  Link2,
  Pause,
  RotateCcw,
  Square,
  Subtitles,
  Type,
  Volume2,
  X,
} from 'lucide-react';

function UniversalAccessibilityIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.5 6c-2.61.7-5.67 1-8.5 1s-5.89-.3-8.5-1L3 8c1.86.5 4 .83 6 1v13h2v-6h2v6h2V9c2-.17 4.14-.5 6-1l-.5-2zM12 6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" />
    </svg>
  );
}

const STORAGE_KEY = 'ulep_convertic_a11y_v1';

type DockSide = 'left' | 'right';

interface AccessibilityPrefs {
  fontScale: number; // 80..140 (%)
  contrastMode: 'normal' | 'high' | 'dark';
  grayscale: boolean;
  highlightLinks: boolean;
  readableSpacing: boolean;
  visualCaptions: boolean;
  speechRate: number; // 0.85 | 1 | 1.25
  dockSide: DockSide;
  dockTopPct: number; // 12..88 (% of viewport height)
}

const DEFAULT_PREFS: AccessibilityPrefs = {
  fontScale: 100,
  contrastMode: 'normal',
  grayscale: false,
  highlightLinks: false,
  readableSpacing: false,
  visualCaptions: false,
  speechRate: 1,
  dockSide: 'right',
  dockTopPct: 50,
};

function loadPrefs(): AccessibilityPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AccessibilityPrefs>;
    const fontScale =
      typeof parsed.fontScale === 'number' && parsed.fontScale >= 80 && parsed.fontScale <= 140
        ? Math.round(parsed.fontScale / 10) * 10
        : 100;
    const contrastMode =
      parsed.contrastMode === 'high' || parsed.contrastMode === 'dark'
        ? parsed.contrastMode
        : 'normal';
    const speechRate =
      parsed.speechRate === 0.85 || parsed.speechRate === 1.25 ? parsed.speechRate : 1;
    const dockSide: DockSide = parsed.dockSide === 'left' ? 'left' : 'right';
    const dockTopPct =
      typeof parsed.dockTopPct === 'number' &&
      Number.isFinite(parsed.dockTopPct) &&
      parsed.dockTopPct >= 10 &&
      parsed.dockTopPct <= 90
        ? parsed.dockTopPct
        : 50;
    return {
      fontScale,
      contrastMode,
      grayscale: Boolean(parsed.grayscale),
      highlightLinks: Boolean(parsed.highlightLinks),
      readableSpacing: Boolean(parsed.readableSpacing),
      visualCaptions: Boolean(parsed.visualCaptions),
      speechRate,
      dockSide,
      dockTopPct,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(prefs: AccessibilityPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function applyPrefsToDocument(prefs: AccessibilityPrefs): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.style.fontSize = prefs.fontScale === 100 ? '' : `${prefs.fontScale}%`;
  html.classList.toggle('a11y-high-contrast', prefs.contrastMode === 'high');
  html.classList.toggle('a11y-dark-contrast', prefs.contrastMode === 'dark');
  html.classList.toggle('a11y-grayscale', prefs.grayscale);
  html.classList.toggle('a11y-highlight-links', prefs.highlightLinks);
  html.classList.toggle('a11y-readable-spacing', prefs.readableSpacing);
}

function extractReadablePageChunks(): string[] {
  if (typeof document === 'undefined') return [];
  const root =
    document.querySelector<HTMLElement>('main') ||
    document.querySelector<HTMLElement>('.a11y-page-content');
  if (!root) return [];

  const elements = root.querySelectorAll<HTMLElement>(
    'h1, h2, h3, h4, p, li, figcaption, blockquote'
  );
  const chunks: string[] = [];
  const seen = new Set<string>();

  elements.forEach((el) => {
    if (el.closest('[aria-hidden="true"]')) return;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 3 || seen.has(text)) return;
    seen.add(text);
    chunks.push(text);
  });

  return chunks.slice(0, 80);
}

function pickSpanishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === 'es-co') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('es-419')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('es')) ||
    null
  );
}

interface DragCoords {
  left: number;
  top: number;
}

export default function ConverticAccessibilityWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [prefs, setPrefs] = useState<AccessibilityPrefs>(() => loadPrefs());
  const [speechState, setSpeechState] = useState<'idle' | 'speaking' | 'paused'>('idle');
  const [activeCaption, setActiveCaption] = useState<string>('');
  const [dragCoords, setDragCoords] = useState<DragCoords | null>(null);
  const [clampedTopPx, setClampedTopPx] = useState<number | null>(null);

  const navRef = useRef<HTMLElement | null>(null);
  const speechQueueRef = useRef<string[]>([]);
  const isManualStopRef = useRef<boolean>(false);
  const suppressClickRef = useRef<boolean>(false);
  const hoverTimerRef = useRef<number | null>(null);
  const lastAnnouncedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const isDraggingRef = useRef<boolean>(false);
  const speechStateRef = useRef<'idle' | 'speaking' | 'paused'>('idle');
  const prefsRef = useRef<AccessibilityPrefs>(prefs);
  prefsRef.current = prefs;
  isDraggingRef.current = dragCoords !== null;
  speechStateRef.current = speechState;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    applyPrefsToDocument(prefs);
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const cancelHoverAnnouncement = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const announceHover = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      cancelHoverAnnouncement();

      if (isDraggingRef.current || speechStateRef.current !== 'idle') return;

      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        if (isDraggingRef.current || speechStateRef.current !== 'idle') return;

        const now = Date.now();
        if (lastAnnouncedRef.current.text === text && now - lastAnnouncedRef.current.at < 450) {
          return;
        }
        lastAnnouncedRef.current = { text, at: now };

        if (prefsRef.current.visualCaptions) {
          setActiveCaption(text);
        }

        if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
        try {
          isManualStopRef.current = true;
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = 'es-CO';
          utterance.rate = prefsRef.current.speechRate;
          const voice = pickSpanishVoice();
          if (voice) utterance.voice = voice;
          window.speechSynthesis.speak(utterance);
        } catch {
          // Ignore browser autoplay restrictions before first gesture
        }
      }, 80);
    },
    [cancelHoverAnnouncement]
  );

  // Keep docked rail safely inside vertical viewport bounds even when expanded or resized
  const recomputeDockedTop = useCallback(() => {
    if (typeof window === 'undefined') return;
    const navEl = navRef.current;
    const navHeight = navEl ? navEl.offsetHeight : 48;
    const margin = 12;
    const desiredCenter = (prefsRef.current.dockTopPct / 100) * window.innerHeight;
    const desiredTop = desiredCenter - navHeight / 2;
    const maxTop = Math.max(margin, window.innerHeight - navHeight - margin);
    setClampedTopPx(Math.round(Math.min(maxTop, Math.max(margin, desiredTop))));
  }, []);

  useLayoutEffect(() => {
    if (dragCoords) return;
    recomputeDockedTop();
  }, [isOpen, prefs.dockTopPct, prefs.dockSide, dragCoords, recomputeDockedTop]);

  useEffect(() => {
    window.addEventListener('resize', recomputeDockedTop);
    return () => window.removeEventListener('resize', recomputeDockedTop);
  }, [recomputeDockedTop]);

  // Smooth pointer drag with magnetic snap to nearest left or right viewport edge
  const handleNavPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const navEl = navRef.current;
    if (!navEl) return;

    const rect = navEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;
    const width = rect.width;
    const height = rect.height;
    const pointerId = e.pointerId;
    let moved = false;
    let latestLeft = origLeft;
    let latestTop = origTop;

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (!moved && Math.hypot(dx, dy) < 6) {
        return;
      }

      moved = true;
      suppressClickRef.current = true;
      cancelHoverAnnouncement();
      const maxLeft = Math.max(0, window.innerWidth - width);
      const maxTop = Math.max(12, window.innerHeight - height - 12);
      latestLeft = Math.min(maxLeft, Math.max(0, origLeft + dx));
      latestTop = Math.min(maxTop, Math.max(12, origTop + dy));
      setDragCoords({ left: latestLeft, top: latestTop });
    };

    const finishDrag = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);

      if (!moved) return;

      const centerX = latestLeft + width / 2;
      const nextSide: DockSide = centerX < window.innerWidth / 2 ? 'left' : 'right';
      const centerY = latestTop + height / 2;
      const rawPct = (centerY / Math.max(1, window.innerHeight)) * 100;
      const nextTopPct = Math.round(Math.min(88, Math.max(12, rawPct)) * 10) / 10;

      setDragCoords(null);
      setPrefs((prev) => ({
        ...prev,
        dockSide: nextSide,
        dockTopPct: nextTopPct,
      }));

      // Release click suppression right after the synthetic click tick
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const handleNavClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    cancelHoverAnnouncement();
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  const stopSpeech = useCallback(() => {
    isManualStopRef.current = true;
    speechQueueRef.current = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeechState('idle');
  }, []);

  const speakChunkAt = useCallback((index: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const queue = speechQueueRef.current;
    if (index >= queue.length) {
      setSpeechState('idle');
      return;
    }

    const text = queue[index];
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-CO';
    utterance.rate = prefsRef.current.speechRate;
    const voice = pickSpanishVoice();
    if (voice) utterance.voice = voice;

    utterance.onstart = () => {
      setSpeechState('speaking');
      setActiveCaption(text);
    };
    utterance.onend = () => {
      if (isManualStopRef.current) return;
      speakChunkAt(index + 1);
    };
    utterance.onerror = () => {
      if (isManualStopRef.current) return;
      setSpeechState('idle');
    };

    window.speechSynthesis.speak(utterance);
  }, []);

  const speakText = useCallback(
    (chunks: string[]) => {
      const cleanChunks = chunks.map((c) => c.trim()).filter(Boolean);
      if (cleanChunks.length === 0) return;

      setActiveCaption(cleanChunks[0]);

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setActiveCaption('Tu navegador no soporta lectura en voz alta integrada.');
        return;
      }

      isManualStopRef.current = true;
      window.speechSynthesis.cancel();
      isManualStopRef.current = false;

      speechQueueRef.current = cleanChunks;
      speakChunkAt(0);
    },
    [speakChunkAt]
  );

  const handleToggleSpeech = () => {
    if (speechState === 'speaking') {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.pause();
        setSpeechState('paused');
      }
      return;
    }
    if (speechState === 'paused') {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.resume();
        setSpeechState('speaking');
      }
      return;
    }

    const selected = window.getSelection()?.toString().replace(/\s+/g, ' ').trim();
    if (selected && selected.length >= 3) {
      speakText([selected.slice(0, 600)]);
      return;
    }

    const chunks = extractReadablePageChunks();
    speakText(chunks);
  };

  // Visual captions on selection or keyboard focus when auditory aid is active
  useEffect(() => {
    if (!prefs.visualCaptions) return;

    const handleSelection = () => {
      const selection = window.getSelection()?.toString().replace(/\s+/g, ' ').trim();
      if (!selection || selection.length < 3) return;
      setActiveCaption(selection.slice(0, 320));
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-convertic-widget="true"]')) return;
      const label =
        target.getAttribute('aria-label') ||
        target.getAttribute('title') ||
        (target.innerText || target.textContent || '').replace(/\s+/g, ' ').trim();
      if (label && label.length >= 2) {
        setActiveCaption(label.slice(0, 220));
      }
    };

    document.addEventListener('mouseup', handleSelection);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('mouseup', handleSelection);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [prefs.visualCaptions]);

  const adjustFontScale = (delta: number) => {
    setPrefs((prev) => ({
      ...prev,
      fontScale: Math.min(140, Math.max(80, prev.fontScale + delta)),
    }));
  };

  const cycleContrast = () => {
    setPrefs((prev) => ({
      ...prev,
      contrastMode:
        prev.contrastMode === 'normal'
          ? 'high'
          : prev.contrastMode === 'high'
            ? 'dark'
            : 'normal',
    }));
  };

  const toggleVisualCaptions = () => {
    setPrefs((prev) => {
      const next = !prev.visualCaptions;
      if (next) {
        setActiveCaption(
          'Subtítulos visuales activos: selecciona texto o navega con teclado para leerlo aquí.'
        );
      } else if (speechState === 'idle') {
        setActiveCaption('');
      }
      return { ...prev, visualCaptions: next };
    });
  };

  const hasActiveCustomizations =
    prefs.fontScale !== 100 ||
    prefs.contrastMode !== 'normal' ||
    prefs.grayscale ||
    prefs.highlightLinks ||
    prefs.readableSpacing ||
    prefs.visualCaptions ||
    speechState !== 'idle';

  const handleResetAll = () => {
    stopSpeech();
    setActiveCaption('');
    setPrefs((prev) => ({
      ...DEFAULT_PREFS,
      dockSide: prev.dockSide,
      dockTopPct: prev.dockTopPct,
    }));
  };

  const contrastLabel =
    prefs.contrastMode === 'high'
      ? 'Alto contraste activo (clic para modo oscuro)'
      : prefs.contrastMode === 'dark'
        ? 'Modo oscuro activo (clic para normal)'
        : 'Activar alto contraste';

  const speechLabel =
    speechState === 'speaking'
      ? 'Pausar lectura en voz alta'
      : speechState === 'paused'
        ? 'Reanudar lectura en voz alta'
        : 'Leer página o selección en voz alta';

  const isDragging = dragCoords !== null;
  const isLeftDock = !isDragging && prefs.dockSide === 'left';

  const itemBaseClass =
    'group relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

  const tooltipClass = isLeftDock
    ? 'pointer-events-none hidden sm:block absolute left-full ml-2.5 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-brand-dark text-white text-[12px] font-semibold px-2.5 py-1.5 shadow-lg border border-white/15 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150'
    : 'pointer-events-none hidden sm:block absolute right-full mr-2.5 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-brand-dark text-white text-[12px] font-semibold px-2.5 py-1.5 shadow-lg border border-white/15 opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150';

  const dockShapeClass = isDragging
    ? 'rounded-xl border border-accent/50 shadow-[0_18px_38px_-8px_rgba(23,37,84,0.62)] cursor-grabbing transition-none'
    : isLeftDock
      ? 'left-0 rounded-r-xl border border-l-0 border-white/15 shadow-[4px_8px_24px_-6px_rgba(23,37,84,0.42)] cursor-grab transition-[top,left,right,border-radius,box-shadow] duration-200 ease-out'
      : 'right-0 rounded-l-xl border border-r-0 border-white/15 shadow-[-4px_8px_24px_-6px_rgba(23,37,84,0.42)] cursor-grab transition-[top,left,right,border-radius,box-shadow] duration-200 ease-out';

  const navStyle: React.CSSProperties = isDragging
    ? {
        left: `${dragCoords.left}px`,
        top: `${dragCoords.top}px`,
        right: 'auto',
      }
    : clampedTopPx !== null
      ? {
          top: `${clampedTopPx}px`,
        }
      : {
          top: `${prefs.dockTopPct}%`,
          transform: 'translateY(-50%)',
        };

  return (
    <div data-convertic-widget="true">
      {/* Live Visual Caption Bar (Ayuda Auditiva + Lectura en Voz Alta) */}
      {(prefs.visualCaptions || speechState !== 'idle') && activeCaption && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Subtítulos y lectura visual en vivo"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[88] w-[min(600px,calc(100vw-6rem))] rounded-xl bg-brand-dark/95 text-white border border-accent/40 shadow-[0_14px_34px_-10px_rgba(15,23,42,0.6)] px-4 py-3 flex items-start justify-between gap-3 backdrop-blur-md"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Subtitles className="w-5 h-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-accent">
                {speechState === 'speaking'
                  ? 'Lectura en voz alta · Subtítulos'
                  : speechState === 'paused'
                    ? 'Lectura en pausa · Subtítulos'
                    : 'Subtítulo visual · Accesibilidad'}
              </p>
              <p className="text-[14px] leading-snug text-white font-medium break-words mt-0.5">
                {activeCaption}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {speechState !== 'idle' && (
              <button
                type="button"
                onClick={stopSpeech}
                aria-label="Detener lectura en voz alta"
                title="Detener lectura"
                className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveCaption('')}
              aria-label="Ocultar subtítulo"
              title="Ocultar"
              className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Draggable Edge-Snapping Accessibility Icon Rail */}
      <nav
        ref={navRef}
        id="barra-accesibilidad"
        onPointerDown={handleNavPointerDown}
        onClickCapture={handleNavClickCapture}
        onMouseEnter={() =>
          announceHover(isOpen ? 'Barra de accesibilidad' : 'Ayuda visual y auditiva')
        }
        onMouseLeave={cancelHoverAnnouncement}
        style={navStyle}
        aria-label="Barra de accesibilidad visual y auditiva"
        className={`fixed z-[85] flex flex-col items-center gap-1 bg-brand-dark/95 backdrop-blur-md p-1.5 select-none touch-none ${dockShapeClass}`}
      >
        {/* Toggle Button: Personita de Ayuda / Accesibilidad */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          onMouseEnter={() =>
            announceHover(
              isOpen ? 'Cerrar barra de accesibilidad' : 'Ayuda visual y auditiva'
            )
          }
          onFocus={() =>
            announceHover(
              isOpen ? 'Cerrar barra de accesibilidad' : 'Ayuda visual y auditiva'
            )
          }
          aria-expanded={isOpen}
          aria-controls="barra-accesibilidad-acciones"
          aria-label={
            isOpen
              ? 'Ocultar herramientas de accesibilidad'
              : 'Mostrar herramientas de ayuda visual y auditiva'
          }
          title={isOpen ? 'Ocultar ayuda de accesibilidad' : 'Ayuda visual y auditiva'}
          className={`${itemBaseClass} relative ${
            isOpen
              ? 'bg-accent text-brand-dark'
              : 'text-accent hover:bg-white/15 hover:text-white'
          }`}
        >
          {isOpen ? (
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          ) : (
            <UniversalAccessibilityIcon className="w-[22px] h-[22px]" />
          )}
          {!isOpen && hasActiveCustomizations && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 w-2 h-2 rounded-full bg-accent ring-2 ring-brand-dark"
            />
          )}
          {!isDragging && (
            <span className={tooltipClass}>
              {isOpen ? 'Cerrar accesibilidad' : 'Ayuda visual y auditiva'}
            </span>
          )}
        </button>

        {/* Expandable Inline Icon Actions */}
        {isOpen && (
          <div
            id="barra-accesibilidad-acciones"
            className="flex flex-col items-center gap-1 chat-msg-in"
          >
            <span aria-hidden="true" className="w-5 h-px bg-white/20 my-0.5" />

            {/* Ayuda Visual */}
            <button
              type="button"
              onClick={() => {
                if (prefs.fontScale < 140) adjustFontScale(10);
              }}
              onMouseEnter={() =>
                announceHover(
                  prefs.fontScale >= 140
                    ? 'Aumentar texto, tamaño máximo alcanzado'
                    : `Aumentar tamaño de texto, actual ${prefs.fontScale} por ciento`
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.fontScale >= 140
                    ? 'Aumentar texto, tamaño máximo alcanzado'
                    : `Aumentar tamaño de texto, actual ${prefs.fontScale} por ciento`
                )
              }
              aria-disabled={prefs.fontScale >= 140}
              aria-label={`Aumentar tamaño de texto (${prefs.fontScale}%)`}
              title={`Aumentar texto (${prefs.fontScale}%)`}
              className={`${itemBaseClass} text-[12px] sm:text-[13px] font-extrabold tracking-tight ${
                prefs.fontScale >= 140 ? 'opacity-35 cursor-not-allowed' : ''
              } ${
                prefs.fontScale > 100
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <span>A+</span>
              {!isDragging && (
                <span className={tooltipClass}>Aumentar texto ({prefs.fontScale}%)</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (prefs.fontScale > 80) adjustFontScale(-10);
              }}
              onMouseEnter={() =>
                announceHover(
                  prefs.fontScale <= 80
                    ? 'Disminuir texto, tamaño mínimo alcanzado'
                    : `Disminuir tamaño de texto, actual ${prefs.fontScale} por ciento`
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.fontScale <= 80
                    ? 'Disminuir texto, tamaño mínimo alcanzado'
                    : `Disminuir tamaño de texto, actual ${prefs.fontScale} por ciento`
                )
              }
              aria-disabled={prefs.fontScale <= 80}
              aria-label={`Disminuir tamaño de texto (${prefs.fontScale}%)`}
              title={`Disminuir texto (${prefs.fontScale}%)`}
              className={`${itemBaseClass} text-[12px] sm:text-[13px] font-extrabold tracking-tight ${
                prefs.fontScale <= 80 ? 'opacity-35 cursor-not-allowed' : ''
              } ${
                prefs.fontScale < 100
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <span>A-</span>
              {!isDragging && (
                <span className={tooltipClass}>Disminuir texto ({prefs.fontScale}%)</span>
              )}
            </button>

            <button
              type="button"
              onClick={cycleContrast}
              onMouseEnter={() => announceHover(contrastLabel)}
              onFocus={() => announceHover(contrastLabel)}
              aria-pressed={prefs.contrastMode !== 'normal'}
              aria-label={contrastLabel}
              title={contrastLabel}
              className={`${itemBaseClass} ${
                prefs.contrastMode !== 'normal'
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <Contrast className="w-[18px] h-[18px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>{contrastLabel}</span>}
            </button>

            <button
              type="button"
              onClick={() => setPrefs((prev) => ({ ...prev, grayscale: !prev.grayscale }))}
              onMouseEnter={() =>
                announceHover(
                  prefs.grayscale ? 'Desactivar escala de grises' : 'Escala de grises'
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.grayscale ? 'Desactivar escala de grises' : 'Escala de grises'
                )
              }
              aria-pressed={prefs.grayscale}
              aria-label="Activar o desactivar escala de grises"
              title="Escala de grises"
              className={`${itemBaseClass} ${
                prefs.grayscale
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>Escala de grises</span>}
            </button>

            <button
              type="button"
              onClick={() =>
                setPrefs((prev) => ({ ...prev, highlightLinks: !prev.highlightLinks }))
              }
              onMouseEnter={() =>
                announceHover(
                  prefs.highlightLinks ? 'Desactivar resaltado de enlaces' : 'Resaltar enlaces'
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.highlightLinks ? 'Desactivar resaltado de enlaces' : 'Resaltar enlaces'
                )
              }
              aria-pressed={prefs.highlightLinks}
              aria-label="Resaltar enlaces y foco"
              title="Resaltar enlaces"
              className={`${itemBaseClass} ${
                prefs.highlightLinks
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <Link2 className="w-[18px] h-[18px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>Resaltar enlaces</span>}
            </button>

            <button
              type="button"
              onClick={() =>
                setPrefs((prev) => ({ ...prev, readableSpacing: !prev.readableSpacing }))
              }
              onMouseEnter={() =>
                announceHover(
                  prefs.readableSpacing ? 'Desactivar lectura cómoda' : 'Lectura cómoda'
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.readableSpacing ? 'Desactivar lectura cómoda' : 'Lectura cómoda'
                )
              }
              aria-pressed={prefs.readableSpacing}
              aria-label="Lectura cómoda: mayor espaciado y sin animaciones"
              title="Lectura cómoda (espaciado y sin animaciones)"
              className={`${itemBaseClass} ${
                prefs.readableSpacing
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <Type className="w-[18px] h-[18px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>Lectura cómoda</span>}
            </button>

            <span aria-hidden="true" className="w-5 h-px bg-white/20 my-0.5" />

            {/* Ayuda Auditiva y Voz */}
            <button
              type="button"
              onClick={handleToggleSpeech}
              onMouseEnter={() => announceHover(speechLabel)}
              onFocus={() => announceHover(speechLabel)}
              aria-pressed={speechState !== 'idle'}
              aria-label={speechLabel}
              title={speechLabel}
              className={`${itemBaseClass} ${
                speechState !== 'idle'
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              {speechState === 'speaking' ? (
                <Pause className="w-[18px] h-[18px]" aria-hidden="true" />
              ) : (
                <Volume2 className="w-[18px] h-[18px]" aria-hidden="true" />
              )}
              {!isDragging && <span className={tooltipClass}>{speechLabel}</span>}
            </button>

            <button
              type="button"
              onClick={toggleVisualCaptions}
              onMouseEnter={() =>
                announceHover(
                  prefs.visualCaptions ? 'Desactivar subtítulos visuales' : 'Subtítulos visuales'
                )
              }
              onFocus={() =>
                announceHover(
                  prefs.visualCaptions ? 'Desactivar subtítulos visuales' : 'Subtítulos visuales'
                )
              }
              aria-pressed={prefs.visualCaptions}
              aria-label="Activar o desactivar subtítulos visuales en pantalla"
              title="Subtítulos visuales (ayuda auditiva)"
              className={`${itemBaseClass} ${
                prefs.visualCaptions
                  ? 'bg-accent text-brand-dark'
                  : 'text-white/95 hover:bg-white/15 hover:text-accent'
              }`}
            >
              <Subtitles className="w-[18px] h-[18px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>Subtítulos visuales</span>}
            </button>

            <span aria-hidden="true" className="w-5 h-px bg-white/20 my-0.5" />

            {/* Restablecer */}
            <button
              type="button"
              onClick={() => {
                if (hasActiveCustomizations) handleResetAll();
              }}
              onMouseEnter={() =>
                announceHover(
                  hasActiveCustomizations
                    ? 'Restablecer ajustes de accesibilidad'
                    : 'Restablecer ajustes, sin cambios activos'
                )
              }
              onFocus={() =>
                announceHover(
                  hasActiveCustomizations
                    ? 'Restablecer ajustes de accesibilidad'
                    : 'Restablecer ajustes, sin cambios activos'
                )
              }
              aria-disabled={!hasActiveCustomizations}
              aria-label="Restablecer ajustes de accesibilidad"
              title="Restablecer accesibilidad"
              className={`${itemBaseClass} text-white/85 hover:bg-white/15 hover:text-accent ${
                !hasActiveCustomizations ? 'opacity-35 cursor-not-allowed' : ''
              }`}
            >
              <RotateCcw className="w-[17px] h-[17px]" aria-hidden="true" />
              {!isDragging && <span className={tooltipClass}>Restablecer ajustes</span>}
            </button>
          </div>
        )}
      </nav>
    </div>
  );
}
