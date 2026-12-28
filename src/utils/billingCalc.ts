export const BOLD_PUBLIC_API_KEY_REGEX = /^[A-Za-z0-9_-]{24,80}$/;

export function sanitizeBoldPublicApiKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, 80);
  if (!cleaned) return '';
  return BOLD_PUBLIC_API_KEY_REGEX.test(cleaned) ? cleaned : '';
}

export interface BillingSettings {
  taxLabel: string;
  taxPercent: number;
  taxFixedCop: number;
  boldPercent: number;
  boldFixedCop: number;
  applyToUnpaidOnly: boolean;
  boldPublicApiKey?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  taxLabel: 'Impuesto',
  taxPercent: 0,
  taxFixedCop: 0,
  boldPercent: 0,
  boldFixedCop: 0,
  applyToUnpaidOnly: true,
  boldPublicApiKey: '',
};

export interface InvoiceBreakdown {
  baseCop: number;
  baseDisplay: string;
  taxCop: number;
  taxDisplay: string;
  boldFeeCop: number;
  boldFeeDisplay: string;
  totalCop: number;
  totalDisplay: string;
  hasChargesApplied: boolean;
  isFrozenPaid: boolean;
}

export function clampPercent(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(String(val ?? '').replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(100, Math.round(num * 100) / 100);
}

export function clampCopAmount(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(String(val ?? '').replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(100_000_000, Math.round(num));
}

export function parseCopAmount(raw: string): number {
  const cleaned = (raw || '').trim();
  if (!cleaned) return 0;
  const withoutTrailingDecimals = cleaned.replace(/[.,]\d{2}(?=\s*(?:cop)?$)/i, '');
  const digits = withoutTrailingDecimals.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return parsed;
}

export function formatCopAmount(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return `$${safe.toLocaleString('es-CO')}`;
}

export function hasActiveBillingCharges(settings: BillingSettings): boolean {
  return (
    clampPercent(settings.taxPercent) > 0 ||
    clampCopAmount(settings.taxFixedCop) > 0 ||
    clampPercent(settings.boldPercent) > 0 ||
    clampCopAmount(settings.boldFixedCop) > 0
  );
}

/**
 * Calculates subtotal, tax, Bold fee, and final total for an invoice.
 * - Paid invoices remain frozen (never recalculated when tax/Bold settings change).
 * - Unpaid invoices dynamically inherit the live global tax and Bold fee rules.
 */
export function calculateInvoiceBreakdown(
  rawAmount: string,
  isPaid: boolean,
  settings: BillingSettings,
  paidTotalOverride?: string
): InvoiceBreakdown {
  const trimmedRaw = (rawAmount || '').trim();
  const baseCop = parseCopAmount(trimmedRaw);
  const baseDisplay = trimmedRaw || (baseCop > 0 ? formatCopAmount(baseCop) : '—');

  if (isPaid) {
    const frozenDisplay = (paidTotalOverride || '').trim() || baseDisplay;
    const frozenCop = parseCopAmount(frozenDisplay) || baseCop;
    return {
      baseCop: frozenCop,
      baseDisplay: frozenDisplay,
      taxCop: 0,
      taxDisplay: formatCopAmount(0),
      boldFeeCop: 0,
      boldFeeDisplay: formatCopAmount(0),
      totalCop: frozenCop,
      totalDisplay: frozenDisplay,
      hasChargesApplied: false,
      isFrozenPaid: true,
    };
  }

  if (baseCop <= 0) {
    return {
      baseCop: 0,
      baseDisplay,
      taxCop: 0,
      taxDisplay: formatCopAmount(0),
      boldFeeCop: 0,
      boldFeeDisplay: formatCopAmount(0),
      totalCop: 0,
      totalDisplay: baseDisplay,
      hasChargesApplied: false,
      isFrozenPaid: false,
    };
  }

  const taxPct = clampPercent(settings.taxPercent);
  const taxFixed = clampCopAmount(settings.taxFixedCop);
  const boldPct = clampPercent(settings.boldPercent);
  const boldFixed = clampCopAmount(settings.boldFixedCop);

  const taxCop = Math.round((baseCop * taxPct) / 100) + taxFixed;
  const boldFeeCop = Math.round((baseCop * boldPct) / 100) + boldFixed;
  const totalCop = baseCop + taxCop + boldFeeCop;
  const hasChargesApplied = taxCop > 0 || boldFeeCop > 0;

  return {
    baseCop,
    baseDisplay: formatCopAmount(baseCop),
    taxCop,
    taxDisplay: formatCopAmount(taxCop),
    boldFeeCop,
    boldFeeDisplay: formatCopAmount(boldFeeCop),
    totalCop,
    totalDisplay: hasChargesApplied ? formatCopAmount(totalCop) : baseDisplay,
    hasChargesApplied,
    isFrozenPaid: false,
  };
}
