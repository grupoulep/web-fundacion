import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PaymentRecord } from '../security/firestoreTramites';
import { formatCopAmount, parseCopAmount } from '../utils/billingCalc';
import {
  API_BASE_URL,
  resolveApiUrl,
  resolveSupabaseEdgeFunction,
  shouldUseSameOriginApi,
} from '../lib/apiUrl';

const BOLD_BUTTON_SCRIPT_SRC = 'https://checkout.bold.co/library/boldPaymentButton.js';

interface BoldCheckoutConfig {
  orderId?: string;
  apiKey: string;
  currency?: string;
  amount?: string;
  integritySignature?: string;
  description?: string;
  redirectionUrl?: string;
  originUrl?: string;
  renderMode?: 'embedded' | 'redirect';
}

interface SignedBoldInvoiceConfig extends BoldCheckoutConfig {
  orderId: string;
  apiKey: string;
  currency: string;
  amount: string;
  integritySignature: string;
}

interface BoldCheckoutInstance {
  open: () => void;
}

type BoldCheckoutConstructor = new (config: BoldCheckoutConfig) => BoldCheckoutInstance;

declare global {
  interface Window {
    BoldCheckout?: BoldCheckoutConstructor;
  }
}

let boldScriptPromise: Promise<boolean> | null = null;

function loadBoldPaymentButtonScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (typeof window.BoldCheckout === 'function') return Promise.resolve(true);
  if (boldScriptPromise) return boldScriptPromise;

  boldScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector(
      `script[src="${BOLD_BUTTON_SCRIPT_SRC}"]`
    ) as HTMLScriptElement | null;

    if (existing) {
      if (typeof window.BoldCheckout === 'function') {
        resolve(true);
        return;
      }
      const onExistingLoad = () => resolve(typeof window.BoldCheckout === 'function');
      const onExistingError = () => {
        boldScriptPromise = null;
        resolve(false);
      };
      existing.addEventListener('load', onExistingLoad, { once: true });
      existing.addEventListener('error', onExistingError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = BOLD_BUTTON_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(typeof window.BoldCheckout === 'function');
    script.onerror = () => {
      boldScriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return boldScriptPromise;
}

interface BoldPayButtonProps {
  invoice: PaymentRecord;
  amountCop: number;
  disabled?: boolean;
  fullWidth?: boolean;
  onError: (message: string) => void;
  onClearError: () => void;
  onCheckoutStarted?: (invoice: PaymentRecord, orderId: string) => void;
}

function BoldMarkIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="28" height="28" rx="7" fill="#FFFFFF" fillOpacity="0.14" />
      <path
        d="M9.5 7.5h4.8c2.4 0 4 1.2 4 3.2 0 1.3-.7 2.3-1.9 2.7 1.5.4 2.4 1.6 2.4 3.2 0 2.3-1.8 3.9-4.5 3.9H9.5V7.5zm4.4 5.1c1.1 0 1.8-.6 1.8-1.5 0-.9-.7-1.5-1.8-1.5h-1.8v3h1.8zm.3 5.7c1.3 0 2.1-.6 2.1-1.7 0-1.1-.8-1.7-2.1-1.7h-2.1v3.4h2.1z"
        fill="#FFFFFF"
      />
      <circle cx="20.8" cy="19.2" r="2.3" fill="#FF2947" />
    </svg>
  );
}

export default function BoldPayButton({
  invoice,
  amountCop,
  disabled = false,
  fullWidth = false,
  onError,
  onClearError,
  onCheckoutStarted,
}: BoldPayButtonProps) {
  const [busy, setBusy] = useState(false);

  // Preload official Bold Botón de Pagos script while the invoice is visible
  useEffect(() => {
    void loadBoldPaymentButtonScript();
  }, []);

  const resolvedAmountCop =
    Number.isFinite(amountCop) && amountCop > 0
      ? Math.round(amountCop)
      : parseCopAmount(invoice.amount);

  const handleOpenBoldCheckout = async () => {
    if (busy || disabled) return;
    onClearError();

    if (resolvedAmountCop < 1000) {
      onError(
        'Esta factura no tiene un valor válido (mínimo $1.000 COP) para enviarla a la pasarela Bold.'
      );
      return;
    }

    setBusy(true);
    try {
      const requestPayload = JSON.stringify({
        invoiceId: invoice.id,
        storageMode: invoice.storageMode,
        cedula: invoice.cedula,
        reference: invoice.reference,
        amount: invoice.amount,
        amountCop: resolvedAmountCop,
        concept: invoice.concept,
      });

      const parseCheckoutResponse = async (res: Response) => {
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('application/json')) {
          return { ok: false, isJson: false, status: res.status, data: null };
        }
        const json = (await res.json()) as {
          apiKey?: string;
          orderId?: string;
          amount?: string;
          currency?: string;
          integritySignature?: string;
          description?: string;
          redirectionUrl?: string;
          originUrl?: string;
          code?: string;
          error?: string;
        };
        return { ok: res.ok, isJson: true, status: res.status, data: json };
      };

      const tryPrimaryCheckoutConfig = async () => {
        try {
          const primaryRes = await fetch(resolveApiUrl('/api/bold/checkout-config'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: requestPayload,
          });
          return await parseCheckoutResponse(primaryRes);
        } catch {
          return null;
        }
      };

      const trySupabaseEdgeCheckoutConfig = async () => {
        const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
        if (!edgeFn) return null;
        try {
          const edgeRes = await fetch(edgeFn.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: edgeFn.anonKey,
              Authorization: `Bearer ${edgeFn.anonKey}`,
            },
            body: requestPayload,
          });
          return await parseCheckoutResponse(edgeRes);
        } catch {
          return null;
        }
      };

      const isSignedCheckoutValid = (
        result: Awaited<ReturnType<typeof parseCheckoutResponse>> | null
      ) =>
        Boolean(
          result?.ok &&
            result.data?.apiKey &&
            result.data?.orderId &&
            result.data?.amount &&
            result.data?.integritySignature
        );

      const fetchSignedCheckoutConfig = async () => {
        const preferSupabaseEdge =
          !shouldUseSameOriginApi() && Boolean(resolveSupabaseEdgeFunction('bold-checkout-config'));

        if (preferSupabaseEdge) {
          const edgeResult = await trySupabaseEdgeCheckoutConfig();
          if (isSignedCheckoutValid(edgeResult)) {
            return edgeResult;
          }
          const primaryResult = await tryPrimaryCheckoutConfig();
          if (isSignedCheckoutValid(primaryResult)) {
            return primaryResult;
          }
          let edgeStatus = edgeResult?.status ?? 0;
          if (!edgeResult) {
            const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
            if (edgeFn) {
              try {
                // Preflight-free GET avoids browser OPTIONS rejection on Supabase 404 gateway responses
                const probeRes = await fetch(edgeFn.url, { method: 'GET' });
                edgeStatus = probeRes.status;
              } catch {
                // Ignore genuine offline/network failure
              }
            }
          }
          if (edgeStatus === 404) {
            return {
              ok: false,
              isJson: true,
              status: 404,
              data: {
                code: 'EDGE_NOT_DEPLOYED',
                error:
                  'Falta desplegar la función bold-checkout-config en Supabase (configura SUPABASE_ACCESS_TOKEN, BOLD_API_KEY y BOLD_SECRET_KEY en GitHub Secrets y vuelve a desplegar) para activar el botón de pagos Bold en este dominio.',
              },
            };
          }
          if (edgeResult?.isJson) {
            return edgeResult;
          }
          return primaryResult ?? edgeResult;
        }

        const primaryResult = await tryPrimaryCheckoutConfig();
        if (isSignedCheckoutValid(primaryResult)) {
          return primaryResult;
        }

        const shouldTryEdgeFallback =
          !primaryResult ||
          !primaryResult.isJson ||
          primaryResult.status === 404 ||
          primaryResult.status === 405 ||
          primaryResult.status === 503 ||
          primaryResult.data?.code === 'BOLD_NOT_CONFIGURED';

        if (shouldTryEdgeFallback) {
          const edgeResult = await trySupabaseEdgeCheckoutConfig();
          if (isSignedCheckoutValid(edgeResult)) {
            return edgeResult;
          }
          if (!primaryResult?.isJson && edgeResult?.isJson) {
            return edgeResult;
          }
        }

        return primaryResult;
      };

      const [configResult, scriptLoaded] = await Promise.all([
        fetchSignedCheckoutConfig(),
        loadBoldPaymentButtonScript(),
      ]);

      if (!configResult || !configResult.isJson) {
        if (
          !shouldUseSameOriginApi() &&
          !API_BASE_URL &&
          !resolveSupabaseEdgeFunction('bold-checkout-config')
        ) {
          onError(
            'Este despliegue estático no recibió VITE_SUPABASE_URL ni VITE_SUPABASE_ANON_KEY en el build de GitHub Actions. Guárdalas en GitHub → Settings → Secrets → Actions (Repository secrets) y vuelve a desplegar.'
          );
          return;
        }
        onError('No se pudo conectar con el servidor de pagos Bold. Intenta nuevamente.');
        return;
      }

      const data = configResult.data;
      if (
        !configResult.ok ||
        !data?.apiKey ||
        !data?.orderId ||
        !data?.amount ||
        !data?.integritySignature
      ) {
        onError(
          data?.error ||
            'No se pudo preparar el pago con el valor exacto en Bold. Verifica la configuración e intenta nuevamente.'
        );
        return;
      }

      if (!scriptLoaded || typeof window.BoldCheckout !== 'function') {
        onError(
          'No se pudo cargar la pasarela de Bold en tu navegador. Verifica tu conexión o desactiva bloqueadores e intenta nuevamente.'
        );
        return;
      }

      const checkoutParams: SignedBoldInvoiceConfig = {
        orderId: data.orderId,
        apiKey: data.apiKey,
        currency: data.currency || 'COP',
        amount: data.amount,
        integritySignature: data.integritySignature,
        description: data.description || `Factura ${invoice.reference}`,
        renderMode: 'embedded',
      };

      if (data.redirectionUrl) {
        checkoutParams.redirectionUrl = data.redirectionUrl;
      }
      if (data.originUrl) {
        checkoutParams.originUrl = data.originUrl;
      }

      try {
        document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
        const checkout = new window.BoldCheckout(checkoutParams);
        onCheckoutStarted?.(invoice, data.orderId);
        checkout.open();
      } catch {
        const redirectCheckout = new window.BoldCheckout({
          ...checkoutParams,
          renderMode: 'redirect',
        });
        onCheckoutStarted?.(invoice, data.orderId);
        redirectCheckout.open();
      }
    } catch {
      onError('Error de conexión al abrir la pasarela de pagos Bold. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  const buttonLabel =
    resolvedAmountCop >= 1000
      ? `Pagar ${formatCopAmount(resolvedAmountCop)} con Bold`
      : 'Pagar con Bold';

  return (
    <button
      type="button"
      onClick={() => void handleOpenBoldCheckout()}
      disabled={busy || disabled || resolvedAmountCop < 1000}
      className={`${
        fullWidth ? 'w-full' : ''
      } inline-flex items-center justify-center gap-2.5 min-h-[52px] px-6 py-3 rounded-xl bg-[#121E6C] hover:bg-[#1B2B8F] active:scale-[0.99] disabled:opacity-60 text-white text-sm sm:text-base font-bold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2947] focus-visible:ring-offset-2`}
    >
      {busy ? (
        <Loader2 className="w-5 h-5 text-white animate-spin shrink-0" />
      ) : (
        <BoldMarkIcon className="w-6 h-6 shrink-0" />
      )}
      <span className="tabular-nums">{busy ? 'Abriendo pasarela Bold...' : buttonLabel}</span>
    </button>
  );
}
