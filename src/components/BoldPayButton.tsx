import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PaymentRecord } from '../security/firestoreTramites';
import { parseCopAmount } from '../utils/billingCalc';
import {
  API_BASE_URL,
  resolveApiUrl,
  resolveSupabaseEdgeFunction,
  shouldUseSameOriginApi,
} from '../lib/apiUrl';
import { notifySiteActivity } from '../lib/activityNotifier';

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
          emailNotified?: boolean;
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

      const notifyFallbackIfNeeded = () => {
        if (data.emailNotified) return;
        notifySiteActivity({
          eventType: 'pago',
          title: `Inicio de pago en línea (${invoice.reference})`,
          summary: `Un usuario abrió el Botón de Pagos Bold para cancelar la factura ${invoice.reference}.`,
          details: [
            { label: 'Cédula / Documento', value: invoice.cedula },
            { label: 'Referencia', value: invoice.reference },
            { label: 'Concepto', value: invoice.concept || 'Pago institucional Fundación ULEP' },
            {
              label: 'Valor',
              value:
                resolvedAmountCop >= 1000
                  ? `$${Math.round(resolvedAmountCop).toLocaleString('es-CO')} COP`
                  : invoice.amount,
            },
            ...(data.orderId ? [{ label: 'Orden Bold', value: data.orderId }] : []),
          ],
          pagePath: '/tramites.html',
        });
      };

      try {
        document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
        const checkout = new window.BoldCheckout(checkoutParams);
        onCheckoutStarted?.(invoice, data.orderId);
        notifyFallbackIfNeeded();
        checkout.open();
      } catch {
        const redirectCheckout = new window.BoldCheckout({
          ...checkoutParams,
          renderMode: 'redirect',
        });
        onCheckoutStarted?.(invoice, data.orderId);
        notifyFallbackIfNeeded();
        redirectCheckout.open();
      }
    } catch {
      onError('Error de conexión al abrir la pasarela de pagos Bold. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleOpenBoldCheckout()}
      disabled={busy || disabled || resolvedAmountCop < 1000}
      className={`${
        fullWidth ? 'w-full' : ''
      } btn-pay min-h-[60px] px-8 py-4 text-base sm:text-lg shrink-0`}
    >
      {busy && <Loader2 className="w-5 h-5 text-white animate-spin shrink-0" />}
      <span>PAGAR</span>
    </button>
  );
}
