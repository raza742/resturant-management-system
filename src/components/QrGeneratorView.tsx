import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { RESTAURANT, TABLES } from '../data';
import type { QrCardStyle, TableMeta } from '../types';

interface QrGeneratorViewProps {
  onPrintQr: (payload: {
    tables: TableMeta[];
    baseUrl: string;
    style: QrCardStyle;
    caption: string;
    includeUrl: boolean;
  }) => void;
  onOpenCustomerTable: (tableId: string) => void;
  onBackToOverview: () => void;
  onNotify: (message: string) => void;
}

const DEFAULT_CAPTION = 'Scan with your phone camera to browse menu, order & call a waiter';

function sanitizeBaseUrl(value: string, fallback: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

async function renderBrandedQrPng(
  svgElement: SVGSVGElement,
  table: TableMeta,
  targetUrl: string,
  style: QrCardStyle,
  caption: string,
  includeUrl: boolean,
): Promise<Blob> {
  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgElement);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not render QR vector image.'));
    img.src = svgUrl;
  });

  try {
    const isTent = style === 'tent';
    const width = 900;
    const height = isTent ? 1160 : 940;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable.');

    // Warm ivory background
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, width, height);

    // Subtle outer border frame
    ctx.strokeStyle = '#dfd0b2';
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 36);
    ctx.stroke();

    // Header band
    const bandHeight = isTent ? 180 : 124;
    const bandGrad = ctx.createLinearGradient(0, 28, width, bandHeight);
    bandGrad.addColorStop(0, '#84181c');
    bandGrad.addColorStop(1, '#bd252b');
    ctx.save();
    drawRoundedRect(ctx, 28, 28, width - 56, bandHeight, 36);
    ctx.clip();
    ctx.fillStyle = bandGrad;
    ctx.fillRect(28, 28, width - 56, bandHeight);
    // Gold bottom stripe on header
    ctx.fillStyle = '#e5b84b';
    ctx.fillRect(28, 28 + bandHeight - 8, width - 56, 8);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9a6';
    ctx.font = '700 22px Georgia, serif';
    ctx.fillText(RESTAURANT.name.toUpperCase(), width / 2, isTent ? 84 : 74);

    ctx.fillStyle = '#ffffff';
    ctx.font = isTent ? '700 44px Georgia, serif' : '700 34px Georgia, serif';
    ctx.fillText(`TABLE ${table.id}`, width / 2, isTent ? 142 : 118);

    // Subtitle metadata
    ctx.fillStyle = '#6f5c52';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `${table.zone}  ·  ${table.seats} Seats`,
      width / 2,
      isTent ? 256 : 196,
    );

    // Crisp white QR frame
    const qrBoxSize = isTent ? 500 : 450;
    const qrX = (width - qrBoxSize) / 2;
    const qrY = isTent ? 296 : 228;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e6d7b9';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 26);
    ctx.fill();
    ctx.stroke();

    const qrPad = 26;
    ctx.drawImage(qrImg, qrX + qrPad, qrY + qrPad, qrBoxSize - qrPad * 2, qrBoxSize - qrPad * 2);

    // Scan CTA & instructions
    ctx.fillStyle = '#1f1612';
    ctx.font = '700 30px Georgia, serif';
    ctx.fillText('Scan to Order & Call Waiter', width / 2, qrY + qrBoxSize + 64);

    ctx.fillStyle = '#5c4b43';
    ctx.font = '500 22px system-ui, -apple-system, sans-serif';
    const captionLines = wrapLines(ctx, caption || DEFAULT_CAPTION, width - 140);
    captionLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, qrY + qrBoxSize + 106 + idx * 32);
    });

    if (includeUrl) {
      ctx.fillStyle = '#7e6d63';
      ctx.font = '500 18px ui-monospace, SFMono-Regular, monospace';
      const clippedUrl = targetUrl.length > 62 ? `${targetUrl.slice(0, 59)}…` : targetUrl;
      ctx.fillText(clippedUrl, width / 2, height - 56);
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG export failed.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function QrGeneratorView({
  onPrintQr,
  onOpenCustomerTable,
  onBackToOverview,
  onNotify,
}: QrGeneratorViewProps) {
  const defaultOrigin = (import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, '');
  const [zoneFilter, setZoneFilter] = useState<'all' | string>('all');
  const [cardStyle, setCardStyle] = useState<QrCardStyle>('tent');
  const [baseUrlInput, setBaseUrlInput] = useState(defaultOrigin);
  const [caption, setCaption] = useState(DEFAULT_CAPTION);
  const [includeUrl, setIncludeUrl] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => TABLES.map((t) => t.id));
  const [busyId, setBusyId] = useState<string | null>(null);

  const zones = useMemo(
    () => Array.from(new Set(TABLES.map((table) => table.zone))),
    [],
  );

  const visibleTables = useMemo(
    () => (zoneFilter === 'all' ? TABLES : TABLES.filter((table) => table.zone === zoneFilter)),
    [zoneFilter],
  );

  const effectiveBaseUrl = useMemo(
    () => sanitizeBaseUrl(baseUrlInput, defaultOrigin),
    [baseUrlInput, defaultOrigin],
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedTables = useMemo(
    () => TABLES.filter((table) => selectedSet.has(table.id)),
    [selectedSet],
  );

  const toggleTable = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  };

  const selectFiltered = () => {
    const visibleIds = visibleTables.map((table) => table.id);
    setSelectedIds((current) => Array.from(new Set([...current, ...visibleIds])));
  };

  const clearSelection = () => setSelectedIds([]);

  const handleDownloadPng = async (table: TableMeta) => {
    const svgEl = document.getElementById(`qr-svg-${table.id}`) as SVGSVGElement | null;
    if (!svgEl) {
      onNotify(`Could not locate QR graphic for Table ${table.id}.`);
      return;
    }
    setBusyId(table.id);
    try {
      const targetUrl = `${effectiveBaseUrl}/order?table=${encodeURIComponent(table.id)}`;
      const blob = await renderBrandedQrPng(svgEl, table, targetUrl, cardStyle, caption, includeUrl);
      triggerFileDownload(blob, `gillani-table-${table.id}-qr.png`);
      onNotify(`Downloaded printable PNG card for Table ${table.id}`);
    } catch {
      onNotify(`Could not export PNG for Table ${table.id}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadSvg = (table: TableMeta) => {
    const svgEl = document.getElementById(`qr-svg-${table.id}`) as SVGSVGElement | null;
    if (!svgEl) {
      onNotify(`Could not locate QR SVG for Table ${table.id}.`);
      return;
    }
    const serializer = new XMLSerializer();
    const rawSvg = serializer.serializeToString(svgEl);
    const blob = new Blob([rawSvg], { type: 'image/svg+xml;charset=utf-8' });
    triggerFileDownload(blob, `gillani-table-${table.id}-qr.svg`);
    onNotify(`Downloaded vector SVG for Table ${table.id}`);
  };

  const handleDownloadBatchPng = async () => {
    if (!selectedTables.length) {
      onNotify('Select at least one table to download.');
      return;
    }
    setBusyId('batch');
    let exported = 0;
    try {
      for (const table of selectedTables) {
        const svgEl = document.getElementById(`qr-svg-${table.id}`) as SVGSVGElement | null;
        if (!svgEl) continue;
        const targetUrl = `${effectiveBaseUrl}/order?table=${encodeURIComponent(table.id)}`;
        const blob = await renderBrandedQrPng(svgEl, table, targetUrl, cardStyle, caption, includeUrl);
        triggerFileDownload(blob, `gillani-table-${table.id}-qr.png`);
        exported += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 140));
      }
      if (exported > 0) {
        onNotify(`Downloaded ${exported} printable QR card PNG${exported === 1 ? '' : 's'}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePrintSelected = () => {
    if (!selectedTables.length) {
      onNotify('Select at least one table to print.');
      return;
    }
    onPrintQr({
      tables: selectedTables,
      baseUrl: effectiveBaseUrl,
      style: cardStyle,
      caption: caption.trim() || DEFAULT_CAPTION,
      includeUrl,
    });
  };

  return (
    <div className="role-dashboard role-admin qr-studio">
      <section className="page-intro role-intro">
        <div>
          <p className="eyebrow">Gillani Hotel and Restaurant · Print Studio</p>
          <h2>Table QR Code Generator</h2>
          <p className="lead">
            Generate, preview, download, and print branded QR standees for every dine-in table.
            Guests scan to open their table&apos;s live menu, track kitchen status, and call a waiter.
          </p>
        </div>
        <div className="intro-actions">
          <button type="button" className="btn btn-outline" onClick={onBackToOverview}>
            ← Back to Overview
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePrintSelected}
            disabled={!selectedTables.length}
          >
            Print selected ({selectedTables.length})
          </button>
        </div>
      </section>

      <section className="role-section qr-studio-controls" aria-label="QR code configuration">
        <div className="qr-controls-grid">
          <div className="qr-control-field">
            <label className="qr-control-label" htmlFor="qr-base-url-input">
              Public guest ordering base URL
            </label>
            <div className="qr-url-row">
              <input
                id="qr-base-url-input"
                type="url"
                value={baseUrlInput}
                onChange={(event) => setBaseUrlInput(event.target.value)}
                placeholder={defaultOrigin}
              />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setBaseUrlInput(defaultOrigin)}
              >
                Use current URL
              </button>
            </div>
            <small>
              Active QR target: <code>{effectiveBaseUrl}/order?table=T1</code>
            </small>
          </div>

          <div className="qr-control-field">
            <label className="qr-control-label" htmlFor="qr-caption-input">
              Table card caption
            </label>
            <input
              id="qr-caption-input"
              type="text"
              maxLength={96}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder={DEFAULT_CAPTION}
            />
            <label className="qr-checkbox-inline">
              <input
                type="checkbox"
                checked={includeUrl}
                onChange={(event) => setIncludeUrl(event.target.checked)}
              />
              <span>Show direct link at bottom of printed card</span>
            </label>
          </div>
        </div>

        <div className="qr-toolbar-row">
          <div className="qr-filter-group" role="group" aria-label="Filter tables by zone">
            <button
              type="button"
              className={zoneFilter === 'all' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
              onClick={() => setZoneFilter('all')}
            >
              All tables ({TABLES.length})
            </button>
            {zones.map((zone) => (
              <button
                key={zone}
                type="button"
                className={zoneFilter === zone ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
                onClick={() => setZoneFilter(zone)}
              >
                {zone}
              </button>
            ))}
          </div>

          <div className="qr-filter-group" role="group" aria-label="Card print layout">
            <button
              type="button"
              className={cardStyle === 'tent' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
              onClick={() => setCardStyle('tent')}
            >
              Table Tent Card
            </button>
            <button
              type="button"
              className={cardStyle === 'sticker' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
              onClick={() => setCardStyle('sticker')}
            >
              Compact Sticker
            </button>
          </div>
        </div>

        <div className="qr-batch-bar">
          <span className="qr-batch-count">
            <strong>{selectedTables.length}</strong> of {TABLES.length} tables selected for batch print or export
          </span>
          <div className="qr-batch-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={selectFiltered}>
              Select visible ({visibleTables.length})
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={clearSelection}
              disabled={!selectedTables.length}
            >
              Clear selection
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void handleDownloadBatchPng()}
              disabled={!selectedTables.length || busyId === 'batch'}
            >
              {busyId === 'batch' ? 'Exporting PNGs…' : `Download selected PNGs (${selectedTables.length})`}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handlePrintSelected}
              disabled={!selectedTables.length}
            >
              Print selected sheet
            </button>
          </div>
        </div>
      </section>

      <section className="qr-studio-grid" aria-label="Table QR code cards">
        {visibleTables.map((table) => {
          const tableUrl = `${effectiveBaseUrl}/order?table=${encodeURIComponent(table.id)}`;
          const isSelected = selectedSet.has(table.id);
          return (
            <article
              key={table.id}
              className={isSelected ? 'qr-studio-card is-selected' : 'qr-studio-card'}
            >
              <div className="qr-studio-card-top">
                <label className="qr-select-toggle">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleTable(table.id)}
                  />
                  <span>Include in print batch</span>
                </label>
                <span className="qr-zone-meta">
                  {table.zone} · {table.seats} seats
                </span>
              </div>

              <div className={cardStyle === 'tent' ? 'qr-card-preview is-tent' : 'qr-card-preview is-sticker'}>
                <div className="qr-card-preview-head">
                  <small>{RESTAURANT.name}</small>
                  <h3>Table {table.id}</h3>
                </div>
                <div className="qr-card-preview-code">
                  <QRCodeSVG
                    id={`qr-svg-${table.id}`}
                    value={tableUrl}
                    size={cardStyle === 'tent' ? 164 : 140}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#17110e"
                    includeMargin
                  />
                </div>
                <div className="qr-card-preview-foot">
                  <strong>Scan to Order &amp; Call Waiter</strong>
                  <p>{caption.trim() || DEFAULT_CAPTION}</p>
                  {includeUrl ? <code>{tableUrl}</code> : null}
                </div>
              </div>

              <div className="qr-studio-card-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    onPrintQr({
                      tables: [table],
                      baseUrl: effectiveBaseUrl,
                      style: cardStyle,
                      caption: caption.trim() || DEFAULT_CAPTION,
                      includeUrl,
                    })
                  }
                >
                  Print {table.id}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busyId === table.id}
                  onClick={() => void handleDownloadPng(table)}
                >
                  {busyId === table.id ? 'Saving…' : 'Download PNG'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => handleDownloadSvg(table)}
                >
                  SVG
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onOpenCustomerTable(table.id)}
                >
                  Test menu →
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
