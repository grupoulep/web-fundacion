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
  home: 'La Fundación ULEP | Cursos, Campus Virtual y Alianzas',
  estudiantes: 'Estudiantes y Cursos | La Fundación ULEP',
  cursos: 'Cursos | La Fundación ULEP',
  empresa: 'Empresas y Convenios | La Fundación ULEP',
  tramites: 'Trámites en Línea y Pagos Bold | La Fundación ULEP',
  transparencia: 'Transparencia | La Fundación ULEP',
  pqrs: 'PQRS | La Fundación ULEP',
  'preguntas-frecuentes': 'Preguntas Frecuentes | La Fundación ULEP',
  donaciones: 'Donaciones | La Fundación ULEP',
  campus: 'Campus Virtual | La Fundación ULEP',
  'politica-privacidad': 'Política de Privacidad | La Fundación ULEP',
  'terminos-de-uso': 'Términos de Uso | La Fundación ULEP',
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

function buildCleanRootUrl(): string {
  // Always keep address bar strictly at the clean origin root (/) without subpaths or hashes
  return '/';
}

let currentState: VirtualRouteState = (() => {
  if (typeof window === 'undefined') {
    return { page: 'home', hash: '', search: '', nonce: 0 };
  }
  const initialPathPage = resolvePageKeyFromPathname(window.location.pathname) ?? 'home';
  const rawSearch = window.location.search || '';
  const rawHash = window.location.hash || '';
  const resolved = detectBoldReturnRoute(initialPathPage, rawSearch, rawHash);
  return {
    page: resolved.page,
    hash: resolved.hash,
    search: rawSearch,
    nonce: 1,
  };
})();

const listeners = new Set<(state: VirtualRouteState) => void>();

function notifyListeners() {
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
  const normalizedHash = rawHash ? (rawHash.startsWith('#') ? rawHash : `#${rawHash}`) : '';
  currentState = {
    ...currentState,
    hash: normalizedHash,
    nonce: currentState.nonce + 1,
  };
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

  // Pure in-page anchor click
  if (trimmed.startsWith('#')) {
    const hashId = trimmed.slice(1);
    if (currentState.page === 'tramites' && TRAMITES_HASH_IDS.has(hashId)) {
      updateVirtualHash(trimmed);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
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

  return () => {
    document.removeEventListener('click', handleDocumentClick);
    window.removeEventListener('popstate', handlePopState);
  };
}
