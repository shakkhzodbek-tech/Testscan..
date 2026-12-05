import {
  ANSWER_LETTERS,
  MILLIY_4_LETTERS,
  MILLIY_6_LETTERS,
  type AnswerValue,
  type QuestionCount,
} from './types.ts';

export interface OmrBubble {
  value: AnswerValue;
  label: string;
  cx: number;
  cy: number;
  r: number;
}

export interface OmrQuestionSpec {
  itemIndex: number; // 0-based scorable index (0..N-1, or 0..54 for 45q)
  displayNum: string; // "1".."35" or "36a".."45b"
  kind: 'mc' | 'open_ab';
  bubbles: OmrBubble[];
  paperRef?: { cx: number; cy: number };
}

export interface OmrIdBubble {
  value: string;
  cx: number;
  cy: number;
  r: number;
}

export interface OmrIdColumn {
  colIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  bubbles: OmrIdBubble[];
}

export interface OmrOpenBoxRow {
  qNum: number;
  x: number;
  y: number;
  w: number;
  h: number;
  boxA: { x: number; y: number; w: number; h: number };
  boxB: { x: number; y: number; w: number; h: number };
  itemIndexA: number;
  itemIndexB: number;
}

export interface OmrRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OmrSheetTemplate {
  questionCount: QuestionCount;
  width: number; // always 1000
  height: number; // always 1360 (A4 Portrait / Knijniy)
  aspectRatio: number; // width / height
  codeBits: number[]; // 7-bit or 8-bit sheet code identifier
  markers: {
    size: number;
    tl: { cx: number; cy: number };
    tr: { cx: number; cy: number };
    bl: { cx: number; cy: number };
    br: { cx: number; cy: number };
    midLeft?: { cx: number; cy: number };
    midRight?: { cx: number; cy: number };
  };
  nameCropRect: OmrRect;
  idBoxRect: OmrRect;
  idColumns: OmrIdColumn[];
  mcColumnBoxes: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    headerY: number;
    headers: Array<{ label: string; cx: number }>;
    rows: Array<{ qNum: number; labelX: number; cy: number; bubbles: OmrBubble[] }>;
  }>;
  openBoxes: OmrOpenBoxRow[];
  openSectionRects: Array<{ x: number; y: number; w: number; h: number; headerY: number }>;
  questions: OmrQuestionSpec[];
}

const SHEET_CODE_MAP: Record<number, number[]> = {
  15: [1, 0, 0, 1, 1, 1, 0],
  20: [1, 0, 1, 0, 1, 0, 1],
  25: [1, 0, 1, 1, 0, 1, 0],
  30: [1, 1, 0, 0, 1, 0, 1],
  45: [1, 1, 0, 1, 0, 1, 1],
  50: [1, 1, 1, 0, 0, 1, 0],
  100: [1, 1, 1, 1, 1, 0, 1],
};

function encodeSheetBits(questionCount: number, isMilliy45: boolean): number[] {
  if (questionCount === 45 && isMilliy45) {
    return SHEET_CODE_MAP[45];
  }
  if (questionCount !== 45 && SHEET_CODE_MAP[questionCount]) {
    return SHEET_CODE_MAP[questionCount];
  }
  return Array.from({ length: 8 }, (_, idx) => (questionCount >> (7 - idx)) & 1);
}

const ID_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const ID_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

function buildIdColumns(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  colCount: number,
  lastColLetters: boolean
): OmrIdColumn[] {
  const cols: OmrIdColumn[] = [];
  const innerPadX = 12;
  const headerTopOffset = 48;
  const colSpan = (boxW - innerPadX * 2) / colCount;
  const rowPitch = Math.min(34, (boxH - headerTopOffset - 12) / 10);
  const bubbleR = Math.min(10, Math.min(colSpan * 0.34, rowPitch * 0.38));

  for (let c = 0; c < colCount; c++) {
    const colX = boxX + innerPadX + c * colSpan;
    const cx = colX + colSpan / 2;
    const values = lastColLetters && c === colCount - 1 ? ID_LETTERS : ID_DIGITS;
    const bubbles: OmrIdBubble[] = values.map((val, rIdx) => ({
      value: val,
      cx,
      cy: boxY + headerTopOffset + rIdx * rowPitch + rowPitch / 2,
      r: bubbleR,
    }));

    cols.push({
      colIndex: c,
      x: colX + 3,
      y: boxY + 22,
      w: colSpan - 6,
      h: 20,
      bubbles,
    });
  }

  return cols;
}

function buildMilliy45Template(): OmrSheetTemplate {
  const width = 1000;
  const height = 1360;
  const markerSize = 42;
  const margin = 44;

  const nameCropRect: OmrRect = { x: 34, y: 92, w: 600, h: 94 };
  const idBoxRect: OmrRect = { x: 34, y: 204, w: 202, h: 422 };
  const idColumns = buildIdColumns(idBoxRect.x, idBoxRect.y, idBoxRect.w, idBoxRect.h, 5, true);

  const questions: OmrQuestionSpec[] = [];
  const mcColumnBoxes: OmrSheetTemplate['mcColumnBoxes'] = [];

  const colConfigs = [
    { start: 1, end: 12, x: 252, w: 228 },
    { start: 13, end: 24, x: 495, w: 228 },
    { start: 25, end: 35, x: 738, w: 228 },
  ];

  const colBoxY = 204;
  const colBoxH = 422;
  const headerY = colBoxY + 24;
  const firstRowY = colBoxY + 52;
  const rowPitch = 30.5;

  colConfigs.forEach((cfg, colIdx) => {
    const isLastCol = colIdx === 2;
    const lettersForHeader = isLastCol ? MILLIY_6_LETTERS : MILLIY_4_LETTERS;
    const labelAreaW = 34;
    const bubbleAreaLeft = cfg.x + labelAreaW + 8;
    const bubbleAreaW = cfg.w - labelAreaW - 18;
    const stepX = bubbleAreaW / lettersForHeader.length;

    const headers = lettersForHeader.map((l, idx) => ({
      label: l,
      cx: bubbleAreaLeft + idx * stepX + stepX / 2,
    }));

    const rows: OmrSheetTemplate['mcColumnBoxes'][number]['rows'] = [];
    for (let qNum = cfg.start; qNum <= cfg.end; qNum++) {
      const rOffset = qNum - cfg.start;
      const cy = firstRowY + rOffset * rowPitch;
      const qLetters = qNum >= 33 ? MILLIY_6_LETTERS : MILLIY_4_LETTERS;
      const rowStep = isLastCol && qNum < 33 ? bubbleAreaW / 6 : stepX;

      const bubbles: OmrBubble[] = qLetters.map((letter, idx) => ({
        value: letter,
        label: letter,
        cx: bubbleAreaLeft + idx * rowStep + rowStep / 2,
        cy,
        r: qNum >= 33 ? 10 : 10.8,
      }));

      questions.push({
        itemIndex: qNum - 1,
        displayNum: String(qNum),
        kind: 'mc',
        bubbles,
      });

      rows.push({
        qNum,
        labelX: cfg.x + 28,
        cy,
        bubbles,
      });
    }

    mcColumnBoxes.push({
      x: cfg.x,
      y: colBoxY,
      w: cfg.w,
      h: colBoxH,
      headerY,
      headers: isLastCol
        ? MILLIY_6_LETTERS.map((l, idx) => ({
            label: l,
            cx: bubbleAreaLeft + idx * (bubbleAreaW / 6) + bubbleAreaW / 12,
          }))
        : headers,
      rows,
    });
  });

  const openBoxes: OmrOpenBoxRow[] = [];
  const openSectionRects: OmrSheetTemplate['openSectionRects'] = [];
  const openTopY = 684;
  const openHeaderH = 34;
  const openRowH = 108;
  const openTotalH = openHeaderH + 5 * openRowH;

  const openCols = [
    { start: 36, end: 40, x: 34, w: 454 },
    { start: 41, end: 45, x: 512, w: 454 },
  ];

  openCols.forEach((col) => {
    openSectionRects.push({
      x: col.x,
      y: openTopY,
      w: col.w,
      h: openTotalH,
      headerY: openTopY + 22,
    });

    for (let i = 0; i < 5; i++) {
      const qNum = col.start + i;
      const rowY = openTopY + openHeaderH + i * openRowH;
      const qOffset = qNum - 36;
      const itemIndexA = 35 + qOffset * 2;
      const itemIndexB = itemIndexA + 1;

      const boxX = col.x + 68;
      const boxW = 224;
      const cyA = rowY + 30;
      const cyB = rowY + 78;

      const checkX = col.x + 362;
      const crossX = col.x + 416;
      const paperRefX = col.x + 332;
      const bubbleR = 12.5;

      const bubblesA: OmrBubble[] = [
        { value: '1', label: '✓', cx: checkX, cy: cyA, r: bubbleR },
        { value: '0', label: '✗', cx: crossX, cy: cyA, r: bubbleR },
      ];
      const bubblesB: OmrBubble[] = [
        { value: '1', label: '✓', cx: checkX, cy: cyB, r: bubbleR },
        { value: '0', label: '✗', cx: crossX, cy: cyB, r: bubbleR },
      ];

      questions.push({
        itemIndex: itemIndexA,
        displayNum: `${qNum}a`,
        kind: 'open_ab',
        bubbles: bubblesA,
        paperRef: { cx: paperRefX, cy: rowY + 54 },
      });
      questions.push({
        itemIndex: itemIndexB,
        displayNum: `${qNum}b`,
        kind: 'open_ab',
        bubbles: bubblesB,
        paperRef: { cx: paperRefX, cy: rowY + 54 },
      });

      openBoxes.push({
        qNum,
        x: col.x,
        y: rowY,
        w: col.w,
        h: openRowH,
        boxA: { x: boxX, y: rowY + 10, w: boxW, h: 40 },
        boxB: { x: boxX, y: rowY + 58, w: boxW, h: 40 },
        itemIndexA,
        itemIndexB,
      });
    }
  });

  questions.sort((a, b) => a.itemIndex - b.itemIndex);

  return {
    questionCount: 45,
    width,
    height,
    aspectRatio: width / height,
    codeBits: SHEET_CODE_MAP[45],
    markers: {
      size: markerSize,
      tl: { cx: margin, cy: margin },
      tr: { cx: width - margin, cy: margin },
      bl: { cx: margin, cy: height - margin },
      br: { cx: width - margin, cy: height - margin },
      midLeft: { cx: 48, cy: 656 },
      midRight: { cx: 952, cy: 656 },
    },
    nameCropRect,
    idBoxRect,
    idColumns,
    mcColumnBoxes,
    openBoxes,
    openSectionRects,
    questions,
  };
}

function buildStandardTemplate(questionCount: number): OmrSheetTemplate {
  const safeCount = Math.max(1, Math.min(150, Math.round(questionCount)));
  // Always Portrait (A4 / Knijniy) 1000 x 1360 for consistent printing & camera scanning
  const width = 1000;
  const height = 1360;
  const markerSize = 42;
  const margin = 44;

  const columnCount =
    safeCount <= 12
      ? 1
      : safeCount <= 60
      ? 2
      : safeCount <= 90
      ? 3
      : safeCount <= 120
      ? 4
      : 5;

  const rowsPerColumn = Math.ceil(safeCount / columnCount);

  const headerTop = 204;
  const bodyH = 1054; // 204..1258 (leaves crisp margin before bottom markers & footer)
  const colHeaderH = 44;
  const availRowsH = bodyH - colHeaderH - 20;

  const maxPitchForCols =
    columnCount === 1
      ? 72
      : columnCount === 2
      ? 56
      : columnCount === 3
      ? 34
      : columnCount === 4
      ? 33.5
      : 33;

  const rowPitch = Math.max(
    31.5,
    Math.min(maxPitchForCols, Math.floor((availRowsH / Math.max(1, rowsPerColumn)) * 10) / 10)
  );

  const bubbleR =
    columnCount === 1
      ? 14.5
      : columnCount === 2
      ? rowsPerColumn <= 18
        ? 14
        : 12.2
      : columnCount === 3
      ? 11
      : columnCount === 4
      ? 9.8
      : 8.8;

  const nameCropRect: OmrRect = { x: 34, y: 92, w: 600, h: 94 };
  const idBoxRect: OmrRect = { x: 34, y: headerTop, w: 202, h: 422 };
  const idColumns = buildIdColumns(idBoxRect.x, idBoxRect.y, idBoxRect.w, idBoxRect.h, 5, false);

  const areaLeft = 252;
  const areaRight = columnCount === 1 ? 660 : 966;
  const colGap = columnCount >= 5 ? 10 : columnCount === 4 ? 12 : columnCount === 3 ? 15 : 18;
  const colW = (areaRight - areaLeft - colGap * (columnCount - 1)) / columnCount;

  const questions: OmrQuestionSpec[] = [];
  const mcColumnBoxes: OmrSheetTemplate['mcColumnBoxes'] = [];

  for (let c = 0; c < columnCount; c++) {
    const startQ = c * rowsPerColumn + 1;
    const endQ = Math.min(safeCount, (c + 1) * rowsPerColumn);
    if (startQ > safeCount) break;
    const colX = areaLeft + c * (colW + colGap);
    const labelW = columnCount >= 5 ? 30 : columnCount === 4 ? 32 : 38;
    const bLeft = colX + labelW + 6;
    const bW = colW - labelW - 16;
    const stepX = bW / ANSWER_LETTERS.length;

    const headers = ANSWER_LETTERS.map((l, idx) => ({
      label: l,
      cx: bLeft + idx * stepX + stepX / 2,
    }));

    const rows: OmrSheetTemplate['mcColumnBoxes'][number]['rows'] = [];
    for (let qNum = startQ; qNum <= endQ; qNum++) {
      const rIdx = qNum - startQ;
      const cy = headerTop + colHeaderH + rIdx * rowPitch + rowPitch / 2;
      const bubbles: OmrBubble[] = ANSWER_LETTERS.map((letter, idx) => ({
        value: letter,
        label: letter,
        cx: bLeft + idx * stepX + stepX / 2,
        cy,
        r: bubbleR,
      }));

      questions.push({
        itemIndex: qNum - 1,
        displayNum: String(qNum),
        kind: 'mc',
        bubbles,
      });

      rows.push({
        qNum,
        labelX: colX + labelW - 4,
        cy,
        bubbles,
      });
    }

    mcColumnBoxes.push({
      x: colX,
      y: headerTop,
      w: colW,
      h: bodyH,
      headerY: headerTop + 26,
      headers,
      rows,
    });
  }

  return {
    questionCount: safeCount,
    width,
    height,
    aspectRatio: width / height,
    codeBits: encodeSheetBits(safeCount, false),
    markers: {
      size: markerSize,
      tl: { cx: margin, cy: margin },
      tr: { cx: width - margin, cy: margin },
      bl: { cx: margin, cy: height - margin },
      br: { cx: width - margin, cy: height - margin },
    },
    nameCropRect,
    idBoxRect,
    idColumns,
    mcColumnBoxes,
    openBoxes: [],
    openSectionRects: [],
    questions,
  };
}

const TEMPLATE_CACHE = new Map<string, OmrSheetTemplate>();

export function getOmrTemplate(
  questionCount: QuestionCount,
  isMilliy45 = questionCount === 45
): OmrSheetTemplate {
  const safeCount = Math.max(1, Math.min(150, Math.round(questionCount)));
  const useMilliy = safeCount === 45 && isMilliy45;
  const cacheKey = `${safeCount}:${useMilliy ? 'm45' : 'std'}`;
  const cached = TEMPLATE_CACHE.get(cacheKey);
  if (cached) return cached;
  const tpl = useMilliy ? buildMilliy45Template() : buildStandardTemplate(safeCount);
  TEMPLATE_CACHE.set(cacheKey, tpl);
  return tpl;
}
