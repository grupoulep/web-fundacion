import React, { useEffect, useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import {
  getBillingSettingsFromFirestore,
  type PaymentRecord,
} from '../security/firestoreTramites';
import { sanitizeBoldPublicApiKey } from '../utils/billingCalc';
import { resolveApiUrl } from '../lib/apiUrl';

const BOLD_BUTTON_SCRIPT_SRC = 'https://checkout.bold.co/library/boldPaymentButton.js';

interface BoldCheckoutConfig {
  orderId?: string;
  apiKey: string;
  currency?: string;
  amount?: string;
  integritySignature?: string;
  description?: string;
  redirectionUrl?: string;
  renderMode?: 'embedded' | 'redirect';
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

function isAllowedBoldCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'bold.co' || host.endsWith('.bold.co');
  } catch {
    return false;
  }
}

function navigateToBoldUrl(checkoutUrl: string) {
  if (!isAllowedBoldCheckoutUrl(checkoutUrl)) return;
  let isEmbedded = false;
  try {
    isEmbedded = window.self !== window.top;
  } catch {
    isEmbedded = true;
  }

  if (!isEmbedded) {
    window.location.assign(checkoutUrl);
    return;
  }

  const anchor = document.createElement('a');
  anchor.href = checkoutUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

interface BoldPayButtonProps {
  invoice: PaymentRecord;
  disabled?: boolean;
  onError: (message: string) => void;
  onClearError: () => void;
  onFallbackCheckoutUrl?: (url: string) => void;
  onCheckoutStarted?: (invoice: PaymentRecord, orderId?: string) => void;
}

export default function BoldPayButton({
  invoice,
  disabled = false,
  onError,
  onClearError,
  onFallbackCheckoutUrl,
  onCheckoutStarted,
}: BoldPayButtonProps) {
  const [busy, setBusy] = useState(false);

  // Preload official Bold Payment Button library while invoice is open
  useEffect(() => {
    void loadBoldPaymentButtonScript();
  }, []);

  const handleOpenBoldButton = async () => {
    if (busy || disabled) return;
    setBusy(true);
    onClearError();

    try {
      const [configRes, scriptLoaded] = await Promise.all([
        fetch(resolveApiUrl('/api/bold/checkout-config'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            invoiceId: invoice.id,
            storageMode: invoice.storageMode,
            cedula: invoice.cedula,
            reference: invoice.reference,
            amount: invoice.amount,
            concept: invoice.concept,
          }),
        }),
        loadBoldPaymentButtonScript(),
      ]);

      const tryOpenPublicEmbeddedCheckout = async (): Promise<boolean> => {
        let publicApiKey = sanitizeBoldPublicApiKey(import.meta.env.VITE_BOLD_API_KEY);
        if (!publicApiKey) {
          const settings = await getBillingSettingsFromFirestore().catch(() => null);
          publicApiKey = sanitizeBoldPublicApiKey(settings?.boldPublicApiKey);
        }

        if (!publicApiKey || !scriptLoaded || typeof window.BoldCheckout !== 'function') {
          return false;
        }

        const amountNote = invoice.amount ? ` · Total: ${invoice.amount}` : '';
        const description = `Factura ${invoice.reference} CC ${invoice.cedula}${amountNote}${
          invoice.concept ? ` - ${invoice.concept}` : ''
        }`.slice(0, 100);
        const redirectionUrl =
          window.location.protocol === 'https:'
            ? `${window.location.origin}/tramites.html?bold_return=1&cedula=${encodeURIComponent(
                invoice.cedula
              )}&ref=${encodeURIComponent(invoice.reference)}#consulta-pagos`
            : undefined;

        try {
          document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
          const checkout = new window.BoldCheckout({
            apiKey: publicApiKey,
            description,
            redirectionUrl,
            renderMode: 'embedded',
          });
          onCheckoutStarted?.(invoice);
          checkout.open();
          return true;
        } catch {
          return false;
        }
      };

      const contentType = configRes.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) {
        // Static hosting (e.g. GitHub Pages) has no /api/* server: open Bold's official
        // zero-backend Botón de Pagos (open-amount) using ONLY the public Identity Key.
        if (await tryOpenPublicEmbeddedCheckout()) {
          return;
        }

        onError(
          'Para activar pagos directos sin servidor, ingresa tu Llave de identidad pública de Bold en Panel Admin → Pagos → Impuestos y Bold.'
        );
        return;
      }

      const data = (await configRes.json()) as {
        code?: string;
        apiKey?: string;
        orderId?: string;
        amount?: string;
        currency?: string;
        integritySignature?: string;
        description?: string;
        redirectionUrl?: string;
        error?: string;
      };

      if (
        (!configRes.ok &&
          (configRes.status === 503 || data.code === 'BOLD_NOT_CONFIGURED')) &&
        (await tryOpenPublicEmbeddedCheckout())
      ) {
        return;
      }

      if (!configRes.ok || !data.apiKey || !data.orderId) {
        onError(
          data.error || 'No se pudo inicializar el Botón de Pagos Bold. Intenta nuevamente.'
        );
        return;
      }

      if (scriptLoaded && typeof window.BoldCheckout === 'function') {
        const checkoutParams: BoldCheckoutConfig = {
          orderId: data.orderId,
          apiKey: data.apiKey,
          description: data.description || `Factura ${invoice.reference}`,
          renderMode: 'embedded',
        };

        if (data.amount && data.integritySignature) {
          checkoutParams.amount = data.amount;
          checkoutParams.currency = data.currency || 'COP';
          checkoutParams.integritySignature = data.integritySignature;
        }

        if (data.redirectionUrl) {
          checkoutParams.redirectionUrl = data.redirectionUrl;
        }

        try {
          document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
          const checkout = new window.BoldCheckout(checkoutParams);
          onCheckoutStarted?.(invoice, data.orderId);
          checkout.open();
          return;
        } catch {
          // Retry Bold official Botón de Pagos in redirect mode (uses Botón de Pagos keys, no Link API needed)
          try {
            const redirectCheckout = new window.BoldCheckout({
              ...checkoutParams,
              renderMode: 'redirect',
            });
            onCheckoutStarted?.(invoice, data.orderId);
            redirectCheckout.open();
            return;
          } catch {
            // Fall through to hosted Bold Payment Link below
          }
        }
      }

      // Fallback to hosted Bold Payment Link if browser blocks third-party checkout script
      const linkRes = await fetch(resolveApiUrl('/api/bold/create-link'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: invoice.id,
          storageMode: invoice.storageMode,
          cedula: invoice.cedula,
          reference: invoice.reference,
          amount: invoice.amount,
          concept: invoice.concept,
        }),
      });

      const linkData = (await linkRes.json().catch(() => null)) as {
        paymentLinkId?: string;
        url?: string;
        error?: string;
      } | null;

      if (!linkRes.ok || !linkData?.url || !isAllowedBoldCheckoutUrl(linkData.url)) {
        onError(
          linkData?.error ||
            'No se pudo cargar la librería de Bold en tu navegador. Verifica tu conexión o desactiva bloqueadores e intenta nuevamente.'
        );
        return;
      }

      onCheckoutStarted?.(invoice, linkData.paymentLinkId);
      onFallbackCheckoutUrl?.(linkData.url);
      navigateToBoldUrl(linkData.url);
    } catch {
      onError('Error de conexión al abrir el Botón de Pagos Bold. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleOpenBoldButton()}
      disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#121E6C] hover:bg-[#1B2B8F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs"
    >
      {busy ? (
        <Loader2 className="w-4 h-4 text-white animate-spin" />
      ) : (
        <CreditCard className="w-4 h-4 text-[#FF2947]" />
      )}
      <span>{busy ? 'Cargando...' : 'Cancelar saldo'}</span>
    </button>
  );
}
