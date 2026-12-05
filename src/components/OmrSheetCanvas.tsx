import type { RefObject } from 'react';
import { jsPDF } from 'jspdf';
import { getOmrTemplate } from '../omrTemplate.ts';
import type { CenterBranding, QuestionCount } from '../types.ts';

export type SheetsPerPage = 1 | 2 | 4 | 6;

export const SHEETS_PER_PAGE_OPTIONS: readonly SheetsPerPage[] = [1, 2, 4, 6];

export function getSheetGridDimensions(sheetsPerPage: SheetsPerPage): {
  cols: number;
  rows: number;
} {
  if (sheetsPerPage === 2) return { cols: 1, rows: 2 };
  if (sheetsPerPage === 4) return { cols: 2, rows: 2 };
  if (sheetsPerPage === 6) return { cols: 2, rows: 3 };
  return { cols: 1, rows: 1 };
}

interface OmrSheetCanvasProps {
  questionCount: QuestionCount;
  isMilliy45?: boolean;
  title?: string;
  classNameLabel?: string;
  branding?: CenterBranding;
  svgRef?: RefObject<SVGSVGElement | null>;
}

function FinderSquare({ cx, cy, size }: { cx: number; cy: number; size: number }) {
  const half = size / 2;
  const module = size / 7;
  const whiteSize = size - module * 2;
  const innerSize = module * 3;
  return (
    <g>
      <rect x={cx - half} y={cy - half} width={size} height={size} fill="#000000" />
      <rect
        x={cx - whiteSize / 2}
        y={cy - whiteSize / 2}
        width={whiteSize}
        height={whiteSize}
        fill="#ffffff"
      />
      <rect
        x={cx - innerSize / 2}
        y={cy - innerSize / 2}
        width={innerSize}
        height={innerSize}
        fill="#000000"
      />
    </g>
  );
}

export async function downloadOmrSheetPdf(
  svgEl: SVGSVGElement | null,
  sheetTitle: string,
  questionCount: number,
  sheetsPerPage: SheetsPerPage = 1
): Promise<void> {
  if (!svgEl) return;

  const viewBox = svgEl.viewBox.baseVal;
  const vbW = viewBox?.width || 1000;
  const vbH = viewBox?.height || 1360;

  const renderScale = sheetsPerPage === 1 ? 2 : 1.75;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(Math.round(vbW * renderScale)));
  clone.setAttribute('height', String(Math.round(vbH * renderScale)));

  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Titul tasvirini tayyorlab bo‘lmadi.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vbW * renderScale);
    canvas.height = Math.round(vbH * renderScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas ochib bo‘lmadi.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const imgData = canvas.toDataURL('image/png');
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 5;
    const gap = sheetsPerPage === 1 ? 0 : 4;
    const { cols, rows } = getSheetGridDimensions(sheetsPerPage);

    const cellW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
    const cellH = (pageH - margin * 2 - gap * (rows - 1)) / rows;
    const ratio = Math.min(cellW / vbW, cellH / vbH);
    const drawW = vbW * ratio;
    const drawH = vbH * ratio;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cellX = margin + c * (cellW + gap);
        const cellY = margin + r * (cellH + gap);
        const offsetX = cellX + (cellW - drawW) / 2;
        const offsetY = cellY + (cellH - drawH) / 2;
        doc.addImage(imgData, 'PNG', offsetX, offsetY, drawW, drawH);
      }
    }

    // Crisp dashed scissor cut guides when multiple sheets share an A4 Portrait page
    if (sheetsPerPage > 1) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.setLineDashPattern([2, 2], 0);
      for (let c = 1; c < cols; c++) {
        const lineX = margin + c * cellW + (c - 0.5) * gap;
        doc.line(lineX, margin, lineX, pageH - margin);
      }
      for (let r = 1; r < rows; r++) {
        const lineY = margin + r * cellH + (r - 0.5) * gap;
        doc.line(margin, lineY, pageW - margin, lineY);
      }
      doc.setLineDashPattern([], 0);
    }

    const safeName =
      sheetTitle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '_')
        .replace(/^_+|_+$/g, '') || `titul_${questionCount}_savol`;

    const suffix = sheetsPerPage > 1 ? `_${sheetsPerPage}ta` : '';
    doc.save(`${safeName}${suffix}_titul.pdf`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function OmrSheetCanvas({
  questionCount,
  isMilliy45 = questionCount === 45,
  title = '',
  classNameLabel = '',
  branding,
  svgRef,
}: OmrSheetCanvasProps) {
  const safeCount = Math.max(1, Math.min(150, Math.round(questionCount)));
  const useMilliy = safeCount === 45 && isMilliy45;
  const tpl = getOmrTemplate(safeCount, useMilliy);

  const brandName = branding?.centerName?.trim() ?? '';
  const brandPhone = branding?.centerPhone?.trim() ?? '';
  const brandLogo = branding?.centerLogoDataUrl ?? null;
  const hasBrandHeaderText = Boolean(brandName || brandPhone);

  // Clean left-aligned header text region (80..782) so it never touches corner markers or KOD strip
  const textX = brandLogo ? 156 : 80;
  const textAnchor = 'start';
  const titleTruncLen = brandLogo ? 36 : 42;

  const displayTitle = title.trim()
    ? title.trim().toUpperCase()
    : useMilliy
    ? 'MILLIY SERTIFIKAT JAVOB VARAG‘I (1–45)'
    : `JAVOB VARAG‘I (${safeCount} SAVOL)`;

  const stripCount = tpl.codeBits.length;
  const stripStep = stripCount >= 8 ? 12 : 14;
  const stripStartX = 854 - ((stripCount - 1) * stripStep + 9) / 2;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${tpl.width} ${tpl.height}`}
      className="w-full h-auto block select-none bg-white"
      role="img"
      aria-label={displayTitle}
    >
      <rect x="0" y="0" width={tpl.width} height={tpl.height} fill="#ffffff" />

      {/* 4 Sleek Concentric Corner Registration Targets */}
      <FinderSquare cx={tpl.markers.tl.cx} cy={tpl.markers.tl.cy} size={tpl.markers.size} />
      <FinderSquare cx={tpl.markers.tr.cx} cy={tpl.markers.tr.cy} size={tpl.markers.size} />
      <FinderSquare cx={tpl.markers.bl.cx} cy={tpl.markers.bl.cy} size={tpl.markers.size} />
      <FinderSquare cx={tpl.markers.br.cx} cy={tpl.markers.br.cy} size={tpl.markers.size} />

      {/* Middle Side Markers on 45-question Milliy Sertifikat page */}
      {tpl.markers.midLeft && (
        <rect
          x={tpl.markers.midLeft.cx - 6}
          y={tpl.markers.midLeft.cy - 6}
          width={12}
          height={12}
          fill="#000000"
        />
      )}
      {tpl.markers.midRight && (
        <rect
          x={tpl.markers.midRight.cx - 6}
          y={tpl.markers.midRight.cy - 6}
          width={12}
          height={12}
          fill="#000000"
        />
      )}

      {/* Header Title, Optional Center Logo & Sheet-Specific Binary Code Strip */}
      {brandLogo && (
        <g>
          <image
            href={brandLogo}
            x={82}
            y={18}
            width={56}
            height={56}
            preserveAspectRatio="xMidYMid meet"
          />
          <line
            x1={146}
            y1={22}
            x2={146}
            y2={70}
            stroke="#cbd5e1"
            strokeWidth={1.3}
          />
        </g>
      )}
      {hasBrandHeaderText && (
        <text
          x={textX}
          y={30}
          textAnchor={textAnchor}
          fill="#0F294A"
          fontSize={11.5}
          fontWeight={800}
          fontFamily="sans-serif"
        >
          {[brandName.toUpperCase(), brandPhone].filter(Boolean).join(' · ').slice(0, 52)}
        </text>
      )}
      <text
        x={textX}
        y={hasBrandHeaderText ? 50 : brandLogo ? 42 : 42}
        textAnchor={textAnchor}
        fill="#0f172a"
        fontSize={hasBrandHeaderText ? 17.5 : 19}
        fontWeight={800}
        fontFamily="sans-serif"
      >
        {displayTitle.length > titleTruncLen
          ? `${displayTitle.slice(0, titleTruncLen)}…`
          : displayTitle}
      </text>
      <text
        x={textX}
        y={hasBrandHeaderText ? 69 : brandLogo ? 63 : 63}
        textAnchor={textAnchor}
        fill="#475569"
        fontSize={11}
        fontFamily="sans-serif"
      >
        {useMilliy
          ? '1–35 doirachalarni bo‘yang · 36–45 da ustoz to‘g‘riga ✓ bo‘yaydi'
          : `Doirachalarni qora yoki ko‘k ruchkada to‘liq bo‘yang (${safeCount} ta savol)`}
      </text>

      {/* Binary Sheet Identifier Strip */}
      <g>
        <rect
          x={796}
          y={22}
          width={116}
          height={46}
          rx={5}
          fill="#ffffff"
          stroke="#0F294A"
          strokeWidth={1.4}
        />
        <text
          x={854}
          y={38}
          textAnchor="middle"
          fill="#0F294A"
          fontSize={11}
          fontWeight={700}
          fontFamily="monospace"
        >
          KOD: {safeCount} TA
        </text>
        {tpl.codeBits.map((bit, idx) => (
          <rect
            key={idx}
            x={stripStartX + idx * stripStep}
            y={45}
            width={9}
            height={15}
            fill={bit === 1 ? '#0f172a' : '#e2e8f0'}
          />
        ))}
      </g>

      {/* Top Identity Bar: Familiya, Ism, Guruh/Sinf, Sana */}
      <g>
        <rect
          x={34}
          y={92}
          width={932}
          height={94}
          rx={6}
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth={2.2}
        />
        <line x1={34} y1={139} x2={966} y2={139} stroke="#0f172a" strokeWidth={1.4} />
        <line x1={634} y1={92} x2={634} y2={186} stroke="#0f172a" strokeWidth={1.4} />

        <text x={48} y={121} fill="#0f172a" fontSize={14} fontWeight={700} fontFamily="sans-serif">
          Familiya:
        </text>
        <text x={48} y={168} fill="#0f172a" fontSize={14} fontWeight={700} fontFamily="sans-serif">
          Ism:
        </text>
        <text x={648} y={121} fill="#0f172a" fontSize={13.5} fontWeight={700} fontFamily="sans-serif">
          {classNameLabel.trim() ? `Sinf: ${classNameLabel.trim().slice(0, 22)}` : 'Guruh / Sinf:'}
        </text>
        <text x={648} y={168} fill="#0f172a" fontSize={13.5} fontWeight={700} fontFamily="sans-serif">
          Sana:
        </text>
      </g>

      {/* ID Raqam Bubble Matrix */}
      <g>
        <rect
          x={tpl.idBoxRect.x}
          y={tpl.idBoxRect.y}
          width={tpl.idBoxRect.w}
          height={tpl.idBoxRect.h}
          rx={6}
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth={2}
        />
        <text
          x={tpl.idBoxRect.x + tpl.idBoxRect.w / 2}
          y={tpl.idBoxRect.y + 17}
          textAnchor="middle"
          fill="#0F294A"
          fontSize={12}
          fontWeight={800}
          fontFamily="sans-serif"
        >
          ID RAQAM
        </text>
        {tpl.idColumns.map((col) => (
          <g key={col.colIndex}>
            <rect
              x={col.x}
              y={col.y}
              width={col.w}
              height={col.h}
              fill="#f8fafc"
              stroke="#334155"
              strokeWidth={1.2}
            />
            {col.bubbles.map((b) => (
              <g key={`${col.colIndex}-${b.value}`}>
                <circle
                  cx={b.cx}
                  cy={b.cy}
                  r={b.r}
                  fill="#ffffff"
                  stroke="#334155"
                  strokeWidth={1.4}
                />
                <text
                  x={b.cx}
                  y={b.cy + 3.4}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="monospace"
                >
                  {b.value}
                </text>
              </g>
            ))}
          </g>
        ))}
      </g>

      {/* Balanced Portrait Guide & Teacher Score Box below ID on Standard Sheets (keeps left side crisp & void-free) */}
      {!useMilliy && (
        <g>
          <rect
            x={34}
            y={644}
            width={202}
            height={614}
            rx={6}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={1.6}
          />
          <rect
            x={34}
            y={644}
            width={202}
            height={34}
            rx={4}
            fill="#f1f5f9"
            stroke="#0f172a"
            strokeWidth={1.4}
          />
          <text
            x={135}
            y={665}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={11.5}
            fontWeight={800}
            fontFamily="sans-serif"
          >
            BO‘YASH NAMUNASI
          </text>

          {/* Correct filled example */}
          <text x={50} y={705} fill="#0F294A" fontSize={11} fontWeight={700} fontFamily="sans-serif">
            To‘g‘ri:
          </text>
          <circle cx={120} cy={701} r={9} fill="#0f172a" stroke="#0f172a" strokeWidth={1.5} />
          <circle cx={146} cy={701} r={9} fill="#ffffff" stroke="#334155" strokeWidth={1.3} />
          <circle cx={172} cy={701} r={9} fill="#ffffff" stroke="#334155" strokeWidth={1.3} />

          {/* Wrong examples */}
          <text x={50} y={736} fill="#64748b" fontSize={11} fontWeight={600} fontFamily="sans-serif">
            Xato:
          </text>
          <circle cx={120} cy={732} r={9} fill="#ffffff" stroke="#334155" strokeWidth={1.3} />
          <path d="M114 726 L126 738 M126 726 L114 738" stroke="#334155" strokeWidth={1.6} />
          <circle cx={146} cy={732} r={9} fill="#ffffff" stroke="#334155" strokeWidth={1.3} />
          <path d="M141 732 L145 736 L152 727" fill="none" stroke="#334155" strokeWidth={1.6} />
          <circle cx={172} cy={732} r={9} fill="#ffffff" stroke="#334155" strokeWidth={1.3} />
          <circle cx={172} cy={732} r={3.5} fill="#334155" />

          <line x1={46} y1={758} x2={224} y2={758} stroke="#cbd5e1" strokeWidth={1.2} />
          <text
            x={135}
            y={782}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={11.5}
            fontWeight={800}
            fontFamily="sans-serif"
          >
            NATIJA VA BALL
          </text>

          <text x={48} y={818} fill="#334155" fontSize={11.5} fontWeight={700} fontFamily="sans-serif">
            To‘g‘ri javob:
          </text>
          <line x1={48} y1={844} x2={220} y2={844} stroke="#94a3b8" strokeWidth={1.2} />

          <text x={48} y={878} fill="#334155" fontSize={11.5} fontWeight={700} fontFamily="sans-serif">
            Jami ball / %:
          </text>
          <line x1={48} y1={904} x2={220} y2={904} stroke="#94a3b8" strokeWidth={1.2} />

          <text x={48} y={938} fill="#334155" fontSize={11.5} fontWeight={700} fontFamily="sans-serif">
            Ustoz imzosi:
          </text>
          <line x1={48} y1={968} x2={220} y2={968} stroke="#94a3b8" strokeWidth={1.2} />

          <line x1={46} y1={992} x2={224} y2={992} stroke="#cbd5e1" strokeWidth={1.2} />
          <text
            x={135}
            y={1016}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={11}
            fontWeight={700}
            fontFamily="sans-serif"
          >
            ESLATMA
          </text>
          <text x={48} y={1042} fill="#475569" fontSize={10} fontFamily="sans-serif">
            1. 4 burchakdagi qora
          </text>
          <text x={48} y={1058} fill="#475569" fontSize={10} fontFamily="sans-serif">
            belgilarni buklamang.
          </text>
          <text x={48} y={1082} fill="#475569" fontSize={10} fontFamily="sans-serif">
            2. Doirachani chetidan
          </text>
          <text x={48} y={1098} fill="#475569" fontSize={10} fontFamily="sans-serif">
            chiqarmay to‘liq bo‘yang.
          </text>
          <text x={48} y={1122} fill="#475569" fontSize={10} fontFamily="sans-serif">
            3. Bir savolda 2 ta
          </text>
          <text x={48} y={1138} fill="#475569" fontSize={10} fontFamily="sans-serif">
            belgi qo‘ymang.
          </text>
          <text x={48} y={1162} fill="#475569" fontSize={10} fontFamily="sans-serif">
            4. ID raqamingizni
          </text>
          <text x={48} y={1178} fill="#475569" fontSize={10} fontFamily="sans-serif">
            aniq belgilang.
          </text>
        </g>
      )}

      {/* Optional right card when question count <= 12 (1 column mode) */}
      {!useMilliy && tpl.mcColumnBoxes.length === 1 && (
        <g>
          <rect
            x={678}
            y={204}
            width={288}
            height={1054}
            rx={6}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={1.6}
          />
          <rect
            x={678}
            y={204}
            width={288}
            height={36}
            rx={4}
            fill="#f1f5f9"
            stroke="#0f172a"
            strokeWidth={1.4}
          />
          <text
            x={822}
            y={227}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={12}
            fontWeight={800}
            fontFamily="sans-serif"
          >
            QORALAMA VA IZOHLAR
          </text>
          {Array.from({ length: 16 }, (_, li) => (
            <line
              key={li}
              x1={698}
              y1={296 + li * 58}
              x2={946}
              y2={296 + li * 58}
              stroke="#cbd5e1"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          ))}
        </g>
      )}

      {/* Answer Bubble Columns */}
      {tpl.mcColumnBoxes.map((col, colIdx) => (
        <g key={colIdx}>
          <rect
            x={col.x}
            y={col.y}
            width={col.w}
            height={col.h}
            rx={6}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={2}
          />
          <line
            x1={col.x}
            y1={col.y + 36}
            x2={col.x + col.w}
            y2={col.y + 36}
            stroke="#cbd5e1"
            strokeWidth={1.2}
          />
          <text
            x={col.x + 20}
            y={col.headerY}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={12}
            fontWeight={800}
            fontFamily="monospace"
          >
            #
          </text>
          {col.headers.map((h) => (
            <text
              key={h.label}
              x={h.cx}
              y={col.headerY}
              textAnchor="middle"
              fill="#0F294A"
              fontSize={12}
              fontWeight={800}
              fontFamily="monospace"
            >
              {h.label}
            </text>
          ))}

          {col.rows.map((row) => (
            <g key={row.qNum}>
              <text
                x={row.labelX}
                y={row.cy + 4}
                textAnchor="end"
                fill="#0f172a"
                fontSize={safeCount > 120 ? 11.5 : 13}
                fontWeight={700}
                fontFamily="monospace"
              >
                {row.qNum}
              </text>
              {row.bubbles.map((b) => (
                <g key={`${row.qNum}-${b.value}`}>
                  <circle
                    cx={b.cx}
                    cy={b.cy}
                    r={b.r}
                    fill="#ffffff"
                    stroke="#334155"
                    strokeWidth={1.5}
                  />
                  <text
                    x={b.cx}
                    y={b.cy + 3.6}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize={safeCount > 120 ? 9 : 10.5}
                    fontWeight={600}
                    fontFamily="monospace"
                  >
                    {b.label}
                  </text>
                </g>
              ))}
            </g>
          ))}
        </g>
      ))}

      {/* 45-Question Milliy Sertifikat Middle Caption & 36-45 Open-Ended Section */}
      {useMilliy && (
        <g>
          <text
            x={500}
            y={661}
            textAnchor="middle"
            fill="#0F294A"
            fontSize={13}
            fontWeight={800}
            fontFamily="sans-serif"
          >
            36–45 SAVOLLAR · YOZMA JAVOBLAR VA USTOZ BAHOLASH DOIRACHALARI (✓ / ✗)
          </text>

          {tpl.openSectionRects.map((rect, idx) => (
            <g key={idx}>
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                rx={6}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={2.2}
              />
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={34}
                fill="#f1f5f9"
                stroke="#0f172a"
                strokeWidth={1.6}
              />
              <line
                x1={rect.x + 42}
                y1={rect.y}
                x2={rect.x + 42}
                y2={rect.y + rect.h}
                stroke="#0f172a"
                strokeWidth={1.4}
              />
              <line
                x1={rect.x + 306}
                y1={rect.y}
                x2={rect.x + 306}
                y2={rect.y + rect.h}
                stroke="#0f172a"
                strokeWidth={1.6}
              />
              <text
                x={rect.x + 21}
                y={rect.headerY}
                textAnchor="middle"
                fill="#0F294A"
                fontSize={12}
                fontWeight={800}
                fontFamily="monospace"
              >
                #
              </text>
              <text
                x={rect.x + 56}
                y={rect.headerY}
                fill="#0F294A"
                fontSize={12}
                fontWeight={800}
                fontFamily="sans-serif"
              >
                Yozma javob (a, b)
              </text>
              <text
                x={rect.x + 380}
                y={rect.headerY}
                textAnchor="middle"
                fill="#0F294A"
                fontSize={12}
                fontWeight={800}
                fontFamily="sans-serif"
              >
                Ustoz (✓ / ✗)
              </text>
            </g>
          ))}

          {tpl.openBoxes.map((row, idx) => {
            const qA = tpl.questions[row.itemIndexA];
            const qB = tpl.questions[row.itemIndexB];
            const isLastInCol = idx === 4 || idx === 9;
            return (
              <g key={row.qNum}>
                {!isLastInCol && (
                  <line
                    x1={row.x}
                    y1={row.y + row.h}
                    x2={row.x + row.w}
                    y2={row.y + row.h}
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                )}
                <text
                  x={row.x + 21}
                  y={row.y + row.h / 2 + 5}
                  textAnchor="middle"
                  fill="#0f172a"
                  fontSize={15}
                  fontWeight={800}
                  fontFamily="monospace"
                >
                  {row.qNum}
                </text>

                <text
                  x={row.boxA.x - 18}
                  y={row.boxA.y + 25}
                  fill="#0f172a"
                  fontSize={12.5}
                  fontWeight={700}
                  fontFamily="monospace"
                >
                  a)
                </text>
                <rect
                  x={row.boxA.x}
                  y={row.boxA.y}
                  width={row.boxA.w}
                  height={row.boxA.h}
                  rx={5}
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth={1.3}
                />

                <text
                  x={row.boxB.x - 18}
                  y={row.boxB.y + 25}
                  fill="#0f172a"
                  fontSize={12.5}
                  fontWeight={700}
                  fontFamily="monospace"
                >
                  b)
                </text>
                <rect
                  x={row.boxB.x}
                  y={row.boxB.y}
                  width={row.boxB.w}
                  height={row.boxB.h}
                  rx={5}
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth={1.3}
                />

                <text
                  x={row.x + 318}
                  y={qA.bubbles[0].cy + 4}
                  fill="#0f172a"
                  fontSize={12.5}
                  fontWeight={700}
                  fontFamily="monospace"
                >
                  a:
                </text>
                {qA.bubbles.map((b) => (
                  <g key={`${row.qNum}a-${b.value}`}>
                    <circle
                      cx={b.cx}
                      cy={b.cy}
                      r={b.r}
                      fill="#ffffff"
                      stroke="#334155"
                      strokeWidth={1.6}
                    />
                    <text
                      x={b.cx}
                      y={b.cy + 4.5}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize={12}
                      fontWeight={700}
                    >
                      {b.label}
                    </text>
                  </g>
                ))}

                <text
                  x={row.x + 318}
                  y={qB.bubbles[0].cy + 4}
                  fill="#0f172a"
                  fontSize={12.5}
                  fontWeight={700}
                  fontFamily="monospace"
                >
                  b:
                </text>
                {qB.bubbles.map((b) => (
                  <g key={`${row.qNum}b-${b.value}`}>
                    <circle
                      cx={b.cx}
                      cy={b.cy}
                      r={b.r}
                      fill="#ffffff"
                      stroke="#334155"
                      strokeWidth={1.6}
                    />
                    <text
                      x={b.cx}
                      y={b.cy + 4.5}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize={12}
                      fontWeight={700}
                    >
                      {b.label}
                    </text>
                  </g>
                ))}
              </g>
            );
          })}
        </g>
      )}

      {/* Bottom Footer Caption */}
      <text
        x={500}
        y={tpl.height - 46}
        textAnchor="middle"
        fill="#64748b"
        fontSize={12}
        fontFamily="monospace"
      >
        {brandName
          ? `${brandName}${brandPhone ? ` · ${brandPhone}` : ''} · ${safeCount} ta savol · KOD-${safeCount}`
          : `TestScan OMR · ${safeCount} ta savol · KOD-${safeCount}`}
      </text>
    </svg>
  );
}

interface OmrPrintablePageProps {
  sheetsPerPage: SheetsPerPage;
  questionCount: QuestionCount;
  isMilliy45?: boolean;
  title?: string;
  classNameLabel?: string;
  branding?: CenterBranding;
  primarySvgRef?: RefObject<SVGSVGElement | null>;
}

export function OmrPrintablePage({
  sheetsPerPage,
  questionCount,
  isMilliy45 = questionCount === 45,
  title = '',
  classNameLabel = '',
  branding,
  primarySvgRef,
}: OmrPrintablePageProps) {
  if (sheetsPerPage === 1) {
    return (
      <OmrSheetCanvas
        svgRef={primarySvgRef}
        questionCount={questionCount}
        isMilliy45={isMilliy45}
        title={title}
        classNameLabel={classNameLabel}
        branding={branding}
      />
    );
  }

  const { cols } = getSheetGridDimensions(sheetsPerPage);

  return (
    <div
      className={`grid gap-2 sm:gap-3 ${cols === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}
    >
      {Array.from({ length: sheetsPerPage }, (_, idx) => (
        <div
          key={idx}
          className={`bg-white border border-dashed border-slate-300 rounded-md p-1 flex items-center justify-center ${
            sheetsPerPage === 2 ? 'max-w-[54%] mx-auto w-full' : 'w-full'
          }`}
        >
          <OmrSheetCanvas
            svgRef={idx === 0 ? primarySvgRef : undefined}
            questionCount={questionCount}
            isMilliy45={isMilliy45}
            title={title}
            classNameLabel={classNameLabel}
            branding={branding}
          />
        </div>
      ))}
    </div>
  );
}
