import { jsPDF } from 'jspdf';
import type { PaymentRecord } from '../security/firestoreTramites';

export interface InvoicePdfOptions {
  payment: PaymentRecord;
  dueDateFormatted: string;
  nit: string;
  addressShort: string;
  emailAdmin: string;
  phoneMain: string;
  logoUrl: string;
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

  // Top institutional gradient bar
  const topBarH = 18;
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
  grad.addColorStop(0, '#38BDF8');
  grad.addColorStop(0.52, '#2563EB');
  grad.addColorStop(1, '#172554');
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, cardY, cardW, topBarH);

  // --- 1. HEADER SECTION (Logo + Institutional Details | Invoice Number + Status) ---
  const headerTop = cardY + topBarH + 56;
  const logoImg = await loadAndTrimLogo(logoUrl);

  let issuerTextX = innerLeft;
  if (logoImg) {
    const maxLogoW = 290;
    const maxLogoH = 112;
    const ratio = logoImg.width / logoImg.height;
    let drawW = maxLogoW;
    let drawH = drawW / ratio;
    if (drawH > maxLogoH) {
      drawH = maxLogoH;
      drawW = drawH * ratio;
    }
    ctx.drawImage(logoImg.canvas, innerLeft, headerTop + 6, drawW, drawH);

    // Subtle vertical divider between logo and issuer text
    const divX = innerLeft + drawW + 32;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(divX, headerTop + 6);
    ctx.lineTo(divX, headerTop + 126);
    ctx.stroke();

    issuerTextX = divX + 32;
  }

  // Issuer block (left side, width-bounded so it never touches right side)
  const rightColMaxW = 470;
  const issuerMaxW = Math.max(260, innerRight - rightColMaxW - 40 - issuerTextX);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 34px ${FONT_STACK}`;
  ctx.fillText('La Fundación ULEP', issuerTextX, headerTop + 4);

  ctx.fillStyle = '#475569';
  ctx.font = `600 22px ${FONT_STACK}`;
  ctx.fillText(`NIT ${nit}`, issuerTextX, headerTop + 50);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 20px ${FONT_STACK}`;
  const addressLines = wrapTextLines(ctx, addressShort, issuerMaxW, 2);
  addressLines.forEach((line, i) => {
    ctx.fillText(line, issuerTextX, headerTop + 82 + i * 28);
  });

  // Right side: Invoice title, Reference, Status Stamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText('FACTURA / COMPROBANTE', innerRight, headerTop + 4);

  const refDisplay = `N.º ${payment.reference}`;
  const refFontSize = fitFontSize(ctx, refDisplay, '800', 40, 24, rightColMaxW);
  ctx.fillStyle = '#172554';
  ctx.font = `800 ${refFontSize}px ${FONT_STACK}`;
  ctx.fillText(refDisplay, innerRight, headerTop + 38);

  // Status badge pill-free (crisp bordered stamp)
  const statusText = payment.isPaid ? 'PAGADO' : 'PENDIENTE POR PAGAR';
  ctx.font = `800 20px ${FONT_STACK}`;
  const statusTextW = ctx.measureText(statusText).width;
  const badgePadX = 24;
  const badgeH = 44;
  const badgeW = statusTextW + badgePadX * 2 + 28;
  const badgeX = innerRight - badgeW;
  const badgeY = headerTop + 96;

  drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 10);
  if (payment.isPaid) {
    ctx.fillStyle = '#ECFDF5';
    ctx.strokeStyle = '#6EE7B7';
  } else {
    ctx.fillStyle = '#FFFBEB';
    ctx.strokeStyle = '#FCD34D';
  }
  ctx.lineWidth = 2.5;
  ctx.fill();
  ctx.stroke();

  // Status dot indicator inside badge
  ctx.beginPath();
  ctx.arc(badgeX + 24, badgeY + badgeH / 2, 6, 0, Math.PI * 2);
  ctx.fillStyle = payment.isPaid ? '#059669' : '#D97706';
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = payment.isPaid ? '#047857' : '#B45309';
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText(statusText, badgeX + 42, badgeY + badgeH / 2 + 1);

  // Dashed divider after header
  let curY = headerTop + 178;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(cardX, curY);
  ctx.lineTo(cardX + cardW, curY);
  ctx.stroke();
  ctx.setLineDash([]);

  // --- 2. BILLING METADATA STRIP ---
  const metaH = 196;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cardX, curY + 1, cardW, metaH);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 19px ${FONT_STACK}`;
  ctx.fillText('DOCUMENTO DEL TITULAR', innerLeft, curY + 34);

  ctx.fillStyle = '#172554';
  ctx.font = `800 38px ${FONT_STACK}`;
  ctx.fillText(`C.C. ${payment.cedula}`, innerLeft, curY + 66);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 19px ${FONT_STACK}`;
  ctx.fillText('FECHA LÍMITE DE PAGO', innerRight, curY + 34);

  ctx.fillStyle = '#172554';
  ctx.font = `700 32px ${FONT_STACK}`;
  ctx.fillText(dueDateFormatted, innerRight, curY + 68);

  // Secondary metadata line
  const issuedDate = new Date().toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `500 21px ${FONT_STACK}`;
  ctx.fillText(`Fecha de consulta: ${issuedDate}`, innerLeft, curY + 138);

  ctx.textAlign = 'right';
  ctx.fillText(`Referencia: ${payment.reference}`, innerRight, curY + 138);

  curY += metaH;

  // Solid bottom divider of metadata strip
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX, curY);
  ctx.lineTo(cardX + cardW, curY);
  ctx.stroke();

  // --- 3. LINE-ITEM TABLE ---
  curY += 64;

  // Table header bar
  const thH = 62;
  drawRoundedRectPath(ctx, innerLeft, curY, innerW, thH, 10);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#475569';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('CONCEPTO / DESCRIPCIÓN', innerLeft + 28, curY + thH / 2);
  ctx.textAlign = 'right';
  ctx.fillText('VALOR', innerRight - 28, curY + thH / 2);

  curY += thH + 40;

  // Concept item row
  const conceptText = payment.concept?.trim() || 'Pago institucional La Fundación ULEP';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `700 30px ${FONT_STACK}`;
  const conceptLines = wrapTextLines(ctx, conceptText, innerW * 0.64, 5);
  conceptLines.forEach((line, i) => {
    ctx.fillText(line, innerLeft + 28, curY + i * 42);
  });

  const subLineY = curY + conceptLines.length * 42 + 12;
  ctx.fillStyle = '#64748B';
  ctx.font = `500 22px ${FONT_STACK}`;
  ctx.fillText(`Referencia de pago: ${payment.reference}`, innerLeft + 28, subLineY);

  // Value on right
  const amountDisplay = payment.amount?.trim() || '—';
  const amountRowSize = fitFontSize(ctx, amountDisplay, '800', 34, 24, innerW * 0.3);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#172554';
  ctx.font = `800 ${amountRowSize}px ${FONT_STACK}`;
  ctx.fillText(amountDisplay, innerRight - 28, curY + 2);

  curY = subLineY + 64;

  // Dashed divider below line item
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(innerLeft, curY);
  ctx.lineTo(innerRight, curY);
  ctx.stroke();
  ctx.setLineDash([]);

  // --- 4. TOTAL SUMMARY BLOCK ---
  curY += 52;
  const totalBoxW = 540;
  const totalBoxH = 148;
  const totalBoxX = innerRight - totalBoxW;

  drawRoundedRectPath(ctx, totalBoxX, curY, totalBoxW, totalBoxH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  // Blue accent left bar inside total box
  ctx.fillStyle = '#1D4ED8';
  ctx.fillRect(totalBoxX, curY + 24, 8, totalBoxH - 48);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText(
    payment.isPaid ? 'TOTAL CANCELADO' : 'TOTAL PENDIENTE POR PAGAR',
    totalBoxX + totalBoxW - 36,
    curY + 30
  );

  const totalFontSize = fitFontSize(ctx, amountDisplay, '800', 50, 30, totalBoxW - 72);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = `800 ${totalFontSize}px ${FONT_STACK}`;
  ctx.fillText(amountDisplay, totalBoxX + totalBoxW - 36, curY + 66);

  // Payment status note on the left of the total box
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 19px ${FONT_STACK}`;
  ctx.fillText('ESTADO ACTUAL', innerLeft + 28, curY + 32);

  ctx.fillStyle = payment.isPaid ? '#047857' : '#B45309';
  ctx.font = `800 28px ${FONT_STACK}`;
  ctx.fillText(
    payment.isPaid ? 'Pago registrado y verificado' : 'Pendiente por cancelar',
    innerLeft + 28,
    curY + 66
  );

  ctx.fillStyle = '#64748B';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.fillText(
    payment.isPaid
      ? 'Este comprobante confirma el registro del pago.'
      : 'Conserva este comprobante para realizar tu pago.',
    innerLeft + 28,
    curY + 106
  );

  // --- 5. INSTITUTIONAL SUPPORT & FOOTER ANCHORED AT BOTTOM OF A4 SHEET ---
  const footerBarH = 92;
  const footerBarY = cardY + cardH - footerBarH;
  const supportBoxH = 190;
  const supportBoxY = footerBarY - supportBoxH - 52;

  drawRoundedRectPath(ctx, innerLeft, supportBoxY, innerW, supportBoxH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#172554';
  ctx.font = `800 21px ${FONT_STACK}`;
  ctx.fillText('CANALES OFICIALES DE ATENCIÓN', innerLeft + 36, supportBoxY + 30);

  ctx.fillStyle = '#475569';
  ctx.font = `500 22px ${FONT_STACK}`;
  ctx.fillText(`Correo administrativo: ${emailAdmin}`, innerLeft + 36, supportBoxY + 74);
  ctx.fillText(`Línea de atención: ${phoneMain}`, innerLeft + 36, supportBoxY + 114);

  ctx.textAlign = 'right';
  ctx.fillText(`La Fundación ULEP · NIT ${nit}`, innerRight - 36, supportBoxY + 74);
  const supportAddrLines = wrapTextLines(ctx, addressShort, innerW * 0.44, 2);
  supportAddrLines.forEach((line, i) => {
    ctx.fillText(line, innerRight - 36, supportBoxY + 114 + i * 28);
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
  ctx.font = `600 21px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('La Fundación ULEP · Portal de Trámites en Línea', innerLeft, footerBarY + footerBarH / 2);
  ctx.textAlign = 'right';
  ctx.fillText('Documento informativo oficial', innerRight, footerBarY + footerBarH / 2);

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
