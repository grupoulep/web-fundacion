export const BOLD_PUBLIC_API_KEY_REGEX = /^[A-Za-z0-9_-]{24,80}$/;

export function sanitizeBoldPublicApiKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, 80);
  if (!cleaned) return '';
  return BOLD_PUBLIC_API_KEY_REGEX.test(cleaned) ? cleaned : '';
}

export const VALID_ROUNDING_STEPS = [0, 50, 100, 500, 1000] as const;
export type RoundingStepCop = (typeof VALID_ROUNDING_STEPS)[number];

export function sanitizeRoundingStep(val: unknown): RoundingStepCop {
  const num = typeof val === 'number' ? val : Number(String(val ?? '0').replace(/[^\d]/g, ''));
  if ((VALID_ROUNDING_STEPS as readonly number[]).includes(num)) {
    return num as RoundingStepCop;
  }
  return 0;
}

export interface BillingSettings {
  taxLabel: string;
  taxPercent: number;
  taxFixedCop: number;
  secondaryTaxLabel?: string;
  secondaryTaxPercent?: number;
  secondaryTaxFixedCop?: number;
  taxRegime?: string;
  lateFeePercent?: number;
  lateFeeFixedCop?: number;
  roundingStepCop?: RoundingStepCop;
  boldFeeLabel?: string;
  boldPercent: number;
  boldFixedCop: number;
  boldPassFeeToPayer?: boolean;
  boldMinAmountCop?: number;
  boldAllowedMethods?: string;
  invoicePrefix?: string;
  invoiceFooterNote?: string;
  showBreakdownOnPdf?: boolean;
  applyToUnpaidOnly: boolean;
  boldPublicApiKey?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  taxLabel: 'Impuesto',
  taxPercent: 0,
  taxFixedCop: 0,
  secondaryTaxLabel: '',
  secondaryTaxPercent: 0,
  secondaryTaxFixedCop: 0,
  taxRegime: 'Entidad Sin Ánimo de Lucro',
  lateFeePercent: 0,
  lateFeeFixedCop: 0,
  roundingStepCop: 0,
  boldFeeLabel: 'Cobro pasarela Bold',
  boldPercent: 0,
  boldFixedCop: 0,
  boldPassFeeToPayer: true,
  boldMinAmountCop: 1000,
  boldAllowedMethods: 'PSE, Tarjetas, Nequi, Botón Bancolombia',
  invoicePrefix: 'ULEP-',
  invoiceFooterNote: '',
  showBreakdownOnPdf: true,
  applyToUnpaidOnly: true,
  boldPublicApiKey: '',
};

export interface InvoiceBreakdown {
  baseCop: number;
  baseDisplay: string;
  discountCop: number;
  discountDisplay: string;
  subtotalAfterDiscountCop: number;
  subtotalAfterDiscountDisplay: string;
  taxCop: number;
  taxDisplay: string;
  secondaryTaxCop: number;
  secondaryTaxDisplay: string;
  lateFeeCop: number;
  lateFeeDisplay: string;
  boldFeeCop: number;
  boldFeeDisplay: string;
  boldFeeChargedToPayerCop: number;
  boldFeeChargedToPayerDisplay: string;
  roundingDeltaCop: number;
  totalCop: number;
  totalDisplay: string;
  netReceivedCop: number;
  netReceivedDisplay: string;
  hasChargesApplied: boolean;
  isFrozenPaid: boolean;
}

export interface CalculateBreakdownOptions {
  discountCop?: number;
  isOverdue?: boolean;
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
    clampPercent(settings.secondaryTaxPercent) > 0 ||
    clampCopAmount(settings.secondaryTaxFixedCop) > 0 ||
    clampPercent(settings.lateFeePercent) > 0 ||
    clampCopAmount(settings.lateFeeFixedCop) > 0 ||
    clampPercent(settings.boldPercent) > 0 ||
    clampCopAmount(settings.boldFixedCop) > 0
  );
}

/**
 * Calculates subtotal, discount, primary/secondary tax, optional late fee, Bold fee,
 * rounding, final total, and estimated net received by Fundación ULEP.
 * - Paid invoices remain frozen (never recalculated when tax/Bold settings change).
 * - Unpaid invoices dynamically inherit the live global tax and Bold fee rules.
 */
export function calculateInvoiceBreakdown(
  rawAmount: string,
  isPaid: boolean,
  settings: BillingSettings,
  paidTotalOverride?: string,
  options?: CalculateBreakdownOptions
): InvoiceBreakdown {
  const trimmedRaw = (rawAmount || '').trim();
  const baseCop = parseCopAmount(trimmedRaw);
  const baseDisplay = trimmedRaw || (baseCop > 0 ? formatCopAmount(baseCop) : '—');
  const rawDiscount = clampCopAmount(options?.discountCop ?? 0);
  const effectiveDiscount = baseCop > 0 ? Math.min(rawDiscount, baseCop) : 0;

  if (isPaid) {
    const frozenDisplay = (paidTotalOverride || '').trim() || baseDisplay;
    const frozenCop = parseCopAmount(frozenDisplay) || baseCop;
    return {
      baseCop: frozenCop,
      baseDisplay: frozenDisplay,
      discountCop: 0,
      discountDisplay: formatCopAmount(0),
      subtotalAfterDiscountCop: frozenCop,
      subtotalAfterDiscountDisplay: frozenDisplay,
      taxCop: 0,
      taxDisplay: formatCopAmount(0),
      secondaryTaxCop: 0,
      secondaryTaxDisplay: formatCopAmount(0),
      lateFeeCop: 0,
      lateFeeDisplay: formatCopAmount(0),
      boldFeeCop: 0,
      boldFeeDisplay: formatCopAmount(0),
      boldFeeChargedToPayerCop: 0,
      boldFeeChargedToPayerDisplay: formatCopAmount(0),
      roundingDeltaCop: 0,
      totalCop: frozenCop,
      totalDisplay: frozenDisplay,
      netReceivedCop: frozenCop,
      netReceivedDisplay: frozenDisplay,
      hasChargesApplied: false,
      isFrozenPaid: true,
    };
  }

  if (baseCop <= 0) {
    return {
      baseCop: 0,
      baseDisplay,
      discountCop: 0,
      discountDisplay: formatCopAmount(0),
      subtotalAfterDiscountCop: 0,
      subtotalAfterDiscountDisplay: baseDisplay,
      taxCop: 0,
      taxDisplay: formatCopAmount(0),
      secondaryTaxCop: 0,
      secondaryTaxDisplay: formatCopAmount(0),
      lateFeeCop: 0,
      lateFeeDisplay: formatCopAmount(0),
      boldFeeCop: 0,
      boldFeeDisplay: formatCopAmount(0),
      boldFeeChargedToPayerCop: 0,
      boldFeeChargedToPayerDisplay: formatCopAmount(0),
      roundingDeltaCop: 0,
      totalCop: 0,
      totalDisplay: baseDisplay,
      netReceivedCop: 0,
      netReceivedDisplay: baseDisplay,
      hasChargesApplied: false,
      isFrozenPaid: false,
    };
  }

  const taxableBase = Math.max(0, baseCop - effectiveDiscount);

  const taxPct = clampPercent(settings.taxPercent);
  const taxFixed = clampCopAmount(settings.taxFixedCop);
  const secTaxPct = clampPercent(settings.secondaryTaxPercent);
  const secTaxFixed = clampCopAmount(settings.secondaryTaxFixedCop);
  const latePct = options?.isOverdue ? clampPercent(settings.lateFeePercent) : 0;
  const lateFixed = options?.isOverdue ? clampCopAmount(settings.lateFeeFixedCop) : 0;
  const boldPct = clampPercent(settings.boldPercent);
  const boldFixed = clampCopAmount(settings.boldFixedCop);
  const passBoldToPayer = settings.boldPassFeeToPayer !== false;
  const roundingStep = sanitizeRoundingStep(settings.roundingStepCop);

  const taxCop = taxableBase > 0 ? Math.round((taxableBase * taxPct) / 100) + taxFixed : 0;
  const secondaryTaxCop =
    taxableBase > 0 ? Math.round((taxableBase * secTaxPct) / 100) + secTaxFixed : 0;
  const lateFeeCop =
    options?.isOverdue && taxableBase > 0
      ? Math.round((taxableBase * latePct) / 100) + lateFixed
      : 0;
  const boldFeeCop = taxableBase > 0 ? Math.round((taxableBase * boldPct) / 100) + boldFixed : 0;
  const boldFeeChargedToPayerCop = passBoldToPayer ? boldFeeCop : 0;

  const rawTotal =
    taxableBase + taxCop + secondaryTaxCop + lateFeeCop + boldFeeChargedToPayerCop;
  const roundedTotal =
    roundingStep > 0 && rawTotal > 0 ? Math.ceil(rawTotal / roundingStep) * roundingStep : rawTotal;
  const roundingDeltaCop = roundedTotal - rawTotal;
  const totalCop = roundedTotal;
  const netReceivedCop = Math.max(0, totalCop - boldFeeCop);

  const hasChargesApplied =
    effectiveDiscount > 0 ||
    taxCop > 0 ||
    secondaryTaxCop > 0 ||
    lateFeeCop > 0 ||
    boldFeeChargedToPayerCop > 0 ||
    roundingDeltaCop > 0;

  return {
    baseCop,
    baseDisplay: formatCopAmount(baseCop),
    discountCop: effectiveDiscount,
    discountDisplay: formatCopAmount(effectiveDiscount),
    subtotalAfterDiscountCop: taxableBase,
    subtotalAfterDiscountDisplay: formatCopAmount(taxableBase),
    taxCop,
    taxDisplay: formatCopAmount(taxCop),
    secondaryTaxCop,
    secondaryTaxDisplay: formatCopAmount(secondaryTaxCop),
    lateFeeCop,
    lateFeeDisplay: formatCopAmount(lateFeeCop),
    boldFeeCop,
    boldFeeDisplay: formatCopAmount(boldFeeCop),
    boldFeeChargedToPayerCop,
    boldFeeChargedToPayerDisplay: formatCopAmount(boldFeeChargedToPayerCop),
    roundingDeltaCop,
    totalCop,
    totalDisplay: hasChargesApplied ? formatCopAmount(totalCop) : baseDisplay,
    netReceivedCop,
    netReceivedDisplay: formatCopAmount(netReceivedCop),
    hasChargesApplied,
    isFrozenPaid: false,
  };
}
