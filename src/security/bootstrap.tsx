import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  getCurrentVirtualRoute,
  installGlobalCleanUrlRouter,
  resolvePageKeyFromPathname,
  restorePendingReloadScroll,
  scrollToVirtualHash,
  setInitialVirtualPageIfHome,
  subscribeVirtualRoute,
  type VirtualPageKey,
  type VirtualRouteState,
} from './navigation';
import { enforceHttps } from './security';
import '../styles/index.css';

const LAZY_PAGES: Record<
  VirtualPageKey,
  React.LazyExoticComponent<React.ComponentType>
> = {
  home: lazy(() => import('../pages/HomePage.tsx')),
  estudiantes: lazy(() => import('../pages/EstudiantesPage.tsx')),
  cursos: lazy(() => import('../pages/CursosPage.tsx')),
  empresa: lazy(() => import('../pages/EmpresaPage.tsx')),
  tramites: lazy(() => import('../pages/TramitesPage.tsx')),
  transparencia: lazy(() => import('../pages/TransparenciaPage.tsx')),
  pqrs: lazy(() => import('../pages/PqrsPage.tsx')),
  'preguntas-frecuentes': lazy(() => import('../pages/PreguntasFrecuentesPage.tsx')),
  donaciones: lazy(() => import('../pages/DonacionesPage.tsx')),
  campus: lazy(() => import('../pages/CampusPage.tsx')),
  'politica-privacidad': lazy(() => import('../pages/PrivacyPolicyPage.tsx')),
  'terminos-de-uso': lazy(() => import('../pages/TermsOfUsePage.tsx')),
};

function inferInitialKeyFromComponent(PageComponent: React.ComponentType): VirtualPageKey {
  if (typeof window !== 'undefined') {
    const byPath = resolvePageKeyFromPathname(window.location.pathname);
    if (byPath && byPath !== 'home') {
      return byPath;
    }
  }
  const rawName = (PageComponent.displayName || PageComponent.name || '').toLowerCase();
  if (rawName.includes('estudiantes')) return 'estudiantes';
  if (rawName.includes('cursos')) return 'cursos';
  if (rawName.includes('empresa')) return 'empresa';
  if (rawName.includes('tramites')) return 'tramites';
  if (rawName.includes('transparencia')) return 'transparencia';
  if (rawName.includes('pqrs')) return 'pqrs';
  if (rawName.includes('preguntas')) return 'preguntas-frecuentes';
  if (rawName.includes('donaciones')) return 'donaciones';
  if (rawName.includes('campus')) return 'campus';
  if (rawName.includes('privacy')) return 'politica-privacidad';
  if (rawName.includes('terms')) return 'terminos-de-uso';
  return 'home';
}

function RouteScrollSync({ route }: { route: VirtualRouteState }) {
  useEffect(() => {
    const restoredScroll = restorePendingReloadScroll();
    if (!restoredScroll && route.hash && route.page !== 'tramites') {
      scrollToVirtualHash(route.hash);
    }
  }, [route.page, route.hash, route.nonce]);

  return null;
}

function CleanUrlAppShell({
  InitialComponent,
  initialPageKey,
}: {
  InitialComponent: React.ComponentType;
  initialPageKey: VirtualPageKey;
}) {
  const [route, setRoute] = useState<VirtualRouteState>(() => getCurrentVirtualRoute());

  useEffect(() => {
    const unsubscribe = subscribeVirtualRoute((nextState) => {
      setRoute(nextState);
    });
    const uninstall = installGlobalCleanUrlRouter();
    return () => {
      unsubscribe();
      uninstall();
    };
  }, []);

  if (route.page === initialPageKey) {
    return (
      <>
        <InitialComponent />
        <RouteScrollSync route={route} />
      </>
    );
  }

  const LazyPage = LAZY_PAGES[route.page] ?? LAZY_PAGES.home;
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-brand/25 border-t-brand animate-spin" />
        </div>
      }
    >
      <LazyPage />
      <RouteScrollSync route={route} />
    </Suspense>
  );
}

/**
 * Shared secure entry bootstrap used by all pages.
 * Keeps browser URL cleanly at the root domain (/) across all page & section transitions.
 */
export function mountPage(PageComponent: React.ComponentType): void {
  enforceHttps();
  const initialPageKey = inferInitialKeyFromComponent(PageComponent);
  setInitialVirtualPageIfHome(initialPageKey);

  const rootElement = document.getElementById('root');
  if (!rootElement) return;
  createRoot(rootElement).render(
    <React.StrictMode>
      <CleanUrlAppShell InitialComponent={PageComponent} initialPageKey={initialPageKey} />
    </React.StrictMode>
  );
}
