import { jsPDF } from 'jspdf';
import {
  formatDocumentTypeLabel,
  type PaymentRecord,
} from '../security/firestoreTramites';

export interface InvoicePdfOptions {
  payment: PaymentRecord;
  dueDateFormatted: string;
  nit: string;
  addressShort: string;
  emailAdmin: string;
  phoneMain: string;
  logoUrl: string;
  paymentMethod?: string;
  transactionId?: string;
  confirmedAtFormatted?: string;
  taxRegime?: string;
  subtotalDisplay?: string;
  discountDisplay?: string;
  taxLabel?: string;
  taxDisplay?: string;
  secondaryTaxLabel?: string;
  secondaryTaxDisplay?: string;
  lateFeeDisplay?: string;
  boldFeeLabel?: string;
  boldFeeDisplay?: string;
  invoiceFooterNote?: string;
}

const FONT_STACK = '"Montserrat", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

interface LoadedTrimmedImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

function loadAndTrimLogo(url: string): Promise<LoadedTrimmedImage | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = w;
        srcCanvas.height = h;
        const srcCtx = srcCanvas.getContext('2d');
        if (!srcCtx) {
          resolve(null);
          return;
        }
        srcCtx.drawImage(img, 0, 0, w, h);

        // Trim transparent padding around the logo so it renders crisp and properly sized
        const { data } = srcCtx.getImageData(0, 0, w, h);
        let minX = w;
        let minY = h;
        let maxX = 0;
        let maxY = 0;
        let hasOpaque = false;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const alpha = data[(y * w + x) * 4 + 3];
            if (alpha > 12) {
              hasOpaque = true;
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (!hasOpaque) {
          resolve({ canvas: srcCanvas, width: w, height: h });
          return;
        }

        const trimW = Math.max(1, maxX - minX + 1);
        const trimH = Math.max(1, maxY - minY + 1);
        const trimmed = document.createElement('canvas');
        trimmed.width = trimW;
        trimmed.height = trimH;
        const trimCtx = trimmed.getContext('2d');
        if (!trimCtx) {
          resolve({ canvas: srcCanvas, width: w, height: h });
          return;
        }
        trimCtx.drawImage(srcCanvas, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
        resolve({ canvas: trimmed, width: trimW, height: trimH });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 6
): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Hard-break single overly long token
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      }
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  startSize: number,
  minSize: number,
  maxWidth: number
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 2;
  }
  return minSize;
}

function sanitizeFileSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'comprobante';
}

export async function downloadInvoicePdf(options: InvoicePdfOptions): Promise<void> {
  const {
    payment,
    dueDateFormatted,
    nit,
    addressShort,
    emailAdmin,
    phoneMain,
    logoUrl,
    paymentMethod,
    transactionId,
    confirmedAtFormatted,
    taxRegime,
    subtotalDisplay,
    discountDisplay,
    taxLabel,
    taxDisplay,
    secondaryTaxLabel,
    secondaryTaxDisplay,
    lateFeeDisplay,
    boldFeeLabel,
    boldFeeDisplay,
    invoiceFooterNote,
  } = options;

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system sans-serif
    }
  }

  // High-DPI A4 Canvas (200 DPI: 1654 x 2339 px -> exact 210 x 297 mm aspect ratio)
  const W = 1654;
  const H = 2339;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo del documento.');
  }

  // Crisp page background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Main invoice sheet frame
  const cardX = 88;
  const cardY = 88;
  const cardW = W - cardX * 2; // 1478
  const cardH = H - cardY * 2; // 2163
  const padX = 76;
  const innerLeft = cardX + padX;
  const innerRight = cardX + cardW - padX;
  const innerW = innerRight - innerLeft;

  // Clip interior to rounded card
  ctx.save();
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip();

  // Top institutional solid accent bar
  const topBarH = 14;
  ctx.fillStyle = '#172554';
  ctx.fillRect(cardX, cardY, cardW, topBarH);

  // --- 1. HEADER SECTION (Logo + Institutional Details | Receipt Number + Status) ---
  const headerTop = cardY + topBarH + 48;
  const logoImg = await loadAndTrimLogo(logoUrl);

  let issuerTextX = innerLeft;
  if (logoImg) {
    const maxLogoW = 260;
    const maxLogoH = 108;
    const ratio = logoImg.width / logoImg.height;
    let drawW = maxLogoW;
    let drawH = drawW / ratio;
    if (drawH > maxLogoH) {
      drawH = maxLogoH;
      drawW = drawH * ratio;
    }
    ctx.drawImage(logoImg.canvas, innerLeft, headerTop + 6, drawW, drawH);

    const divX = innerLeft + drawW + 28;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(divX, headerTop + 6);
    ctx.lineTo(divX, headerTop + 132);
    ctx.stroke();

    issuerTextX = divX + 28;
  }

  const rightColMaxW = 470;
  const issuerMaxW = Math.max(260, innerRight - rightColMaxW - 36 - issuerTextX);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 32px ${FONT_STACK}`;
  ctx.fillText('FUNDACIÓN ULEP', issuerTextX, headerTop + 2);

  const regimeText = (taxRegime || '').trim() || 'Entidad Sin Ánimo de Lucro';
  const nitLine = `NIT ${nit} · ${regimeText}`;
  const nitFontSize = fitFontSize(ctx, nitLine, '700', 20, 15, issuerMaxW);
  ctx.fillStyle = '#334155';
  ctx.font = `700 ${nitFontSize}px ${FONT_STACK}`;
  ctx.fillText(nitLine, issuerTextX, headerTop + 44);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 18px ${FONT_STACK}`;
  const addressLines = wrapTextLines(ctx, `${addressShort} · Tel. ${phoneMain}`, issuerMaxW, 2);
  addressLines.forEach((line, i) => {
    ctx.fillText(line, issuerTextX, headerTop + 76 + i * 26);
  });
  ctx.fillText(emailAdmin, issuerTextX, headerTop + 76 + addressLines.length * 26);

  // Right side: Document Title, Reference, Status Stamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(payment.isPaid ? 'COMPROBANTE DE PAGO' : 'ORDEN DE PAGO', innerRight, headerTop + 2);

  const refDisplay = `N.º ${payment.reference}`;
  const refFontSize = fitFontSize(ctx, refDisplay, '800', 38, 22, rightColMaxW);
  ctx.fillStyle = '#172554';
  ctx.font = `800 ${refFontSize}px ${FONT_STACK}`;
  ctx.fillText(refDisplay, innerRight, headerTop + 32);

  const statusText = payment.isPaid ? 'PAGADO' : 'PENDIENTE POR PAGAR';
  ctx.font = `800 19px ${FONT_STACK}`;
  const statusTextW = ctx.measureText(statusText).width;
  const badgePadX = 22;
  const badgeH = 42;
  const badgeW = statusTextW + badgePadX * 2 + 24;
  const badgeX = innerRight - badgeW;
  const badgeY = headerTop + 88;

  drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 8);
  if (payment.isPaid) {
    ctx.fillStyle = '#ECFDF5';
    ctx.strokeStyle = '#6EE7B7';
  } else {
    ctx.fillStyle = '#FFFBEB';
    ctx.strokeStyle = '#FCD34D';
  }
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(badgeX + 22, badgeY + badgeH / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = payment.isPaid ? '#059669' : '#D97706';
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = payment.isPaid ? '#047857' : '#B45309';
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.fillText(statusText, badgeX + 38, badgeY + badgeH / 2 + 1);

  // Solid divider after header
  let curY = headerTop + 168;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX, curY);
  ctx.lineTo(cardX + cardW, curY);
  ctx.stroke();

  // --- 2. EXPANDED 2x3 INSTITUTIONAL METADATA GRID (6 CELLS) ---
  const issuedDateTime = new Date().toLocaleString('es-CO', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const metaRowH = 114;
  const metaTotalH = metaRowH * 2;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cardX, curY + 1, cardW, metaTotalH);

  const docLabel = formatDocumentTypeLabel(payment.documentType);
  const docValue = `${docLabel} ${payment.cedula}`;
  const holderName = (payment.holderName || '').trim();
  const resolvedPaymentMethod =
    paymentMethod ||
    (payment.paymentMethodManual || '').trim() ||
    (payment.isPaid ? 'Pago verificado en línea' : 'Pasarela Bold');

  const colW = innerW / 3;
  const metaCells: { label: string; value: string; subValue?: string }[][] = [
    [
      holderName
        ? { label: 'TITULAR', value: holderName, subValue: docValue }
        : { label: 'DOCUMENTO DEL TITULAR', value: docValue },
      { label: 'REFERENCIA DE PAGO', value: payment.reference },
      { label: 'FECHA LÍMITE DE PAGO', value: dueDateFormatted },
    ],
    [
      {
        label: payment.isPaid ? 'FECHA DE CONFIRMACIÓN' : 'FECHA DE EMISIÓN',
        value: confirmedAtFormatted || issuedDateTime,
      },
      {
        label: 'MEDIO / CANAL DE PAGO',
        value: resolvedPaymentMethod,
      },
      {
        label: 'N.º DE ORDEN / REGISTRO',
        value: (transactionId || payment.id || payment.reference).slice(0, 24),
      },
    ],
  ];

  // Horizontal mid-line between row 1 and row 2
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cardX, curY + metaRowH);
  ctx.lineTo(cardX + cardW, curY + metaRowH);
  ctx.stroke();

  // Vertical dividers between the 3 columns
  for (let c = 1; c <= 2; c++) {
    const vx = innerLeft + colW * c;
    ctx.beginPath();
    ctx.moveTo(vx, curY);
    ctx.lineTo(vx, curY + metaTotalH);
    ctx.stroke();
  }

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  metaCells.forEach((row, rowIdx) => {
    const rowTop = curY + rowIdx * metaRowH;
    row.forEach((cell, colIdx) => {
      const cellX = innerLeft + colIdx * colW + (colIdx === 0 ? 0 : 24);
      const cellMaxW = colW - (colIdx === 0 ? 20 : 36);

      ctx.fillStyle = '#64748B';
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.fillText(cell.label, cellX, rowTop + (cell.subValue ? 16 : 22));

      if (cell.subValue) {
        const valSize = fitFontSize(ctx, cell.value, '800', 22, 15, cellMaxW);
        ctx.fillStyle = '#172554';
        ctx.font = `800 ${valSize}px ${FONT_STACK}`;
        ctx.fillText(cell.value, cellX, rowTop + 42);

        const subSize = fitFontSize(ctx, cell.subValue, '700', 17, 14, cellMaxW);
        ctx.fillStyle = '#475569';
        ctx.font = `700 ${subSize}px ${FONT_STACK}`;
        ctx.fillText(cell.subValue, cellX, rowTop + 74);
      } else {
        const valSize = fitFontSize(ctx, cell.value, '800', 25, 17, cellMaxW);
        ctx.fillStyle = '#172554';
        ctx.font = `800 ${valSize}px ${FONT_STACK}`;
        ctx.fillText(cell.value, cellX, rowTop + 52);
      }
    });
  });

  curY += metaTotalH;

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX, curY);
  ctx.lineTo(cardX + cardW, curY);
  ctx.stroke();

  // --- 3. DETAILED ITEMIZED LIQUIDATION TABLE ---
  curY += 50;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText('DETALLE DE LIQUIDACIÓN', innerLeft, curY);
  curY += 36;

  const thH = 56;
  drawRoundedRectPath(ctx, innerLeft, curY, innerW, thH, 8);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#475569';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('ÍTEM', innerLeft + 24, curY + thH / 2);
  ctx.fillText('CONCEPTO / DESCRIPCIÓN', innerLeft + 128, curY + thH / 2);
  ctx.textAlign = 'right';
  ctx.fillText('VALOR (COP)', innerRight - 24, curY + thH / 2);

  curY += thH + 30;

  // Primary concept row
  const conceptText = payment.concept?.trim() || 'Pago institucional Fundación ULEP';
  const amountDisplay = payment.amount?.trim() || '—';
  const hasBreakdown = Boolean(
    subtotalDisplay &&
      (discountDisplay || taxDisplay || secondaryTaxDisplay || lateFeeDisplay || boldFeeDisplay)
  );
  const primaryRowValue = hasBreakdown && subtotalDisplay ? subtotalDisplay : amountDisplay;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 22px ${FONT_STACK}`;
  ctx.fillText('01', innerLeft + 24, curY + 4);

  ctx.fillStyle = '#172554';
  ctx.font = `700 27px ${FONT_STACK}`;
  const conceptLines = wrapTextLines(ctx, conceptText, innerW * 0.58, 4);
  conceptLines.forEach((line, i) => {
    ctx.fillText(line, innerLeft + 128, curY + i * 38);
  });

  const subLineY = curY + conceptLines.length * 38 + 8;
  const conceptSubText = [
    payment.category?.trim(),
    payment.billingPeriod?.trim(),
    `Ref. ${payment.reference}`,
    docValue,
  ]
    .filter(Boolean)
    .join(' · ');
  const subFontSize = fitFontSize(ctx, conceptSubText, '500', 19, 14, innerW * 0.62);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 ${subFontSize}px ${FONT_STACK}`;
  ctx.fillText(conceptSubText, innerLeft + 128, subLineY);

  const primaryValSize = fitFontSize(ctx, primaryRowValue, '800', 28, 20, innerW * 0.25);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#172554';
  ctx.font = `800 ${primaryValSize}px ${FONT_STACK}`;
  ctx.fillText(primaryRowValue, innerRight - 24, curY + 2);

  curY = subLineY + 44;

  // Optional itemized breakdown rows (discount, primary/secondary tax, late fee & Bold fee)
  let itemNum = 2;
  const extraItems: { code: string; label: string; value: string; isCredit?: boolean }[] = [];
  if (discountDisplay) {
    extraItems.push({
      code: String(itemNum++).padStart(2, '0'),
      label: 'Descuento / Beca aplicada',
      value: `-${discountDisplay}`,
      isCredit: true,
    });
  }
  if (taxDisplay) {
    extraItems.push({
      code: String(itemNum++).padStart(2, '0'),
      label: taxLabel || 'Impuesto aplicable',
      value: taxDisplay,
    });
  }
  if (secondaryTaxDisplay) {
    extraItems.push({
      code: String(itemNum++).padStart(2, '0'),
      label: secondaryTaxLabel || 'Cargo adicional',
      value: secondaryTaxDisplay,
    });
  }
  if (lateFeeDisplay) {
    extraItems.push({
      code: String(itemNum++).padStart(2, '0'),
      label: 'Recargo por mora',
      value: lateFeeDisplay,
    });
  }
  if (boldFeeDisplay) {
    extraItems.push({
      code: String(itemNum++).padStart(2, '0'),
      label: boldFeeLabel || 'Cobro pasarela Bold',
      value: boldFeeDisplay,
    });
  }

  const compactRows = extraItems.length >= 3;
  const rowPadTop = compactRows ? 16 : 22;
  const rowStep = compactRows ? 38 : 46;

  for (const extra of extraItems) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(innerLeft, curY);
    ctx.lineTo(innerRight, curY);
    ctx.stroke();

    curY += rowPadTop;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#64748B';
    ctx.font = `700 20px ${FONT_STACK}`;
    ctx.fillText(extra.code, innerLeft + 24, curY);

    ctx.fillStyle = extra.isCredit ? '#047857' : '#334155';
    ctx.font = `600 22px ${FONT_STACK}`;
    ctx.fillText(extra.label, innerLeft + 128, curY);

    ctx.textAlign = 'right';
    ctx.fillStyle = extra.isCredit ? '#047857' : '#172554';
    ctx.font = `700 23px ${FONT_STACK}`;
    ctx.fillText(extra.value, innerRight - 24, curY);
    curY += rowStep;
  }

  // Dashed divider below line items
  curY += compactRows ? 8 : 12;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(innerLeft, curY);
  ctx.lineTo(innerRight, curY);
  ctx.stroke();
  ctx.setLineDash([]);

  // --- 4. TOTAL SUMMARY & VERIFICATION CODE BLOCK ---
  curY += compactRows ? 28 : 42;
  const totalBoxW = 540;
  const totalBoxH = 162;
  const totalBoxX = innerRight - totalBoxW;

  drawRoundedRectPath(ctx, totalBoxX, curY, totalBoxW, totalBoxH, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1D4ED8';
  ctx.fillRect(totalBoxX, curY + 24, 7, totalBoxH - 48);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(
    payment.isPaid ? 'TOTAL CANCELADO (COP)' : 'TOTAL A PAGAR (COP)',
    totalBoxX + totalBoxW - 32,
    curY + 28
  );

  const totalFontSize = fitFontSize(ctx, amountDisplay, '800', 48, 28, totalBoxW - 64);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = `800 ${totalFontSize}px ${FONT_STACK}`;
  ctx.fillText(amountDisplay, totalBoxX + totalBoxW - 32, curY + 62);

  ctx.fillStyle = '#64748B';
  ctx.font = `600 17px ${FONT_STACK}`;
  ctx.fillText('Moneda: Peso Colombiano (COP)', totalBoxX + totalBoxW - 32, curY + 124);

  // Payment status & verification code on the left
  const verificationCode = `ULEP-${payment.cedula}-${sanitizeFileSegment(payment.reference).toUpperCase()}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 17px ${FONT_STACK}`;
  ctx.fillText('ESTADO Y VERIFICACIÓN', innerLeft + 16, curY + 22);

  ctx.fillStyle = payment.isPaid ? '#047857' : '#B45309';
  ctx.font = `800 26px ${FONT_STACK}`;
  ctx.fillText(
    payment.isPaid ? 'Pago registrado y verificado' : 'Pendiente por cancelar',
    innerLeft + 16,
    curY + 54
  );

  ctx.fillStyle = '#475569';
  ctx.font = `600 18px ${FONT_STACK}`;
  ctx.fillText(`Código de verificación: ${verificationCode}`, innerLeft + 16, curY + 96);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 17px ${FONT_STACK}`;
  ctx.fillText(
    `Generado el ${issuedDateTime}`,
    innerLeft + 16,
    curY + 126
  );

  // --- 5. CERTIFICATION & SIGNATURE BLOCK + SUPPORT & FOOTER ANCHORED AT BOTTOM ---
  const footerBarH = 84;
  const footerBarY = cardY + cardH - footerBarH;
  const supportBoxH = 184;
  const supportBoxY = footerBarY - supportBoxH - 36;
  const certBoxH = 196;
  const certBoxY = supportBoxY - certBoxH - 32;

  // Institutional certification & signature box
  drawRoundedRectPath(ctx, innerLeft, certBoxY, innerW, certBoxH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('CONSTANCIA DE VALIDACIÓN', innerLeft + 32, certBoxY + 26);

  ctx.fillStyle = '#475569';
  ctx.font = `500 17px ${FONT_STACK}`;
  const baseCertNote = payment.isPaid
    ? 'Este documento certifica que el pago correspondiente a la referencia indicada fue registrado exitosamente en el sistema administrativo de la Fundación ULEP y es válido como soporte oficial.'
    : 'Este documento corresponde a la liquidación vigente emitida por la Fundación ULEP. Una vez confirmado el recaudo en línea, podrá descargar su certificado definitivo de pago.';
  const cleanFooterNote = (invoiceFooterNote || '').trim();
  const certNote = cleanFooterNote ? `${baseCertNote} ${cleanFooterNote}` : baseCertNote;
  const certLines = wrapTextLines(ctx, certNote, innerW * 0.56, 5);
  certLines.forEach((line, i) => {
    ctx.fillText(line, innerLeft + 32, certBoxY + 56 + i * 24);
  });

  // Right side: Official signature line
  const sigRight = innerRight - 36;
  const sigLineW = 410;
  const sigLineY = certBoxY + 114;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sigRight - sigLineW, sigLineY);
  ctx.lineTo(sigRight, sigLineY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#172554';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('Tesorería y Recaudo · Fundación ULEP', sigRight - sigLineW / 2, sigLineY + 14);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 16px ${FONT_STACK}`;
  ctx.fillText(`NIT ${nit} · Validación electrónica`, sigRight - sigLineW / 2, sigLineY + 40);

  // Official Support Channels box
  drawRoundedRectPath(ctx, innerLeft, supportBoxY, innerW, supportBoxH, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.fillText('CANALES OFICIALES DE ATENCIÓN', innerLeft + 32, supportBoxY + 26);

  ctx.fillStyle = '#475569';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.fillText(`Correo administrativo: ${emailAdmin}`, innerLeft + 32, supportBoxY + 66);
  ctx.fillText(`Línea de atención: ${phoneMain}`, innerLeft + 32, supportBoxY + 102);
  ctx.fillText('Portal oficial: fundacionulep.fun', innerLeft + 32, supportBoxY + 138);

  ctx.textAlign = 'right';
  ctx.fillText(`Fundación ULEP · NIT ${nit}`, innerRight - 32, supportBoxY + 66);
  const supportAddrLines = wrapTextLines(ctx, addressShort, innerW * 0.44, 2);
  supportAddrLines.forEach((line, i) => {
    ctx.fillText(line, innerRight - 32, supportBoxY + 102 + i * 28);
  });

  // Footer bar
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(cardX, footerBarY, cardW, footerBarH);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX, footerBarY);
  ctx.lineTo(cardX + cardW, footerBarY);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('Fundación ULEP · Portal de Trámites en Línea', innerLeft, footerBarY + footerBarH / 2);
  ctx.textAlign = 'right';
  ctx.fillText(`Comprobante oficial · ${issuedDateTime}`, innerRight, footerBarY + footerBarH / 2);

  // --- 6. PIXEL-PERFECT DIAGONAL "NO PAGO" WATERMARK (ONLY WHEN UNPAID) ---
  if (!payment.isPaid) {
    const cx = cardX + cardW / 2;
    const cy = cardY + cardH * 0.54;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-22 * Math.PI) / 180);
    ctx.globalAlpha = 0.14;

    const stampW = 780;
    const stampH = 220;
    drawRoundedRectPath(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 28);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 14;
    ctx.stroke();

    ctx.fillStyle = '#DC2626';
    ctx.font = `900 128px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO PAGO', 0, 6);
    ctx.restore();
  }

  // Restore clipping and draw crisp outer card border
  ctx.restore();
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Embed full-page high-DPI rendered invoice into A4 PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgData = canvas.toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', 0, 0, pageW, pageH, undefined, 'FAST');

  // Clean blob download (iframe-safe)
  const fileName = `Factura_ULEP_${sanitizeFileSegment(payment.reference || payment.cedula)}.pdf`;
  const pdfBlob = pdf.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}
