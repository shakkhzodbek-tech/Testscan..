import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import {
  MAX_QUESTION_COUNT,
  MIN_QUESTION_COUNT,
  QUESTION_COUNTS,
  type CenterBranding,
  type QuestionCount,
} from '../types.ts';
import {
  OmrPrintablePage,
  SHEETS_PER_PAGE_OPTIONS,
  downloadOmrSheetPdf,
  type SheetsPerPage,
} from './OmrSheetCanvas.tsx';

interface PrintableSheetModalProps {
  isOpen: boolean;
  defaultTitle?: string;
  defaultCount?: QuestionCount;
  defaultIsMilliy45?: boolean;
  defaultClassName?: string;
  branding?: CenterBranding;
  onClose: () => void;
}

export function PrintableSheetModal({
  isOpen,
  defaultTitle = '',
  defaultCount = 30,
  defaultIsMilliy45,
  defaultClassName = '',
  branding,
  onClose,
}: PrintableSheetModalProps) {
  const [rawCount, setRawCount] = useState<string>(String(defaultCount));
  const [isMilliy45, setIsMilliy45] = useState<boolean>(
    defaultIsMilliy45 ?? defaultCount === 45
  );
  const [sheetTitle, setSheetTitle] = useState<string>(defaultTitle);
  const [classNameLabel, setClassNameLabel] = useState<string>(defaultClassName);
  const [sheetsPerPage, setSheetsPerPage] = useState<SheetsPerPage>(1);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRawCount(String(defaultCount));
      setIsMilliy45(defaultIsMilliy45 ?? defaultCount === 45);
      setSheetTitle(defaultTitle);
      setClassNameLabel(defaultClassName);
    }
  }, [isOpen, defaultCount, defaultIsMilliy45, defaultTitle, defaultClassName]);

  if (!isOpen) return null;

  const parsedNum = Number.parseInt(rawCount, 10);
  const validCount =
    Number.isInteger(parsedNum) &&
    parsedNum >= MIN_QUESTION_COUNT &&
    parsedNum <= MAX_QUESTION_COUNT
      ? parsedNum
      : 30;

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadOmrSheetPdf(svgRef.current, sheetTitle, validCount, sheetsPerPage);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs overflow-y-auto p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="printable-sheet-title"
    >
      {/* Controls bar - hidden on print */}
      <div className="no-print max-w-4xl mx-auto mb-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="printable-sheet-title"
              className="text-base font-semibold text-slate-900 font-display"
            >
              Titul javob varag‘i (A4 Knijniy)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Savol sonini (1–150) va bitta A4 sahifada nechta titul joylashishini tanlang.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F294A] text-white text-sm font-semibold hover:bg-[#173B6B] disabled:opacity-60 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              {downloadingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>PDF yuklab olish</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Chop etish</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Yopish"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Savollar soni (1–150)
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={rawCount}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
                setRawCount(digits);
                if (digits === '45') {
                  setIsMilliy45(true);
                }
              }}
              placeholder="Masalan: 30"
              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F294A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Test nomi
            </label>
            <input
              type="text"
              value={sheetTitle}
              onChange={(e) => setSheetTitle(e.target.value)}
              placeholder="Test nomi (ixtiyoriy)"
              className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F294A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Sinf (ixtiyoriy)
            </label>
            <input
              type="text"
              value={classNameLabel}
              onChange={(e) => setClassNameLabel(e.target.value)}
              placeholder="Masalan: 10-A"
              className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F294A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUESTION_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => {
                  setRawCount(String(cnt));
                  if (cnt === 45) setIsMilliy45(true);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  validCount === cnt
                    ? 'bg-[#0F294A] border-[#0F294A] text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {cnt === 45 ? '45 (Milliy)' : `${cnt} ta`}
              </button>
            ))}
          </div>

          {validCount === 45 && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isMilliy45}
                onChange={(e) => setIsMilliy45(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#0F294A] focus:ring-[#0F294A]"
              />
              <span>Milliy sertifikat formatida (36–45 yozma)</span>
            </label>
          )}
        </div>

        {/* Multi-Per-Page Selector (Portrait Knijniy Tiling) */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">
            1 ta A4 sahifada (knijniy) nechta titul sig‘sin:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {SHEETS_PER_PAGE_OPTIONS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setSheetsPerPage(cnt)}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  sheetsPerPage === cnt
                    ? 'bg-[#0F294A] border-[#0F294A] text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {cnt} ta / sahifa
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Vector-Exact Portrait Printable OMR Sheet(s) */}
      <div className="print-only-sheet max-w-[210mm] mx-auto bg-white text-black p-3 sm:p-5 rounded-xl border border-slate-300 shadow-lg">
        <OmrPrintablePage
          sheetsPerPage={sheetsPerPage}
          primarySvgRef={svgRef}
          questionCount={validCount}
          isMilliy45={validCount === 45 && isMilliy45}
          title={sheetTitle}
          classNameLabel={classNameLabel}
          branding={branding}
        />
      </div>
    </div>
  );
}
