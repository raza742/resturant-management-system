import { useRef, useState } from 'react';
import { RESTAURANT } from '../data';
import { formatAmount, formatMoney, formatStamp, orderRef } from '../lib';
import type { PrintDoc } from '../types';
import { Modal } from './Modal';
import { PrintDocContent } from './PrintArea';

interface PrintPreviewModalProps {
  doc: PrintDoc;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderReceiptPng(doc: Extract<PrintDoc, { kind: 'bill' | 'ticket' }>): Promise<Blob> {
  const width = 720;
  const rows: { text: string; right?: string; bold?: boolean; center?: boolean; hr?: boolean; small?: boolean }[] = [];

  rows.push({ text: RESTAURANT.name, bold: true, center: true });
  if (doc.kind === 'bill' && doc.session.bill) {
    const bill = doc.session.bill;
    const payment = doc.session.payment;
    rows.push({ text: RESTAURANT.address, center: true, small: true });
    rows.push({ text: `${RESTAURANT.phone} · NTN ${RESTAURANT.ntn}`, center: true, small: true });
    rows.push({ text: '', hr: true });
    rows.push({ text: 'CUSTOMER BILL', bold: true, center: true });
    rows.push({ text: 'Bill No.', right: `BILL-${bill.number}`, bold: true });
    rows.push({
      text: doc.session.serviceType === 'delivery' ? 'Service' : 'Table',
      right: doc.session.serviceType === 'delivery' ? 'Delivery' : bill.tableId,
      bold: true,
    });
    if (doc.session.customerName) rows.push({ text: 'Guest', right: doc.session.customerName });
    if (doc.session.customerPhone) rows.push({ text: 'Phone', right: doc.session.customerPhone });
    rows.push({ text: 'Orders', right: bill.orderNumbers.map((n) => `#${n}`).join(', ') });
    rows.push({ text: 'Billed', right: formatStamp(bill.createdAt) });
    rows.push({ text: '', hr: true });
    for (const line of bill.lines) {
      rows.push({ text: `${line.qty} x ${line.name}`, right: formatAmount(line.price * line.qty) });
      if (line.note) rows.push({ text: `  (${line.note})`, small: true });
    }
    rows.push({ text: '', hr: true });
    rows.push({ text: `Subtotal (${bill.itemCount} items)`, right: formatAmount(bill.subtotal) });
    rows.push({ text: `Service charge ${RESTAURANT.serviceChargePct}%`, right: formatAmount(bill.service) });
    rows.push({ text: 'TOTAL', right: formatMoney(bill.total), bold: true });
    rows.push({ text: '', hr: true });
    if (payment) {
      rows.push({ text: `PAID — ${payment.method.toUpperCase()}`, bold: true, center: true });
      rows.push({ text: 'Reference', right: payment.reference, small: true });
    } else {
      rows.push({ text: 'PAYMENT PENDING', bold: true, center: true });
    }
    rows.push({ text: '', hr: true });
    rows.push({ text: 'Thank you for dining with us.', center: true });
  } else if (doc.kind === 'ticket') {
    const order = doc.order;
    const itemCount = order.lines.reduce((sum, line) => sum + line.qty, 0);
    rows.push({ text: 'KITCHEN TICKET', bold: true, center: true });
    rows.push({ text: '', hr: true });
    rows.push({
      text: 'Destination',
      right: order.tableId.startsWith('WEB') ? 'Online Delivery' : `Table ${order.tableId}`,
      bold: true,
    });
    rows.push({ text: 'Order', right: orderRef(order.number), bold: true });
    rows.push({ text: 'Status', right: order.status });
    rows.push({ text: 'Time', right: formatStamp(order.createdAt) });
    rows.push({ text: '', hr: true });
    for (const line of order.lines) {
      rows.push({ text: `${line.qty} x ${line.name}`, bold: true });
      if (line.note) rows.push({ text: `  -> ${line.note}`, small: true });
    }
    rows.push({ text: '', hr: true });
    if (order.note) rows.push({ text: `NOTE: ${order.note}`, small: true });
    rows.push({ text: 'Total items', right: String(itemCount) });
    rows.push({ text: '*** KITCHEN COPY ***', bold: true, center: true });
  }

  const lineHeight = 36;
  const paddingY = 44;
  const height = paddingY * 2 + rows.length * lineHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#d8ccb8';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, width - 36, height - 36);

  let y = paddingY + 18;
  for (const row of rows) {
    if (row.hr) {
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = '#333333';
      ctx.beginPath();
      ctx.moveTo(42, y - 10);
      ctx.lineTo(width - 42, y - 10);
      ctx.stroke();
      ctx.restore();
      y += lineHeight;
      continue;
    }
    ctx.fillStyle = row.small ? '#444444' : '#111111';
    const fontSize = row.small ? 18 : row.bold ? 22 : 20;
    ctx.font = `${row.bold ? '700' : '500'} ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    if (row.center) {
      ctx.textAlign = 'center';
      ctx.fillText(row.text, width / 2, y);
    } else if (row.right) {
      ctx.textAlign = 'left';
      ctx.fillText(row.text, 42, y);
      ctx.textAlign = 'right';
      ctx.fillText(row.right, width - 42, y);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(row.text, 42, y);
    }
    y += lineHeight;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export image.'));
    }, 'image/png');
  });
}

export function PrintPreviewModal({ doc, onClose, onNotify }: PrintPreviewModalProps) {
  const previewRef = useRef<HTMLDivElement>(null);
  const [printHint, setPrintHint] = useState(false);

  const title =
    doc.kind === 'bill'
      ? `Customer Bill · BILL-${doc.session.bill?.number ?? ''}`
      : doc.kind === 'ticket'
        ? `Kitchen Ticket · ${orderRef(doc.order.number)}`
        : `Printable QR Sheet (${doc.tables.length} table${doc.tables.length === 1 ? '' : 's'})`;

  const subtitle =
    doc.kind === 'bill'
      ? 'Ready for thermal receipt printer, PDF print, or download'
      : doc.kind === 'ticket'
        ? 'Kitchen preparation slip'
        : 'A4 / Letter standee cut sheet';

  const handlePrintNow = () => {
    setPrintHint(true);
    try {
      window.print();
    } catch {
      onNotify?.('System print was blocked by the preview frame. Use Download HTML or Save PNG.');
    }
  };

  const handleDownloadHtml = () => {
    const content = previewRef.current?.innerHTML ?? '';
    const isQr = doc.kind === 'qr';
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { margin: 16px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #fff; color: #000; }
  .print-doc { width: 72mm; margin: 0 auto; font-size: 11px; line-height: 1.45; }
  .print-doc h1 { font-family: Georgia, serif; font-size: 16px; text-align: center; margin: 0; }
  .print-center { text-align: center; }
  .print-title { letter-spacing: 0.16em; font-size: 10px; font-weight: 700; margin: 4px 0 0; }
  .print-small { font-size: 9px; }
  .print-doc hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  .print-row { display: flex; justify-content: space-between; gap: 8px; }
  .print-item { margin: 3px 0; }
  .print-note { margin: 2px 0 4px 8px; font-size: 9.5px; }
  .print-stamp { font-weight: 700; letter-spacing: 0.12em; margin-top: 6px; }
  .print-grand { border-top: 1px solid #000; margin-top: 4px; padding-top: 4px; font-size: 12.5px; }
  .print-qr-sheet { display: grid; grid-template-columns: repeat(${isQr && doc.style === 'sticker' ? 3 : 2}, minmax(0, 1fr)); gap: 10mm; max-width: 190mm; margin: 0 auto; font-family: system-ui, sans-serif; }
  .print-qr-card { break-inside: avoid; border: 1.5px dashed #b9a47e; border-radius: 10px; padding: 6mm; text-align: center; display: grid; justify-items: center; gap: 3.5mm; }
  .print-qr-head { width: 100%; padding-bottom: 3mm; border-bottom: 1px solid #e5d8bf; }
  .print-qr-brand { margin: 0 0 2px; font-size: 9px; letter-spacing: 0.16em; text-transform: uppercase; font-weight: 700; color: #84181c; }
  .print-qr-head h2 { margin: 0; font-family: Georgia, serif; font-size: 20px; }
  .print-qr-head span { font-size: 10px; color: #5c4b43; }
  .print-qr-code { padding: 2mm; border: 1px solid #eadcc2; border-radius: 8px; background: #fff; }
  .print-qr-foot strong { display: block; font-size: 11px; margin-bottom: 2px; }
  .print-qr-foot p { margin: 0; font-size: 9.5px; color: #4a3b34; }
  .print-qr-foot small { display: block; margin-top: 4px; font-size: 7.5px; color: #6b5c54; word-break: break-all; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>${content}<script>window.onload = function(){ window.print(); };</script></body>
</html>`;
    const filename =
      doc.kind === 'bill'
        ? `bill-${doc.session.bill?.number ?? 'receipt'}.html`
        : doc.kind === 'ticket'
          ? `kitchen-ticket-${doc.order.number}.html`
          : `table-qr-sheet.html`;
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);
    onNotify?.(`Downloaded printable file: ${filename}`);
  };

  const handleDownloadPng = async () => {
    if (doc.kind === 'qr') return;
    try {
      const blob = await renderReceiptPng(doc);
      const filename =
        doc.kind === 'bill'
          ? `bill-${doc.session.bill?.number ?? 'receipt'}.png`
          : `kitchen-ticket-${doc.order.number}.png`;
      downloadBlob(blob, filename);
      onNotify?.(`Downloaded receipt image: ${filename}`);
    } catch {
      onNotify?.('Could not create receipt PNG image.');
    }
  };

  return (
    <Modal
      wide
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <div className="modal-actions print-modal-actions">
          <button type="button" className="btn btn-primary" onClick={handlePrintNow}>
            Print Now
          </button>
          <button type="button" className="btn btn-outline" onClick={handleDownloadHtml}>
            Download Printable HTML
          </button>
          {doc.kind !== 'qr' ? (
            <button type="button" className="btn btn-outline" onClick={() => void handleDownloadPng()}>
              Save Receipt PNG
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      <div className="print-preview-wrap">
        {printHint ? (
          <p className="print-preview-hint">
            If the browser print dialog did not open inside the embedded preview, click{' '}
            <strong>Download Printable HTML</strong> (opens &amp; prints in any tab) or{' '}
            <strong>Save Receipt PNG</strong>.
          </p>
        ) : null}
        <div
          ref={previewRef}
          className={doc.kind === 'qr' ? 'print-preview-sheet is-wide' : 'print-preview-sheet'}
        >
          <PrintDocContent doc={doc} />
        </div>
      </div>
    </Modal>
  );
}
