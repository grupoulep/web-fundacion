export type VirtualPageKey =
  | 'home'
  | 'estudiantes'
  | 'cursos'
  | 'empresa'
  | 'tramites'
  | 'transparencia'
  | 'pqrs'
  | 'preguntas-frecuentes'
  | 'donaciones'
  | 'campus'
  | 'politica-privacidad'
  | 'terminos-de-uso';

export interface VirtualRouteState {
  page: VirtualPageKey;
  hash: string;
  search: string;
  nonce: number;
}

const PAGE_TITLES: Record<VirtualPageKey, string> = {
  home: 'Fundación ULEP | Cursos, Campus Virtual y Alianzas',
  estudiantes: 'Estudiantes y Cursos | Fundación ULEP',
  cursos: 'Cursos | Fundación ULEP',
  empresa: 'Empresas y Convenios | Fundación ULEP',
  tramites: 'Trámites en Línea y Pagos Bold | Fundación ULEP',
  transparencia: 'Transparencia | Fundación ULEP',
  pqrs: 'PQRS | Fundación ULEP',
  'preguntas-frecuentes': 'Preguntas Frecuentes | Fundación ULEP',
  donaciones: 'Donaciones | Fundación ULEP',
  campus: 'Campus Virtual | Fundación ULEP',
  'politica-privacidad': 'Política de Privacidad | Fundación ULEP',
  'terminos-de-uso': 'Términos de Uso | Fundación ULEP',
};

const TRAMITES_HASH_IDS = new Set([
  'consulta-pagos',
  'paz-y-salvo',
  'donaciones',
  'pqrs',
  'preguntas-frecuentes',
]);

function normalizePathname(rawPathname: string): string {
  const cleaned = rawPathname
    .replace(/^\/+/, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
  return cleaned || '/';
}

export function resolvePageKeyFromPathname(rawPathname: string): VirtualPageKey | null {
  const path = normalizePathname(rawPathname);
  const file = path.split('/').pop() || '';
  switch (file) {
    case '':
    case 'index.html':
      return 'home';
    case 'estudiantes.html':
    case 'estudiantes':
      return 'estudiantes';
    case 'cursos.html':
    case 'cursos':
      return 'cursos';
    case 'empresa.html':
    case 'empresa':
      return 'empresa';
    case 'tramites.html':
    case 'tramites':
      return 'tramites';
    case 'transparencia.html':
    case 'transparencia':
      return 'transparencia';
    case 'pqrs.html':
    case 'pqrs':
      return 'pqrs';
    case 'preguntas-frecuentes.html':
    case 'preguntas-frecuentes':
      return 'preguntas-frecuentes';
    case 'donaciones.html':
    case 'donaciones':
      return 'donaciones';
    case 'campus.html':
    case 'campus':
      return 'campus';
    case 'politica-privacidad.html':
    case 'politica-privacidad':
      return 'politica-privacidad';
    case 'terminos-de-uso.html':
    case 'terminos-de-uso':
      return 'terminos-de-uso';
    default:
      return null;
  }
}

const INITIAL_AUTH_REDIRECT_ERROR: string = (() => {
  if (typeof window === 'undefined') return '';
  try {
    const searchParams = new URLSearchParams(window.location.search || '');
    const hashRaw = (window.location.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(hashRaw);
    return (
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error') ||
      ''
    ).trim();
  } catch {
    return '';
  }
})();

export function getInitialAuthRedirectError(): string {
  return INITIAL_AUTH_REDIRECT_ERROR;
}

function hasAuthCallbackInLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const search = window.location.search || '';
  const hash = window.location.hash || '';
  return (
    /(?:^|[?&])(code|oobCode|state|token_hash|type|error|error_description)=/i.test(search) ||
    /(?:^|[#&])(access_token|refresh_token|id_token|error|error_description)=/i.test(hash)
  );
}

function detectBoldReturnRoute(
  fallbackPage: VirtualPageKey,
  search: string,
  hash: string
): { page: VirtualPageKey; hash: string } {
  if (!search) return { page: fallbackPage, hash };
  const params = new URLSearchParams(search);
  const boldOrderId = (params.get('bold-order-id') || '').trim().toUpperCase();
  const hasBoldReturn =
    params.get('bold_return') === '1' ||
    params.get('bold_donation') === '1' ||
    Boolean(params.get('bold-tx-status')) ||
    Boolean(boldOrderId);

  if (!hasBoldReturn) return { page: fallbackPage, hash };

  const isDonation =
    params.get('bold_donation') === '1' || boldOrderId.startsWith('DON-ULEP-');
  return {
    page: 'tramites',
    hash: isDonation ? '#donaciones' : '#consulta-pagos',
  };
}

const NAV_ROUTE_STORAGE_KEY = 'ulep_virtual_route_v1';
const NAV_SCROLL_STORAGE_KEY = 'ulep_virtual_scroll_v1';

const VALID_PAGE_KEYS = new Set<VirtualPageKey>([
  'home',
  'estudiantes',
  'cursos',
  'empresa',
  'tramites',
  'transparencia',
  'pqrs',
  'preguntas-frecuentes',
  'donaciones',
  'campus',
  'politica-privacidad',
  'terminos-de-uso',
]);

interface PersistedRoutePayload {
  page: VirtualPageKey;
  hash: string;
}

interface PersistedScrollPayload {
  key: string;
  y: number;
}

function makeScrollKey(page: VirtualPageKey, hash: string): string {
  return `${page}|${hash || ''}`;
}

function savePersistedRoute(state: VirtualRouteState): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedRoutePayload = {
      page: state.page,
      hash: state.hash || '',
    };
    window.sessionStorage.setItem(NAV_ROUTE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage privacy/quota errors
  }
}

function loadPersistedRoute(): PersistedRoutePayload | null {
  if (typeof window === 'undefined') return null;

  try {
    const historyRoute = (
      window.history.state as { virtualRoute?: Partial<VirtualRouteState> } | null
    )?.virtualRoute;
    if (historyRoute?.page && VALID_PAGE_KEYS.has(historyRoute.page)) {
      return {
        page: historyRoute.page,
        hash: typeof historyRoute.hash === 'string' ? historyRoute.hash : '',
      };
    }
  } catch {
    // Ignore history state access errors
  }

  try {
    const raw = window.sessionStorage.getItem(NAV_ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedRoutePayload>;
    if (parsed.page && VALID_PAGE_KEYS.has(parsed.page)) {
      return {
        page: parsed.page,
        hash: typeof parsed.hash === 'string' ? parsed.hash : '',
      };
    }
  } catch {
    // Ignore storage parse errors
  }
  return null;
}

function savePersistedScroll(page: VirtualPageKey, hash: string, y: number): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedScrollPayload = {
      key: makeScrollKey(page, hash),
      y: Math.max(0, Math.round(y)),
    };
    window.sessionStorage.setItem(NAV_SCROLL_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

function loadPersistedScroll(page: VirtualPageKey, hash: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(NAV_SCROLL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedScrollPayload>;
    if (
      parsed.key === makeScrollKey(page, hash) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y) &&
      parsed.y >= 0
    ) {
      return parsed.y;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function buildCleanRootUrl(): string {
  // Always keep address bar strictly at the clean origin root (/) without subpaths or hashes
  return '/';
}

let pendingReloadScrollY: number | null = null;
let cancelActiveScrollRestore: (() => void) | null = null;

function stopActiveScrollRestore(): void {
  if (cancelActiveScrollRestore) {
    cancelActiveScrollRestore();
    cancelActiveScrollRestore = null;
  }
}

let currentState: VirtualRouteState = (() => {
  if (typeof window === 'undefined') {
    return { page: 'home', hash: '', search: '', nonce: 0 };
  }
  const initialPathPage = resolvePageKeyFromPathname(window.location.pathname) ?? 'home';
  const rawSearch = window.location.search || '';
  const rawHash = window.location.hash || '';
  const boldResolved = detectBoldReturnRoute(initialPathPage, rawSearch, rawHash);

  const hasExplicitUrlTarget =
    initialPathPage !== 'home' ||
    Boolean(rawHash) ||
    boldResolved.page !== initialPathPage ||
    boldResolved.hash !== rawHash;

  if (!hasExplicitUrlTarget) {
    const persisted = loadPersistedRoute();
    if (persisted) {
      const savedY = loadPersistedScroll(persisted.page, persisted.hash);
      if (savedY !== null && savedY > 0) {
        pendingReloadScrollY = savedY;
      }
      return {
        page: persisted.page,
        hash: persisted.hash,
        search: rawSearch,
        nonce: 1,
      };
    }
  }

  const savedY = loadPersistedScroll(boldResolved.page, boldResolved.hash);
  if (savedY !== null && savedY > 0) {
    pendingReloadScrollY = savedY;
  }

  return {
    page: boldResolved.page,
    hash: boldResolved.hash,
    search: rawSearch,
    nonce: 1,
  };
})();

const listeners = new Set<(state: VirtualRouteState) => void>();

function notifyListeners() {
  savePersistedRoute(currentState);
  if (typeof document !== 'undefined') {
    document.title = PAGE_TITLES[currentState.page] || PAGE_TITLES.home;
  }
  for (const listener of listeners) {
    listener(currentState);
  }
}

export function getCurrentVirtualRoute(): VirtualRouteState {
  return currentState;
}

export function setInitialVirtualPageIfHome(page: VirtualPageKey): void {
  if (typeof window === 'undefined') return;
  const resolved = detectBoldReturnRoute(
    page === 'home' && currentState.page !== 'home' ? currentState.page : page,
    currentState.search,
    currentState.hash
  );
  currentState = {
    ...currentState,
    page: resolved.page,
    hash: resolved.hash,
  };
  savePersistedRoute(currentState);
  if (typeof document !== 'undefined') {
    document.title = PAGE_TITLES[currentState.page] || PAGE_TITLES.home;
  }
}

export function subscribeVirtualRoute(
  listener: (state: VirtualRouteState) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateVirtualHash(rawHash: string): void {
  stopActiveScrollRestore();
  pendingReloadScrollY = null;
  const normalizedHash = rawHash ? (rawHash.startsWith('#') ? rawHash : `#${rawHash}`) : '';
  currentState = {
    ...currentState,
    hash: normalizedHash,
    nonce: currentState.nonce + 1,
  };
  savePersistedRoute(currentState);
  savePersistedScroll(currentState.page, currentState.hash, 0);
  if (typeof window !== 'undefined' && !hasAuthCallbackInLocation()) {
    window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
  }
  notifyListeners();
}

export function clearVirtualSearchParams(): void {
  if (!currentState.search) return;
  currentState = {
    ...currentState,
    search: '',
  };
  if (typeof window !== 'undefined' && !hasAuthCallbackInLocation()) {
    window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
  }
}

export function restorePendingReloadScroll(): boolean {
  if (typeof window === 'undefined') return false;
  if (pendingReloadScrollY === null) return false;

  const targetY = pendingReloadScrollY;
  pendingReloadScrollY = null;
  stopActiveScrollRestore();

  let cancelled = false;
  let timerId: number | null = null;
  let attempts = 0;
  const maxAttempts = 24;

  const abortOnUserInteraction = () => {
    cancelled = true;
    cleanup();
  };

  const cleanup = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    window.removeEventListener('wheel', abortOnUserInteraction);
    window.removeEventListener('touchstart', abortOnUserInteraction);
    window.removeEventListener('keydown', abortOnUserInteraction);
  };

  window.addEventListener('wheel', abortOnUserInteraction, { passive: true });
  window.addEventListener('touchstart', abortOnUserInteraction, { passive: true });
  window.addEventListener('keydown', abortOnUserInteraction, { passive: true });
  cancelActiveScrollRestore = () => {
    cancelled = true;
    cleanup();
  };

  const applyScroll = () => {
    if (cancelled) return;
    window.scrollTo({ top: targetY, behavior: 'auto' });
    const maxScrollable = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    );
    const closeEnough =
      Math.abs(window.scrollY - targetY) <= 4 ||
      (maxScrollable > 0 && targetY >= maxScrollable && window.scrollY >= maxScrollable - 4);

    attempts += 1;
    if (!closeEnough && attempts < maxAttempts) {
      timerId = window.setTimeout(applyScroll, 50);
    } else {
      cleanup();
      cancelActiveScrollRestore = null;
    }
  };

  window.requestAnimationFrame(applyScroll);
  return true;
}

export function scrollToVirtualHash(rawHash: string): void {
  if (typeof window === 'undefined' || !rawHash) return;
  const targetId = rawHash.replace(/^#/, '');
  if (!targetId) return;

  const tryScroll = (attempt = 0) => {
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (attempt < 12) {
      window.setTimeout(() => tryScroll(attempt + 1), 60);
    }
  };
  window.requestAnimationFrame(() => tryScroll(0));
}

export function navigateVirtual(
  rawHref: string,
  options?: { replace?: boolean }
): boolean {
  if (typeof window === 'undefined') return false;
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed === '#') return false;

  stopActiveScrollRestore();
  pendingReloadScrollY = null;

  // Pure in-page anchor click
  if (trimmed.startsWith('#')) {
    const hashId = trimmed.slice(1);
    if (currentState.page === 'tramites' && TRAMITES_HASH_IDS.has(hashId)) {
      updateVirtualHash(trimmed);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    currentState = {
      ...currentState,
      hash: trimmed,
      nonce: currentState.nonce + 1,
    };
    savePersistedRoute(currentState);
    scrollToVirtualHash(trimmed);
    if (!hasAuthCallbackInLocation()) {
      window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
    }
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, window.location.href);
  } catch {
    return false;
  }

  if (parsed.origin !== window.location.origin) {
    return false;
  }

  const targetPage = resolvePageKeyFromPathname(parsed.pathname);
  if (!targetPage) {
    return false;
  }

  const samePage = targetPage === currentState.page;
  const nextState: VirtualRouteState = {
    page: targetPage,
    hash: parsed.hash || '',
    search: parsed.search || '',
    nonce: currentState.nonce + 1,
  };
  currentState = nextState;
  savePersistedRoute(nextState);
  savePersistedScroll(nextState.page, nextState.hash, 0);

  if (!hasAuthCallbackInLocation()) {
    if (options?.replace) {
      window.history.replaceState({ virtualRoute: nextState }, '', buildCleanRootUrl());
    } else {
      window.history.pushState({ virtualRoute: nextState }, '', buildCleanRootUrl());
    }
  }

  notifyListeners();

  if (nextState.hash && !(targetPage === 'tramites' && TRAMITES_HASH_IDS.has(nextState.hash.replace(/^#/, '')))) {
    scrollToVirtualHash(nextState.hash);
  } else if (!samePage || nextState.hash) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  return true;
}

export function installGlobalCleanUrlRouter(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }

  savePersistedRoute(currentState);

  if (!hasAuthCallbackInLocation()) {
    window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
  } else {
    // Allow OAuth/PKCE/Magic Link handlers enough time to exchange tokens, then clean the URL bar
    window.setTimeout(() => {
      if (window.location.pathname !== '/' || window.location.hash || window.location.search) {
        window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
      }
    }, 3500);
  }

  let scrollSaveTimer: number | null = null;
  const persistCurrentScrollNow = () => {
    // Do not overwrite saved scroll while an initial reload restore is still pending/running
    if (pendingReloadScrollY !== null || cancelActiveScrollRestore !== null) return;
    savePersistedScroll(currentState.page, currentState.hash, window.scrollY);
  };

  const handleWindowScroll = () => {
    if (scrollSaveTimer !== null) {
      window.clearTimeout(scrollSaveTimer);
    }
    scrollSaveTimer = window.setTimeout(() => {
      scrollSaveTimer = null;
      persistCurrentScrollNow();
    }, 120);
  };

  const handlePageLeave = () => {
    savePersistedRoute(currentState);
    if (pendingReloadScrollY === null && cancelActiveScrollRestore === null) {
      savePersistedScroll(currentState.page, currentState.hash, window.scrollY);
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      handlePageLeave();
    }
  };

  const handleDocumentClick = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const target = event.target as HTMLElement | null;
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;

    if (
      anchor.hasAttribute('download') ||
      (anchor.target && anchor.target.toLowerCase() !== '_self')
    ) {
      return;
    }

    const rawHref = (anchor.getAttribute('href') || '').trim();
    if (
      !rawHref ||
      rawHref === '#' ||
      /^(mailto:|tel:|javascript:|vbscript:|data:)/i.test(rawHref)
    ) {
      return;
    }

    const handled = navigateVirtual(rawHref);
    if (handled) {
      event.preventDefault();
    }
  };

  const handlePopState = (event: PopStateEvent) => {
    stopActiveScrollRestore();
    pendingReloadScrollY = null;
    const stored = (event.state as { virtualRoute?: VirtualRouteState } | null)?.virtualRoute;
    if (stored && stored.page) {
      currentState = {
        ...stored,
        nonce: currentState.nonce + 1,
      };
      notifyListeners();
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (!hasAuthCallbackInLocation()) {
      window.history.replaceState({ virtualRoute: currentState }, '', buildCleanRootUrl());
    }
  };

  document.addEventListener('click', handleDocumentClick);
  window.addEventListener('popstate', handlePopState);
  window.addEventListener('scroll', handleWindowScroll, { passive: true });
  window.addEventListener('pagehide', handlePageLeave);
  window.addEventListener('beforeunload', handlePageLeave);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    if (scrollSaveTimer !== null) {
      window.clearTimeout(scrollSaveTimer);
      scrollSaveTimer = null;
    }
    stopActiveScrollRestore();
    document.removeEventListener('click', handleDocumentClick);
    window.removeEventListener('popstate', handlePopState);
    window.removeEventListener('scroll', handleWindowScroll);
    window.removeEventListener('pagehide', handlePageLeave);
    window.removeEventListener('beforeunload', handlePageLeave);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
