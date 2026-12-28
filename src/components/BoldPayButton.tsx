import React, { useEffect, useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import type { PaymentRecord } from '../security/firestoreTramites';
import { formatCopAmount, parseCopAmount } from '../utils/billingCalc';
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
  onError: (message: string) => void;
  onClearError: () => void;
  onCheckoutStarted?: (invoice: PaymentRecord, orderId: string) => void;
}

export default function BoldPayButton({
  invoice,
  amountCop,
  disabled = false,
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
            amountCop: resolvedAmountCop,
            concept: invoice.concept,
          }),
        }),
        loadBoldPaymentButtonScript(),
      ]);

      const contentType = configRes.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) {
        onError('No se pudo conectar con el servidor de pagos Bold. Intenta nuevamente.');
        return;
      }

      const data = (await configRes.json()) as {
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
        !configRes.ok ||
        !data.apiKey ||
        !data.orderId ||
        !data.amount ||
        !data.integritySignature
      ) {
        onError(
          data.error ||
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
      ? `Pagar ${formatCopAmount(resolvedAmountCop)}`
      : 'Pagar con Bold';

  return (
    <button
      type="button"
      onClick={() => void handleOpenBoldCheckout()}
      disabled={busy || disabled || resolvedAmountCop < 1000}
      className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-full bg-[#121E6C] hover:bg-[#1B2B8F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs"
    >
      {busy ? (
        <Loader2 className="w-4 h-4 text-white animate-spin" />
      ) : (
        <CreditCard className="w-4 h-4 text-[#FF2947]" />
      )}
      <span>{busy ? 'Conectando a Bold...' : buttonLabel}</span>
    </button>
  );
}
