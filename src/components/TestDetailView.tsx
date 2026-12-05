import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Camera,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Pencil,
  X,
} from 'lucide-react';
import type { CenterBranding, StudentResult, TestDetailPayload } from '../types.ts';
import {
  computeMilliyBallMetrics,
  exportTestResultsCsv,
  exportTestResultsExcel,
  exportTestResultsImage,
  exportTestResultsPdf,
  exportTestResultsWord,
  formatUzDate,
  getGradeBadgeStyle,
  getMcKeyCount,
  getNormalizedQuestionPoints,
  getResultPointsDisplay,
  getTotalScorableItems,
  hasCustomQuestionPoints,
  isMilliy45Test,
  splitStudentName,
  type CertificateGrade,
} from '../utils.ts';
import { RaschChart } from './RaschChart.tsx';
import { authFetch } from '../authStore.ts';

interface TestDetailViewProps {
  detail: TestDetailPayload;
  branding?: CenterBranding;
  guestTrialRemaining?: number | null;
  guestRaschLocked?: boolean;
  onUnlockGuestFeature?: () => void;
  onBack: () => void;
  onStartScan: () => void;
  onDeleteResult: (resultId: string) => Promise<void>;
  onUpdateStudentInfo?: (
    resultId: string,
    payload: { student_last_name: string; student_first_name: string; student_id: string }
  ) => Promise<void>;
  onDeleteTest: () => Promise<void>;
  onOpenPrintableSheet: () => void;
  onOpenResultsReport: () => void;
  onLoadFallbackImages?: (resultId: string) => Promise<string[]>;
}

type DetailTab = 'results' | 'rasch' | 'key';

function AuthIdentityThumb({
  url,
  studentName,
  compact = false,
  onZoom,
}: {
  url?: string | null;
  studentName: string;
  compact?: boolean;
  onZoom: (resolvedSrc: string, name: string) => void;
}) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() =>
    url && url.startsWith('data:') ? url : null
  );

  useEffect(() => {
    if (!url || url.startsWith('local://')) {
      setResolvedSrc(null);
      return;
    }
    if (url.startsWith('data:')) {
      setResolvedSrc(url);
      return;
    }
    let cancelled = false;
    let objUrl: string | null = null;
    (async () => {
      try {
        const res = await authFetch(url);
        if (!res.ok) return;
        const blob = await res.blob();
        objUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setResolvedSrc(objUrl);
        } else {
          URL.revokeObjectURL(objUrl);
        }
      } catch {
        // ignore crop fetch errors
      }
    })();
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [url]);

  if (!resolvedSrc) return null;

  return (
    <button
      type="button"
      onClick={() => onZoom(resolvedSrc, studentName)}
      className={`block rounded-lg border border-slate-200 bg-white overflow-hidden hover:border-[#0F294A] transition-colors cursor-zoom-in ${
        compact ? 'w-28 h-9 mt-1' : 'w-36 h-12 mt-1.5'
      }`}
      title="O‘quvchining qo‘lda yozgan Familiya, Ism va ID skreenshotini kattalashtirish"
    >
      <img
        src={resolvedSrc}
        alt={`${studentName} — qo‘lyozma familiya, ism va ID`}
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain bg-white"
      />
    </button>
  );
}

export function TestDetailView({
  detail,
  branding,
  guestTrialRemaining = null,
  guestRaschLocked = false,
  onUnlockGuestFeature,
  onBack,
  onStartScan,
  onDeleteResult,
  onUpdateStudentInfo,
  onDeleteTest,
  onOpenPrintableSheet,
  onOpenResultsReport,
  onLoadFallbackImages,
}: TestDetailViewProps) {
  const { test, results, rasch } = detail;
  const [activeTab, setActiveTab] = useState<DetailTab>('results');
  const [confirmDeleteTest, setConfirmDeleteTest] = useState(false);
  const [deletingTest, setDeletingTest] = useState(false);
  const [confirmDeleteResultId, setConfirmDeleteResultId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    resultId: string;
    urls: string[];
  } | null>(null);
  const [resolvedPreviewUrls, setResolvedPreviewUrls] = useState<string[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [zoomIdentity, setZoomIdentity] = useState<{ src: string; name: string } | null>(null);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [raschSortBy, setRaschSortBy] = useState<'ball' | 'name'>('ball');

  const [editingResult, setEditingResult] = useState<StudentResult | null>(null);
  const [editLastName, setEditLastName] = useState('');
  const [editFirstName, setEditFirstName] = useState('');
  const [editStudentId, setEditStudentId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const startEditStudent = (r: StudentResult) => {
    const { familiya, ism } = splitStudentName(r);
    setEditingResult(r);
    setEditLastName(familiya === 'Nomsiz o‘quvchi' ? '' : familiya);
    setEditFirstName(ism);
    setEditStudentId(r.student_id || '');
  };

  const handleSaveStudentEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingResult || !onUpdateStudentInfo) return;
    setSavingEdit(true);
    try {
      await onUpdateStudentInfo(editingResult.id, {
        student_last_name: editLastName.trim(),
        student_first_name: editFirstName.trim(),
        student_id: editStudentId.trim(),
      });
      setEditingResult(null);
    } finally {
      setSavingEdit(false);
    }
  };

  useEffect(() => {
    if (!previewTarget || previewTarget.urls.length === 0) {
      setResolvedPreviewUrls([]);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    const createdUrls: string[] = [];
    setPreviewLoading(true);

    (async () => {
      const nextUrls: string[] = [];
      for (const url of previewTarget.urls) {
        if (url.startsWith('local://')) {
          continue;
        }
        try {
          const res = await authFetch(url);
          if (res.ok) {
            const blob = await res.blob();
            const objUrl = URL.createObjectURL(blob);
            createdUrls.push(objUrl);
            nextUrls.push(objUrl);
          }
        } catch {
          // skip failed remote image load
        }
      }

      if (nextUrls.length === 0 && onLoadFallbackImages) {
        try {
          const localUrls = await onLoadFallbackImages(previewTarget.resultId);
          for (const dUrl of localUrls) {
            if (dUrl) nextUrls.push(dUrl);
          }
        } catch {
          // ignore local fallback error
        }
      }

      if (!cancelled) {
        setResolvedPreviewUrls(nextUrls);
        setPreviewLoading(false);
      } else {
        for (const u of createdUrls) URL.revokeObjectURL(u);
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [previewTarget, onLoadFallbackImages]);

  const isMilliy = isMilliy45Test(
    test.number_of_questions,
    test.test_format ?? test.answer_key.length
  );
  const totalScorable = getTotalScorableItems(test.number_of_questions, isMilliy);
  const customPointsEnabled = hasCustomQuestionPoints(test.answer_key, test.question_points);
  const normalizedPoints = getNormalizedQuestionPoints(test.answer_key, test.question_points);

  const raschScale = {
    meanTheta: rasch.mean_theta,
    sdTheta: rasch.sd_theta,
  };

  const enrichedResults = results.map((r) => ({
    result: r,
    metrics: computeMilliyBallMetrics(r.theta, r.score_percent, raschScale),
    pts: getResultPointsDisplay(r, test, totalScorable),
  }));

  const ballValues = enrichedResults
    .map((e) => e.metrics.ball)
    .filter((b): b is number => b !== null);
  const avgBall =
    ballValues.length > 0
      ? Math.round((ballValues.reduce((s, b) => s + b, 0) / ballValues.length) * 100) / 100
      : null;

  const avgScore =
    results.length > 0
      ? Math.round((results.reduce((s, r) => s + r.score_percent, 0) / results.length) * 10) / 10
      : null;

  const gradeCounts: Record<CertificateGrade, number> = {
    'A+': 0,
    A: 0,
    'B+': 0,
    B: 0,
    'C+': 0,
    C: 0,
    '—': 0,
  };
  for (const e of enrichedResults) {
    gradeCounts[e.metrics.daraja]++;
  }

  const handleConfirmDeleteTest = async () => {
    setDeletingTest(true);
    try {
      await onDeleteTest();
    } finally {
      setDeletingTest(false);
    }
  };

  const handleRunExport = async (fmt: string, fn: () => void | Promise<void>) => {
    setExportingFmt(fmt);
    try {
      await fn();
    } finally {
      setExportingFmt(null);
    }
  };

  return (
    <div className="space-y-5 pb-24 sm:pb-8">
      {/* Top Navigation Row */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 -ml-3 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Barcha testlar</span>
        </button>

        {!confirmDeleteTest ? (
          <button
            type="button"
            onClick={() => setConfirmDeleteTest(true)}
            className="min-h-[44px] px-3 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            <span>Testni o‘chirish</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-rose-700 font-medium">O‘chirilsinmi?</span>
            <button
              type="button"
              disabled={deletingTest}
              onClick={handleConfirmDeleteTest}
              className="min-h-[36px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
            >
              {deletingTest ? '...' : 'Ha'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteTest(false)}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              Yo‘q
            </button>
          </div>
        )}
      </div>

      {/* Test Header & Primary Scan Action */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display text-balance">
              {test.title}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-600">
              {test.class_name && (
                <>
                  <span className="font-semibold text-slate-900">{test.class_name}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {results.length} ta o‘quvchi
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {isMilliy
                  ? '45 ta savol (55 qism)'
                  : `${test.number_of_questions} ta savol`}
              </span>
              {customPointsEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#0F294A] font-semibold">
                    Max {normalizedPoints.reduce((s, p) => s + p, 0)} ball
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatUzDate(test.created_date)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onStartScan}
              className="hidden sm:inline-flex min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0F294A] text-white text-sm font-semibold hover:bg-[#173B6B] active:scale-[0.98] items-center gap-2 transition-all shadow-xs whitespace-nowrap shrink-0"
            >
              <Camera className="w-5 h-5" />
              <span>
                {guestTrialRemaining === null
                  ? 'Varaqni skanerlash'
                  : guestTrialRemaining > 0
                  ? `Skanerlash (${guestTrialRemaining} sinov)`
                  : 'Skanerlashni faollashtirish'}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenPrintableSheet}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Bo‘sh varaq</span>
            </button>
            <button
              type="button"
              onClick={onOpenResultsReport}
              disabled={results.length === 0}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Hisobot</span>
            </button>
          </div>
        </div>

        {/* 5-Format Download Bar: PDF, Excel, Word, PNG, JPG (+ CSV) */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500">Natijalarni yuklab olish:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={results.length === 0 || exportingFmt !== null}
              onClick={() =>
                handleRunExport('pdf', () =>
                  exportTestResultsPdf(test, results, branding, raschScale)
                )
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              disabled={results.length === 0 || exportingFmt !== null}
              onClick={() =>
                handleRunExport('xlsx', () => exportTestResultsExcel(test, results, rasch))
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={results.length === 0 || exportingFmt !== null}
              onClick={() =>
                handleRunExport('docx', () =>
                  exportTestResultsWord(test, results, branding, raschScale)
                )
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-900 text-xs font-semibold hover:bg-blue-100 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{exportingFmt === 'docx' ? '...' : 'Word (.docx)'}</span>
            </button>
            <button
              type="button"
              disabled={results.length === 0 || exportingFmt !== null}
              onClick={() =>
                handleRunExport('png', () =>
                  exportTestResultsImage(test, results, 'png', branding, raschScale)
                )
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={results.length === 0 || exportingFmt !== null}
              onClick={() =>
                handleRunExport('jpg', () =>
                  exportTestResultsImage(test, results, 'jpg', branding, raschScale)
                )
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>JPG</span>
            </button>
            <button
              type="button"
              disabled={results.length === 0}
              onClick={() => exportTestResultsCsv(test, results, raschScale)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-slate-500">Skanerlangan</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {results.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">O‘rtacha T ball (0–75)</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {avgBall !== null ? avgBall.toFixed(2) : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">O‘rtacha natija (%)</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {avgScore !== null ? `${avgScore}%` : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">O‘rtacha qobiliyat (μ)</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {guestRaschLocked
                ? 'Qulfda'
                : rasch.mean_theta !== null
                ? rasch.mean_theta > 0
                  ? `+${rasch.mean_theta.toFixed(2)}`
                  : rasch.mean_theta.toFixed(2)
                : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Section Segmented Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-fit overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('results')}
          className={`flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'results'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Natijalar ({results.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rasch')}
          className={`flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'rasch'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Rasch tahlili
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('key')}
          className={`flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'key'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Javoblar kaliti
        </button>
      </div>

      {/* TAB 1: STUDENT RESULTS TABLE */}
      {activeTab === 'results' && (
        <div className="space-y-4">
          {results.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-base font-semibold text-slate-900">
                Hali birorta varaq skanerlanmagan
              </p>
              <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                O‘quvchilarning to‘ldirilgan javob varaqlarini telefon kamerasi orqali yoki rasm yuklab ketma-ket tekshiring.
              </p>
              <button
                type="button"
                onClick={onStartScan}
                className="mt-5 min-h-[48px] px-6 py-3 rounded-xl bg-[#0F294A] text-white text-sm font-semibold hover:bg-[#173B6B] inline-flex items-center gap-2 transition-colors"
              >
                <Camera className="w-5 h-5" />
                <span>Skanerlashni boshlash</span>
              </button>
            </div>
          ) : (
            <>
              {/* Grade Distribution Summary */}
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700 mr-1">Sertifikat darajalari:</span>
                  {(['A+', 'A', 'B+', 'B', 'C+', 'C'] as CertificateGrade[]).map((g) => (
                    <span
                      key={g}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono tabular-nums font-semibold ${getGradeBadgeStyle(
                        g
                      )}`}
                    >
                      <span>{g}:</span>
                      <span>{gradeCounts[g]}</span>
                    </span>
                  ))}
                  {gradeCounts['—'] > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-mono tabular-nums">
                      <span>&lt;46:</span>
                      <span>{gradeCounts['—']}</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenResultsReport}
                  className="text-xs font-semibold text-[#0F294A] hover:underline whitespace-nowrap"
                >
                  To‘liq jadval va eksport →
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3.5 px-4">O‘quvchi va varaq yozuvi</th>
                        <th className="py-3.5 px-3 text-right">To‘g‘ri</th>
                        {customPointsEnabled && <th className="py-3.5 px-3 text-right">Ochko</th>}
                        <th className="py-3.5 px-3 text-right">T Ball (0–75)</th>
                        <th className="py-3.5 px-3 text-center">Daraja</th>
                        <th className="py-3.5 px-3 text-right">Foiz %</th>
                        <th className="py-3.5 px-3 text-right">1-blok (93)</th>
                        <th className="py-3.5 px-3 text-right">2-blok (63)</th>
                        <th className="py-3.5 px-3 text-center">Majburiy</th>
                        <th className="py-3.5 px-3">Holat</th>
                        <th className="py-3.5 px-4 text-right">Amallar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {enrichedResults.map(({ result: r, metrics, pts }) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{r.student_name}</p>
                            <p className="text-xs font-mono tabular-nums text-slate-500">
                              ID: {r.student_id || '—'} · θ ={' '}
                              {r.theta !== null
                                ? r.theta > 0
                                  ? `+${r.theta.toFixed(2)}`
                                  : r.theta.toFixed(2)
                                : 'Chegaraviy'}
                            </p>
                            <AuthIdentityThumb
                              url={r.identity_crop_url}
                              studentName={r.student_name}
                              onZoom={(src, name) => setZoomIdentity({ src, name })}
                            />
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.correct_count}/{totalScorable}
                          </td>
                          {customPointsEnabled && (
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-emerald-800">
                              {pts.earned}/{pts.max}
                            </td>
                          )}
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {metrics.ball !== null ? metrics.ball.toFixed(2) : '—'}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-md border text-xs font-mono font-bold ${getGradeBadgeStyle(
                                metrics.daraja
                              )}`}
                            >
                              {metrics.daraja}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                            {metrics.foizKorsatkich !== null
                              ? `${metrics.foizKorsatkich.toFixed(2)}%`
                              : `${r.score_percent}%`}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                            {metrics.blok1Ball !== null ? metrics.blok1Ball.toFixed(2) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                            {metrics.blok2Ball !== null ? metrics.blok2Ball.toFixed(2) : '—'}
                          </td>
                          <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-800">
                            {metrics.majburiyBall !== null ? metrics.majburiyBall : '—'}
                          </td>
                          <td className="py-3 px-3">
                            {r.needs_review ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                                Shubhali
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Tasdiqlangan
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {onUpdateStudentInfo && (
                                <button
                                  type="button"
                                  onClick={() => startEditStudent(r)}
                                  className="p-2 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                  title="Familiya, ism va ID ni tahrirlash"
                                  aria-label="Familiya, ism va ID ni tahrirlash"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                              )}
                              {(r.image_urls?.length || r.image_url) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const urls =
                                      r.image_urls && r.image_urls.length > 0
                                        ? r.image_urls
                                        : r.image_url
                                        ? [r.image_url]
                                        : [];
                                    if (urls.length > 0) {
                                      setPreviewTarget({ resultId: r.id, urls });
                                    }
                                  }}
                                  className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                  title="Saqlangan to‘liq rasmni ko‘rish"
                                >
                                  <ImageIcon className="w-4 h-4" />
                                </button>
                              )}
                              {confirmDeleteResultId === r.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await onDeleteResult(r.id);
                                      setConfirmDeleteResultId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-md bg-rose-600 text-white text-xs font-semibold"
                                  >
                                    O‘chirish
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteResultId(null)}
                                    className="px-2 py-1 rounded-md border border-slate-200 text-xs text-slate-600"
                                  >
                                    Bekor
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteResultId(r.id)}
                                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  aria-label="Natijani o‘chirish"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card Rows */}
                <div className="md:hidden divide-y divide-slate-100">
                  {enrichedResults.map(({ result: r, metrics, pts }) => (
                    <div key={r.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 text-sm">{r.student_name}</p>
                          <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            ID: {r.student_id || '—'} · {r.correct_count}/{totalScorable} to‘g‘ri
                            {customPointsEnabled ? ` · ${pts.earned}/${pts.max} b` : ''}
                          </p>
                          <AuthIdentityThumb
                            url={r.identity_crop_url}
                            studentName={r.student_name}
                            onZoom={(src, name) => setZoomIdentity({ src, name })}
                          />
                        </div>
                        <div className="text-right flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${getGradeBadgeStyle(
                              metrics.daraja
                            )}`}
                          >
                            {metrics.daraja}
                          </span>
                          <div>
                            <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                              {metrics.ball !== null ? metrics.ball.toFixed(2) : `${r.score_percent}%`}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              {metrics.foizKorsatkich !== null
                                ? `${metrics.foizKorsatkich.toFixed(1)}%`
                                : 'Xom ball'}
                            </p>
                          </div>
                        </div>
                      </div>

                      {metrics.ball !== null && (
                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-100 px-3 py-2 text-[11px] font-mono tabular-nums">
                          <div>
                            <span className="text-slate-500 block">1-blok</span>
                            <span className="font-semibold text-slate-900">
                              {metrics.blok1Ball?.toFixed(2)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">2-blok</span>
                            <span className="font-semibold text-slate-900">
                              {metrics.blok2Ball?.toFixed(2)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Majburiy</span>
                            <span className="font-semibold text-slate-900">
                              {metrics.majburiyBall}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="font-mono tabular-nums text-slate-700 font-medium">
                            θ ={' '}
                            {r.theta !== null
                              ? r.theta > 0
                                ? `+${r.theta.toFixed(2)}`
                                : r.theta.toFixed(2)
                              : 'Chegaraviy'}
                          </span>
                          {r.needs_review ? (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                              Shubhali
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              Tasdiqlangan
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          {onUpdateStudentInfo && (
                            <button
                              type="button"
                              onClick={() => startEditStudent(r)}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-blue-600"
                              aria-label="Familiya va ismni tahrirlash"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          {(r.image_urls?.length || r.image_url) && (
                            <button
                              type="button"
                              onClick={() => {
                                const urls =
                                  r.image_urls && r.image_urls.length > 0
                                    ? r.image_urls
                                    : r.image_url
                                    ? [r.image_url]
                                    : [];
                                if (urls.length > 0) {
                                  setPreviewTarget({ resultId: r.id, urls });
                                }
                              }}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-blue-600"
                              aria-label="Rasmni ko‘rish"
                            >
                              <ImageIcon className="w-4 h-4" />
                            </button>
                          )}
                          {confirmDeleteResultId === r.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteResult(r.id);
                                  setConfirmDeleteResultId(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                              >
                                O‘chirish
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteResultId(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                              >
                                Yo‘q
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteResultId(r.id)}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600"
                              aria-label="O‘chirish"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: RASCH ANALYSIS */}
      {activeTab === 'rasch' && guestRaschLocked && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 sm:p-8 text-center space-y-3">
          <p className="text-base font-bold text-amber-950 font-display">
            Mehmon rejimida 1 ta test uchun Rasch tahlili bepul
          </p>
          <p className="text-xs sm:text-sm text-amber-900 max-w-lg mx-auto leading-relaxed">
            Siz birinchi testingizda 20 tagacha varaqni bepul Rasch qildingiz. Barcha keyingi testlarda cheksiz Rasch tahlili va skanerlashni ochish uchun Telegram orqali login, parol va promokod oling.
          </p>
          {onUnlockGuestFeature && (
            <button
              type="button"
              onClick={onUnlockGuestFeature}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-900 text-white text-xs sm:text-sm font-semibold hover:bg-amber-800 transition-colors inline-flex items-center gap-2"
            >
              <span>Promokod bilan ochish</span>
            </button>
          )}
        </div>
      )}

      {activeTab === 'rasch' && !guestRaschLocked && (
        <div className="space-y-5">
          {rasch.low_sample_warning && (
            <div
              role="status"
              className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-900">
                <p className="font-semibold">Ogohlantirish: natijalar beqaror bo‘lishi mumkin</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  30 tadan kam o‘quvchi skanerlangan (hozir: {rasch.total_students} ta). Ishonchli Rasch (JMLE) baholash uchun kamida 30 ta o‘quvchi tavsiya etiladi.
                </p>
              </div>
            </div>
          )}

          {/* JMLE Model Summary */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-semibold text-slate-900 font-display">
                JMLE (Joint Maximum Likelihood) model holati
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                Z = (θ − μ)/σ · T = 50 + 10Z
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Baholangan o‘quvchilar</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {rasch.estimated_students} / {rasch.total_students}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Baholangan qismlar</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {rasch.estimated_items} / {totalScorable}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Guruh μ / σ</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {rasch.mean_theta !== null ? rasch.mean_theta.toFixed(2) : '—'} /{' '}
                  {rasch.sd_theta !== null ? rasch.sd_theta.toFixed(2) : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Chegaraviy</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {rasch.excluded_students} o‘q · {rasch.excluded_items} qism
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Iteratsiyalar</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {rasch.iterations > 0 ? `${rasch.iterations} qadam` : '—'}
                </p>
              </div>
            </div>
          </div>

          <RaschChart
            items={rasch.items}
            meanTheta={rasch.mean_theta}
            sdTheta={rasch.sd_theta}
            studentThetas={results.map((r) => ({
              studentName: r.student_name,
              theta: r.theta,
              scorePercent: r.score_percent,
            }))}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Item Difficulty Table */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">
                  Har bir savolning qiyinligi (b)
                </h3>
              </div>
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3.5">#</th>
                      <th className="py-2.5 px-3">Kalit</th>
                      <th className="py-2.5 px-3 text-right">To‘g‘ri %</th>
                      <th className="py-2.5 px-3 text-right">Qiyinlik (b)</th>
                      <th className="py-2.5 px-3 text-right">SE</th>
                      <th className="py-2.5 px-3.5">Holat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rasch.items.map((item) => (
                      <tr key={item.question_number} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3.5 font-mono tabular-nums font-semibold text-slate-900">
                          {item.item_label}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-700">
                          {item.correct_answer === '1' ? '✓' : item.correct_answer}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.total_students > 0 ? `${item.correct_percent}%` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {item.difficulty !== null
                            ? item.difficulty > 0
                              ? `+${item.difficulty.toFixed(2)}`
                              : item.difficulty.toFixed(2)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {item.se !== null ? item.se.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-3.5 text-xs">
                          {item.excluded_reason === 'all_correct' ? (
                            <span className="text-emerald-700">100% to‘g‘ri (chegaraviy)</span>
                          ) : item.excluded_reason === 'all_wrong' ? (
                            <span className="text-rose-700">0% to‘g‘ri (chegaraviy)</span>
                          ) : item.excluded_reason === 'insufficient_data' ? (
                            <span className="text-slate-400">Ma’lumot yetarli emas</span>
                          ) : (
                            <span className="text-slate-600">Baholandi</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Student Ability, Identity Crop & Milliy Ball Table */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  O‘quvchilar (skreenshot, θ va T Ball)
                </h3>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setRaschSortBy('ball')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      raschSortBy === 'ball'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Ball
                  </button>
                  <button
                    type="button"
                    onClick={() => setRaschSortBy('name')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      raschSortBy === 'name'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Familiya A–Z
                  </button>
                </div>
              </div>
              {results.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Hali o‘quvchilar natijasi yo‘q.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-2.5 text-center w-8">#</th>
                        <th className="py-2.5 px-3">Familiya, Ism va ID skreenshot</th>
                        <th className="py-2.5 px-2.5 text-right">θ</th>
                        <th className="py-2.5 px-2.5 text-right">Ball</th>
                        <th className="py-2.5 px-3 text-center">Daraja</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...enrichedResults]
                        .sort((a, b) => {
                          if (raschSortBy === 'name') {
                            return a.result.student_name.localeCompare(b.result.student_name, 'uz');
                          }
                          return (b.metrics.ball ?? -999) - (a.metrics.ball ?? -999);
                        })
                        .map(({ result: r, metrics }, idx) => (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-xs text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <p className="font-semibold text-slate-900 leading-snug">
                                {r.student_name}
                              </p>
                              {r.student_id && (
                                <p className="text-[11px] font-mono text-slate-500">
                                  ID: {r.student_id}
                                </p>
                              )}
                              <AuthIdentityThumb
                                url={r.identity_crop_url}
                                studentName={r.student_name}
                                compact={true}
                                onZoom={(src, name) => setZoomIdentity({ src, name })}
                              />
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                              {r.theta !== null
                                ? r.theta > 0
                                  ? `+${r.theta.toFixed(2)}`
                                  : r.theta.toFixed(2)
                                : '—'}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {metrics.ball !== null ? metrics.ball.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${getGradeBadgeStyle(
                                  metrics.daraja
                                )}`}
                              >
                                {metrics.daraja}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ANSWER KEY */}
      {activeTab === 'key' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              {isMilliy
                ? 'Tasdiqlangan javoblar kaliti (1–35 savollar)'
                : `Tasdiqlangan javoblar kaliti (${test.number_of_questions} ta savol)`}
            </h3>
            {customPointsEnabled && (
              <span className="text-xs font-mono tabular-nums font-semibold text-emerald-800">
                Jami maksimal ball: {normalizedPoints.reduce((s, p) => s + p, 0)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-10 gap-2.5">
            {test.answer_key
              .slice(0, getMcKeyCount(test.number_of_questions, isMilliy))
              .map((letter, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono tabular-nums text-sm"
                >
                  <span className="text-slate-500">{idx + 1}.</span>
                  <span className="font-bold text-slate-900">
                    {letter}
                    {customPointsEnabled && normalizedPoints[idx] !== 1 && (
                      <span className="text-[10px] font-normal text-emerald-700 ml-1">
                        ({normalizedPoints[idx]}b)
                      </span>
                    )}
                  </span>
                </div>
              ))}
          </div>
          {isMilliy && (
            <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
              36–45 savollarning (a va b qismlari) natijasi varaqdagi ustoz bo‘yagan ✓ / ✗ doirachalaridan olinadi.
            </p>
          )}
        </div>
      )}

      {/* Mobile Primary Scan Button above Bottom Nav */}
      <div className="sm:hidden fixed bottom-16 left-0 right-0 z-20 p-3 bg-gradient-to-t from-white via-white to-transparent">
        <button
          type="button"
          onClick={onStartScan}
          className="w-full min-h-[48px] rounded-xl bg-[#0F294A] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-transform"
        >
          <Camera className="w-5 h-5" />
          <span>
            {guestTrialRemaining === null
              ? 'Varaqni skanerlash'
              : guestTrialRemaining > 0
              ? `Varaqni skanerlash (${guestTrialRemaining} sinov)`
              : 'Skanerlashni faollashtirish'}
          </span>
        </button>
      </div>

      {/* Saved Image Preview Modal */}
      {previewTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewTarget(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden border border-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="text-sm font-semibold text-slate-900">
                Skanerlangan javob varag‘i
              </span>
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex flex-wrap justify-center gap-3 max-h-[75vh] overflow-auto">
              {previewLoading ? (
                <p className="text-xs text-slate-500 py-8">Rasm yuklanmoqda...</p>
              ) : resolvedPreviewUrls.length === 0 ? (
                <p className="text-xs text-slate-500 py-8">Rasmni yuklab bo‘lmadi.</p>
              ) : (
                resolvedPreviewUrls.map((url, idx) => (
                  <img
                    key={idx}
                    src={url}
                    alt={`Skanerlangan varaq ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="max-h-[65vh] w-auto rounded-lg object-contain bg-white"
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Identity Crop Zoom Lightbox Modal */}
      {zoomIdentity && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomIdentity(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden border border-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {zoomIdentity.name} — varaqdagi familiya, ism va ID yozuvi
              </span>
              <button
                type="button"
                onClick={() => setZoomIdentity(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 bg-slate-50 flex items-center justify-center">
              <img
                src={zoomIdentity.src}
                alt={`${zoomIdentity.name} qo‘lyozma familiya, ism va ID`}
                referrerPolicy="no-referrer"
                className="w-full max-h-[60vh] object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Edit Student Familiya / Ism / ID Modal */}
      {editingResult && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingResult(null)}
        >
          <form
            onSubmit={handleSaveStudentEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-semibold text-slate-900 font-display">
                O‘quvchi ma’lumotlarini tahrirlash
              </h3>
              <button
                type="button"
                onClick={() => setEditingResult(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Yopish"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              {editingResult.identity_crop_url && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                  <p className="text-[11px] font-medium text-slate-500 mb-1">
                    Varaqdagi yozuv:
                  </p>
                  <AuthIdentityThumb
                    url={editingResult.identity_crop_url}
                    studentName={editingResult.student_name}
                    onZoom={(src, name) => setZoomIdentity({ src, name })}
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Familiya</label>
                <input
                  type="text"
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  placeholder="Familiya"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ism</label>
                <input
                  type="text"
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  placeholder="Ism"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ID raqam</label>
                <input
                  type="text"
                  value={editStudentId}
                  onChange={(e) => setEditStudentId(e.target.value)}
                  placeholder="ID raqam"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                />
              </div>
            </div>
            <div className="px-5 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingResult(null)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              >
                Bekor qilish
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[42px] px-5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold hover:bg-[#173B6B] disabled:opacity-60"
              >
                {savingEdit ? 'Saqlanmoqda...' : 'Saqlash'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
