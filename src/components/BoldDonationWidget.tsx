import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HeartHandshake,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { getBillingSettingsFromFirestore } from '../security/firestoreTramites';
import { sanitizeBoldPublicApiKey } from '../utils/billingCalc';
import {
  resolveApiUrl,
  resolveSupabaseEdgeFunction,
  shouldUseSameOriginApi,
} from '../lib/apiUrl';
import { notifySiteActivity } from '../lib/activityNotifier';

const BOLD_BUTTON_SCRIPT_SRC = 'https://checkout.bold.co/library/boldPaymentButton.js';
const PRESET_AMOUNTS = [20_000, 50_000, 100_000, 200_000];
const MIN_DONATION_COP = 1_000;
const MAX_DONATION_COP = 50_000_000;

interface BoldDonationCheckoutConfig {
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

let boldDonationScriptPromise: Promise<boolean> | null = null;

function loadBoldScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (typeof window.BoldCheckout === 'function') return Promise.resolve(true);
  if (boldDonationScriptPromise) return boldDonationScriptPromise;

  boldDonationScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector(
      `script[src="${BOLD_BUTTON_SCRIPT_SRC}"]`
    ) as HTMLScriptElement | null;

    if (existing) {
      if (typeof window.BoldCheckout === 'function') {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(typeof window.BoldCheckout === 'function'), {
        once: true,
      });
      existing.addEventListener(
        'error',
        () => {
          boldDonationScriptPromise = null;
          resolve(false);
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = BOLD_BUTTON_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(typeof window.BoldCheckout === 'function');
    script.onerror = () => {
      boldDonationScriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return boldDonationScriptPromise;
}

function isAllowedBoldUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'bold.co' || host.endsWith('.bold.co');
  } catch {
    return false;
  }
}

function openBoldExternalUrl(checkoutUrl: string) {
  if (!isAllowedBoldUrl(checkoutUrl)) return;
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

function formatCopDigits(digits: string): string {
  if (!digits) return '';
  const numeric = Number.parseInt(digits, 10);
  if (!Number.isFinite(numeric) || numeric <= 0) return '';
  return numeric.toLocaleString('es-CO');
}

export interface DonationReturnStatus {
  tone: 'ok' | 'warn' | 'err';
  text: string;
}

interface BoldDonationWidgetProps {
  returnNotice?: DonationReturnStatus | null;
  onDismissReturnNotice?: () => void;
}

export default function BoldDonationWidget({
  returnNotice = null,
  onDismissReturnNotice,
}: BoldDonationWidgetProps) {
  const [amountDigits, setAmountDigits] = useState('50000');
  const [donorName, setDonorName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');

  useEffect(() => {
    void loadBoldScript();
  }, []);

  const parsedAmount = amountDigits ? Number.parseInt(amountDigits, 10) : 0;
  const isValidAmount =
    parsedAmount === 0 || (parsedAmount >= MIN_DONATION_COP && parsedAmount <= MAX_DONATION_COP);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const onlyDigits = e.target.value.replace(/\D/g, '').slice(0, 8);
    setAmountDigits(onlyDigits);
    setErrorMsg('');
    setFallbackUrl('');
  };

  const handleSelectPreset = (value: number) => {
    setAmountDigits(String(value));
    setErrorMsg('');
    setFallbackUrl('');
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg('');
    setFallbackUrl('');
    onDismissReturnNotice?.();

    if (parsedAmount > 0 && parsedAmount < MIN_DONATION_COP) {
      setErrorMsg('El valor mínimo para donar en línea con Bold es de $1.000 COP.');
      return;
    }
    if (parsedAmount > MAX_DONATION_COP) {
      setErrorMsg('El monto máximo por transacción en línea es de $50.000.000 COP.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        amount: parsedAmount > 0 ? parsedAmount : '',
        donorName: donorName.trim().slice(0, 60),
      };

      const parseJsonResult = async (res: Response) => {
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('application/json')) {
          return { ok: false, isJson: false, status: res.status, data: null };
        }
        const json = (await res.json()) as {
          code?: string;
          apiKey?: string;
          orderId?: string;
          amount?: string;
          currency?: string;
          integritySignature?: string;
          description?: string;
          redirectionUrl?: string;
          originUrl?: string;
          emailNotified?: boolean;
          error?: string;
        };
        return { ok: res.ok, isJson: true, status: res.status, data: json };
      };

      const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
      const preferSupabaseEdge = !shouldUseSameOriginApi() && Boolean(edgeFn);

      const fetchPrimaryDonationConfig = async () => {
        try {
          const configRes = await fetch(resolveApiUrl('/api/bold/donation-config'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          return await parseJsonResult(configRes);
        } catch {
          return { ok: false, isJson: false, status: 0, data: null };
        }
      };

      const fetchSupabaseEdgeDonationConfig = async () => {
        if (!edgeFn) return { ok: false, isJson: false, status: 0, data: null };
        try {
          const edgeRes = await fetch(edgeFn.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: edgeFn.anonKey,
              Authorization: `Bearer ${edgeFn.anonKey}`,
            },
            body: JSON.stringify({ ...payload, mode: 'donation' }),
          });
          return await parseJsonResult(edgeRes);
        } catch {
          return { ok: false, isJson: false, status: 0, data: null };
        }
      };

      const [resolvedResult, scriptLoaded] = await Promise.all([
        (async () => {
          if (preferSupabaseEdge) {
            const edgeResult = await fetchSupabaseEdgeDonationConfig();
            if (edgeResult.ok && edgeResult.data?.apiKey && edgeResult.data?.orderId) {
              return edgeResult;
            }
            const primaryResult = await fetchPrimaryDonationConfig();
            if (primaryResult.ok && primaryResult.data?.apiKey && primaryResult.data?.orderId) {
              return primaryResult;
            }
            return edgeResult.isJson ? edgeResult : primaryResult;
          }

          const primaryResult = await fetchPrimaryDonationConfig();
          if (primaryResult.ok && primaryResult.data?.apiKey && primaryResult.data?.orderId) {
            return primaryResult;
          }

          const shouldTryEdgeFallback =
            !primaryResult.isJson ||
            primaryResult.status === 404 ||
            primaryResult.status === 405 ||
            primaryResult.status === 503 ||
            primaryResult.data?.code === 'BOLD_NOT_CONFIGURED';

          if (shouldTryEdgeFallback && edgeFn) {
            const edgeResult = await fetchSupabaseEdgeDonationConfig();
            if (edgeResult.ok && edgeResult.data?.apiKey && edgeResult.data?.orderId) {
              return edgeResult;
            }
            if (!primaryResult.isJson && edgeResult.isJson) {
              return edgeResult;
            }
          }
          return primaryResult;
        })(),
        loadBoldScript(),
      ]);

      const tryOpenPublicDonationCheckout = async (): Promise<boolean> => {
        let publicApiKey = sanitizeBoldPublicApiKey(import.meta.env.VITE_BOLD_API_KEY);
        if (!publicApiKey) {
          const settings = await getBillingSettingsFromFirestore().catch(() => null);
          publicApiKey = sanitizeBoldPublicApiKey(settings?.boldPublicApiKey);
        }

        if (!publicApiKey || !scriptLoaded || typeof window.BoldCheckout !== 'function') {
          return false;
        }

        const cleanName = donorName.trim().slice(0, 60);
        const amountHint =
          parsedAmount >= MIN_DONATION_COP
            ? ` · Aporte sugerido: $${parsedAmount.toLocaleString('es-CO')} COP`
            : '';
        const description = cleanName
          ? `Donación Fundación ULEP - ${cleanName}${amountHint}`.slice(0, 100)
          : `Donación voluntaria Fundación ULEP${amountHint}`.slice(0, 100);
        const redirectionUrl =
          window.location.protocol === 'https:'
            ? `${window.location.origin}/`
            : undefined;

        try {
          document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
          const checkout = new window.BoldCheckout({
            apiKey: publicApiKey,
            description,
            redirectionUrl,
            originUrl: redirectionUrl,
            renderMode: 'embedded',
          });
          checkout.open();
          notifySiteActivity({
            eventType: 'donacion',
            title: `Inicio de donación (${
              parsedAmount >= MIN_DONATION_COP
                ? `$${parsedAmount.toLocaleString('es-CO')} COP`
                : 'Monto abierto'
            })`,
            summary: 'Un visitante abrió el Botón de Pagos Bold para realizar una donación voluntaria.',
            details: [
              ...(cleanName ? [{ label: 'Donante', value: cleanName }] : []),
              {
                label: 'Valor',
                value:
                  parsedAmount >= MIN_DONATION_COP
                    ? `$${parsedAmount.toLocaleString('es-CO')} COP`
                    : 'Monto abierto',
              },
              { label: 'Descripción', value: description },
            ],
            pagePath: '/donaciones.html',
          });
          return true;
        } catch {
          return false;
        }
      };

      if (!resolvedResult.isJson) {
        // Static hosting (e.g. GitHub Pages) has no /api/* server: open Bold's official
        // zero-backend Botón de Pagos (open-amount) using ONLY the public Identity Key.
        if (await tryOpenPublicDonationCheckout()) {
          return;
        }

        setErrorMsg(
          'Para activar donaciones directas sin servidor, despliega la función bold-checkout-config en Supabase o ingresa tu Llave de identidad pública de Bold en Panel Admin → Pagos → Impuestos y Bold.'
        );
        return;
      }

      const data = resolvedResult.data!;

      if (
        !resolvedResult.ok &&
        data.code !== 'BOLD_WRONG_KEY_SCOPE' &&
        (resolvedResult.status === 503 || data.code === 'BOLD_NOT_CONFIGURED') &&
        (await tryOpenPublicDonationCheckout())
      ) {
        return;
      }

      if (!resolvedResult.ok || !data.apiKey || !data.orderId) {
        setErrorMsg(
          data.error || 'No se pudo iniciar la donación con Bold. Intenta nuevamente.'
        );
        return;
      }

      if (scriptLoaded && typeof window.BoldCheckout === 'function') {
        const checkoutParams: BoldDonationCheckoutConfig = {
          orderId: data.orderId,
          apiKey: data.apiKey,
          description: data.description || 'Donación voluntaria Fundación ULEP',
          renderMode: 'embedded',
        };

        if (data.amount !== undefined && data.amount !== '' && data.integritySignature) {
          checkoutParams.amount = String(data.amount);
          checkoutParams.currency = data.currency || 'COP';
          checkoutParams.integritySignature = data.integritySignature;
        }

        if (data.redirectionUrl) {
          checkoutParams.redirectionUrl = data.redirectionUrl;
        }
        if (data.originUrl) {
          checkoutParams.originUrl = data.originUrl;
        }

        const notifyDonationFallback = () => {
          if (data.emailNotified) return;
          notifySiteActivity({
            eventType: 'donacion',
            title: `Inicio de donación (${
              parsedAmount >= MIN_DONATION_COP
                ? `$${parsedAmount.toLocaleString('es-CO')} COP`
                : 'Monto abierto'
            })`,
            summary: 'Un visitante abrió el Botón de Pagos Bold para realizar una donación voluntaria.',
            details: [
              ...(donorName.trim() ? [{ label: 'Donante', value: donorName.trim() }] : []),
              {
                label: 'Valor',
                value:
                  parsedAmount >= MIN_DONATION_COP
                    ? `$${parsedAmount.toLocaleString('es-CO')} COP`
                    : 'Monto abierto',
              },
              {
                label: 'Descripción',
                value: checkoutParams.description || 'Donación voluntaria Fundación ULEP',
              },
              ...(data.orderId ? [{ label: 'Orden Bold', value: data.orderId }] : []),
            ],
            pagePath: '/donaciones.html',
          });
        };

        try {
          document.querySelectorAll('bold-embedded-checkout').forEach((el) => el.remove());
          const checkout = new window.BoldCheckout(checkoutParams);
          notifyDonationFallback();
          checkout.open();
          return;
        } catch {
          try {
            const redirectCheckout = new window.BoldCheckout({
              ...checkoutParams,
              renderMode: 'redirect',
            });
            notifyDonationFallback();
            redirectCheckout.open();
            return;
          } catch {
            // Fall through to hosted Bold Payment Link below if backend Link API is enabled
          }
        }
      }

      // Only attempt hosted Link fallback if the browser could not load/execute boldPaymentButton.js
      try {
        const linkRes = await fetch(resolveApiUrl('/api/bold/donation-link'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const contentType = (linkRes.headers.get('content-type') || '').toLowerCase();
        const linkData = contentType.includes('application/json')
          ? ((await linkRes.json().catch(() => null)) as {
              url?: string;
              code?: string;
              error?: string;
            } | null)
          : null;

        if (!linkRes.ok || !linkData?.url || !isAllowedBoldUrl(linkData.url)) {
          setErrorMsg(
            linkData?.error ||
              'No se pudo abrir el Botón de Pagos Bold en tu navegador. Desactiva bloqueadores de scripts o ventanas emergentes e intenta nuevamente.'
          );
          return;
        }

        setFallbackUrl(linkData.url);
        openBoldExternalUrl(linkData.url);
      } catch {
        setErrorMsg(
          'No se pudo abrir el Botón de Pagos Bold en tu navegador. Verifica tu conexión o desactiva bloqueadores de scripts e intenta nuevamente.'
        );
      }
    } catch {
      setErrorMsg('Error de conexión al conectar con Bold. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  const formattedDisplay = formatCopDigits(amountDigits);

  return (
    <div className="space-y-5 text-left">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-brand">
          <HeartHandshake className="w-5 h-5 shrink-0" />
          <h3 className="text-lg sm:text-xl font-extrabold text-brand-dark tracking-tight">
            Dona el valor que desees con Bold
          </h3>
        </div>
        <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
          Elige un monto sugerido o escribe libremente el valor de tu aporte en pesos colombianos.
        </p>
      </div>

      {returnNotice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-start gap-2.5 ${
            returnNotice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : returnNotice.tone === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {returnNotice.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 shrink-0" />
          )}
          <span>{returnNotice.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* Suggested Amounts */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-ink">Montos sugeridos</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PRESET_AMOUNTS.map((preset) => {
              const isSelected = parsedAmount === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`btn-chip py-2.5 px-3 text-xs sm:text-sm tabular-nums ${
                    isSelected ? 'btn-chip-active' : 'btn-chip-idle'
                  }`}
                >
                  ${preset.toLocaleString('es-CO')}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Amount Input */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="bold-donation-amount" className="text-xs font-semibold text-ink">
              Otro valor (COP)
            </label>
            {amountDigits && (
              <button
                type="button"
                onClick={() => {
                  setAmountDigits('');
                  setErrorMsg('');
                }}
                className="text-[11px] font-semibold text-ink-muted hover:text-brand transition-colors cursor-pointer"
              >
                Dejar valor libre
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <span
              aria-hidden="true"
              className="absolute left-3.5 text-base font-extrabold text-brand-dark select-none"
            >
              $
            </span>
            <input
              id="bold-donation-amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={formattedDisplay}
              onChange={handleAmountChange}
              placeholder="Ej. 35.000 (o vacío para elegir en Bold)"
              className={`w-full pl-8 pr-14 py-3 rounded-xl bg-surface-secondary/60 border text-base sm:text-lg font-extrabold text-brand-dark placeholder:text-xs sm:placeholder:text-sm placeholder:font-normal placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:ring-2 transition-colors ${
                !isValidAmount
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/15'
                  : 'border-border-subtle focus:border-brand focus:ring-brand/15'
              }`}
            />
            <span
              aria-hidden="true"
              className="absolute right-3.5 text-xs font-bold text-ink-muted select-none"
            >
              COP
            </span>
          </div>
          <p className="text-[11px] text-ink-muted mt-1.5">
            Monto mínimo $1.000 COP. Si lo dejas vacío podrás ingresar el valor directamente en Bold.
          </p>
        </div>

        {/* Optional Donor Name / Dedication */}
        <div>
          <label
            htmlFor="bold-donation-name"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Tu nombre o mensaje (opcional)
          </label>
          <input
            id="bold-donation-name"
            type="text"
            maxLength={60}
            value={donorName}
            onChange={(e) => setDonorName(e.target.value)}
            placeholder="Ej. Apoyo educativo · Tu nombre"
            className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
          />
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {fallbackUrl && isAllowedBoldUrl(fallbackUrl) && (
          <a
            href={fallbackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary w-full min-h-[44px] px-5 py-2.5 text-xs"
          >
            <ExternalLink className="w-3.5 h-3.5 text-brand" />
            <span>Abrir pasarela Bold en una nueva pestaña</span>
          </a>
        )}

        <button
          type="submit"
          disabled={busy || !isValidAmount}
          className="btn-pay w-full min-h-[52px] px-6 py-3.5 text-sm sm:text-base"
        >
          {busy ? (
            <Loader2 className="w-4 h-4 text-white animate-spin" />
          ) : (
            <CreditCard className="w-4 h-4 text-accent" />
          )}
          <span className="tabular-nums">
            {busy
              ? 'Conectando con Bold...'
              : parsedAmount >= MIN_DONATION_COP
              ? `Donar $${parsedAmount.toLocaleString('es-CO')} con Bold`
              : 'Donar con Bold'}
          </span>
        </button>
      </form>

      <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>Pago seguro procesado por Bold</span>
        </span>
        <span>PSE · Tarjetas · Nequi · Bancolombia</span>
      </div>
    </div>
  );
}
