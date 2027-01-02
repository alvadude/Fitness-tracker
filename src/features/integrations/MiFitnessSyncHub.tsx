import {
  FileSpreadsheet,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
} from 'react';
import {
  combineHealthSyncBundles,
  parseMiFitnessExportText,
} from '../../domain/miFitnessSync';
import type {
  BodyCompositionMetrics,
  HealthSyncBundle,
  HealthSyncMergeSummary,
} from '../../domain/types';
import {
  analyzeHealthScreenshot,
  extractedScreenshotToBundle,
  type ExtractedHealthScreenshot,
} from '../../services/ai/healthScreenshotExtractor';
import { resizeImageForAi } from '../../services/ai/imageResize';
import {
  getNativeHealthConnectStatus,
  isNativeHealthConnectSupported,
  openNativeHealthConnectSettings,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnectData,
  type NativeHealthConnectStatus,
} from '../../services/native/healthConnectBridge';
import { useFitness } from '../../state/FitnessContext';

export type MiFitnessHubTab = 'report' | 'health_connect';
export type MiFitnessHubMode = 'both' | 'report_only' | 'watch_only';

export interface MiFitnessSyncHubProps {
  initialTab?: MiFitnessHubTab;
  mode?: MiFitnessHubMode;
  onSyncApplied?: (summary: HealthSyncMergeSummary) => void;
}

function formatSummaryMessage(summary: HealthSyncMergeSummary): string {
  const parts: string[] = [];
  if (summary.updatedStepDays > 0) {
    parts.push(
      `${summary.updatedStepDays} step day${summary.updatedStepDays === 1 ? '' : 's'}`,
    );
  }
  if ((summary.updatedActiveCalorieDays ?? 0) > 0) {
    const count = summary.updatedActiveCalorieDays ?? 0;
    parts.push(
      `${count} active calorie day${count === 1 ? '' : 's'}`,
    );
  }
  if (summary.updatedSleepDays > 0) {
    parts.push(
      `${summary.updatedSleepDays} sleep log${summary.updatedSleepDays === 1 ? '' : 's'}`,
    );
  }
  if (summary.addedWorkouts > 0) {
    parts.push(
      `${summary.addedWorkouts} workout${summary.addedWorkouts === 1 ? '' : 's'}`,
    );
  }
  if (summary.upsertedWeighIns > 0) {
    parts.push(
      `${summary.upsertedWeighIns} scale report${summary.upsertedWeighIns === 1 ? '' : 's'}`,
    );
  }
  if (parts.length === 0) {
    return summary.skippedDuplicateWorkouts > 0
      ? `Already up to date (skipped ${summary.skippedDuplicateWorkouts} duplicate workout${summary.skippedDuplicateWorkouts === 1 ? '' : 's'}).`
      : 'No new data needed updating.';
  }
  const skipped =
    summary.skippedDuplicateWorkouts > 0
      ? ` (${summary.skippedDuplicateWorkouts} duplicate workout${summary.skippedDuplicateWorkouts === 1 ? '' : 's'} skipped)`
      : '';
  return `Synced ${parts.join(', ')}${skipped}.`;
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () =>
      reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsText(file);
  });
}

function BodyCompPreviewGrid({ comp }: { comp: BodyCompositionMetrics }) {
  const tiles: Array<{ label: string; value: string; sub?: string; accent?: string }> = [];

  if (comp.bodyScore !== undefined) {
    tiles.push({ label: 'Body Score', value: `${comp.bodyScore}/100`, accent: 'text-emerald-300' });
  }
  if (comp.bodyType) {
    tiles.push({ label: 'Body Type', value: comp.bodyType, accent: 'text-amber-200' });
  }
  if (comp.bmi !== undefined) {
    tiles.push({ label: 'BMI', value: comp.bmi.toFixed(1) });
  }
  if (comp.bodyFatPct !== undefined) {
    tiles.push({
      label: 'Body Fat',
      value: `${comp.bodyFatPct.toFixed(1)}%`,
      sub: comp.fatMassKg !== undefined ? `${comp.fatMassKg.toFixed(1)} kg` : undefined,
      accent: 'text-amber-300',
    });
  } else if (comp.fatMassKg !== undefined) {
    tiles.push({ label: 'Fat Mass', value: `${comp.fatMassKg.toFixed(1)} kg`, accent: 'text-amber-300' });
  }
  if (comp.muscleMassKg !== undefined) {
    tiles.push({
      label: 'Muscle Mass',
      value: `${comp.muscleMassKg.toFixed(1)} kg`,
      sub: comp.musclePct !== undefined ? `${comp.musclePct.toFixed(1).replace(/\.0$/, '')}%` : undefined,
      accent: 'text-emerald-300',
    });
  }
  if (comp.skeletalMuscleMassKg !== undefined) {
    tiles.push({
      label: 'Skeletal Muscle',
      value: `${comp.skeletalMuscleMassKg.toFixed(1)} kg`,
      accent: 'text-emerald-200',
    });
  }
  if (comp.waterPct !== undefined) {
    tiles.push({
      label: 'Body Water',
      value: `${comp.waterPct.toFixed(1)}%`,
      sub: comp.waterMassKg !== undefined ? `${comp.waterMassKg.toFixed(1)} kg` : undefined,
      accent: 'text-cyan-300',
    });
  } else if (comp.waterMassKg !== undefined) {
    tiles.push({ label: 'Water Mass', value: `${comp.waterMassKg.toFixed(1)} kg`, accent: 'text-cyan-300' });
  }
  if (comp.proteinPct !== undefined) {
    tiles.push({
      label: 'Protein',
      value: `${comp.proteinPct.toFixed(1)}%`,
      sub: comp.proteinMassKg !== undefined ? `${comp.proteinMassKg.toFixed(1)} kg` : undefined,
    });
  } else if (comp.proteinMassKg !== undefined) {
    tiles.push({ label: 'Protein Mass', value: `${comp.proteinMassKg.toFixed(1)} kg` });
  }
  if (comp.boneMassKg !== undefined) {
    tiles.push({
      label: 'Bone Mineral',
      value: `${comp.boneMassKg.toFixed(1)} kg`,
      sub: comp.bonePct !== undefined ? `${comp.bonePct.toFixed(1).replace(/\.0$/, '')}%` : undefined,
    });
  }
  if (comp.leanBodyMassKg !== undefined) {
    tiles.push({ label: 'Fat-Free Wt', value: `${comp.leanBodyMassKg.toFixed(1)} kg` });
  }
  if (comp.visceralFat !== undefined) {
    tiles.push({
      label: 'Visceral Fat',
      value: String(comp.visceralFat),
      accent: comp.visceralFat >= 10 ? 'text-amber-300' : undefined,
    });
  }
  if (comp.bmrKcal !== undefined) {
    tiles.push({ label: 'BMR', value: `${comp.bmrKcal} kcal` });
  }
  if (comp.waistHipRatio !== undefined) {
    tiles.push({ label: 'Waist-to-Hip', value: comp.waistHipRatio.toFixed(2) });
  }
  if (comp.metabolicAge !== undefined) {
    tiles.push({ label: 'Body Age', value: `${comp.metabolicAge}y` });
  }

  const hasSuggestions =
    comp.standardWeightKg !== undefined ||
    comp.weightControlKg !== undefined ||
    comp.fatControlKg !== undefined ||
    comp.muscleControl !== undefined;

  if (tiles.length === 0 && !hasSuggestions) return null;

  return (
    <div className="space-y-2">
      {tiles.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5">
          {tiles.map((t) => (
            <div
              key={t.label}
              className="rounded-lg border border-slate-800 bg-slate-900/80 px-2 py-1.5 text-center"
            >
              <div className="text-[10px] text-slate-400">{t.label}</div>
              <div className={`text-xs font-semibold tabular-nums ${t.accent ?? 'text-slate-100'}`}>
                {t.value}
              </div>
              {t.sub && (
                <div className="text-[10px] tabular-nums text-slate-400">{t.sub}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {hasSuggestions && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px]">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Weight Suggestions
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {comp.standardWeightKg !== undefined && (
              <div className="flex justify-between gap-1 text-slate-300">
                <span className="text-slate-400">Standard:</span>
                <span className="font-semibold tabular-nums">{comp.standardWeightKg.toFixed(1)} kg</span>
              </div>
            )}
            {comp.weightControlKg !== undefined && (
              <div className="flex justify-between gap-1 text-cyan-300">
                <span className="text-slate-400">Weight ctrl:</span>
                <span className="font-semibold tabular-nums">
                  {comp.weightControlKg > 0 ? '+' : ''}
                  {comp.weightControlKg.toFixed(1)} kg
                </span>
              </div>
            )}
            {comp.fatControlKg !== undefined && (
              <div className="flex justify-between gap-1 text-amber-300">
                <span className="text-slate-400">Fat ctrl:</span>
                <span className="font-semibold tabular-nums">
                  {comp.fatControlKg > 0 ? '+' : ''}
                  {comp.fatControlKg.toFixed(1)} kg
                </span>
              </div>
            )}
            {comp.muscleControl && (
              <div className="flex justify-between gap-1 text-emerald-300">
                <span className="text-slate-400">Muscle ctrl:</span>
                <span className="font-semibold">{comp.muscleControl}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function MiFitnessSyncHub({
  initialTab = 'report',
  mode = 'both',
  onSyncApplied,
}: MiFitnessSyncHubProps) {
  const {
    state,
    selectedDate,
    geminiApiKey,
    applyHealthSyncBundle,
  } = useFitness();

  const resolvedInitialTab: MiFitnessHubTab =
    mode === 'report_only'
      ? 'report'
      : mode === 'watch_only'
        ? 'health_connect'
        : initialTab;

  const [activeTab, setActiveTab] = useState<MiFitnessHubTab>(resolvedInitialTab);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // --- Scale Report Upload state ---
  const [reportContext, setReportContext] = useState<string>('');
  const [reportPreviewUrl, setReportPreviewUrl] = useState<string | null>(null);
  const [isScanningReport, setIsScanningReport] = useState<boolean>(false);
  const [extractedReport, setExtractedReport] = useState<ExtractedHealthScreenshot | null>(null);
  const [isApplyingReport, setIsApplyingReport] = useState<boolean>(false);

  // --- Native Android Health Connect state ---
  const nativeHcSupported = useMemo(() => isNativeHealthConnectSupported(), []);
  const [hcStatus, setHcStatus] = useState<NativeHealthConnectStatus | null>(null);
  const [hcDays, setHcDays] = useState<7 | 14 | 30>(14);
  const [isBusyHc, setIsBusyHc] = useState<boolean>(false);

  // --- Optional Mi Fitness File Import state ---
  const [parsedImportBundle, setParsedImportBundle] = useState<HealthSyncBundle | null>(null);
  const [importFileNames, setImportFileNames] = useState<string[]>([]);
  const [isParsingFiles, setIsParsingFiles] = useState<boolean>(false);
  const [isApplyingImport, setIsApplyingImport] = useState<boolean>(false);

  useEffect(() => {
    setActiveTab(resolvedInitialTab);
  }, [resolvedInitialTab]);

  useEffect(() => {
    if (!nativeHcSupported || activeTab !== 'health_connect') {
      return;
    }
    let cancelled = false;
    void getNativeHealthConnectStatus()
      .then((res) => {
        if (!cancelled) setHcStatus(res);
      })
      .catch(() => {
        if (!cancelled) {
          setHcStatus({
            available: false,
            status: 'unavailable',
            grantedPermissions: [],
            allGranted: false,
            hasAnyPermission: false,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [nativeHcSupported, activeTab]);

  useEffect(() => {
    return () => {
      if (reportPreviewUrl) {
        URL.revokeObjectURL(reportPreviewUrl);
      }
    };
  }, [reportPreviewUrl]);

  const handleRequestNativeHcPermissions = async () => {
    setGlobalError(null);
    setGlobalNotice(null);
    setIsBusyHc(true);
    try {
      const res = await requestNativeHealthConnectPermissions();
      const refreshed = await getNativeHealthConnectStatus();
      setHcStatus(refreshed);
      if (res.allGranted || res.hasAnyPermission) {
        setGlobalNotice(
          `Health Connect permissions granted (${res.grantedPermissions.length} active). Tap "Sync Last ${hcDays} Days Now" to pull your Mi Fitness watch data.`,
        );
      } else {
        setGlobalError(
          'No Health Connect permissions were granted. Allow access in Health Connect settings to sync Mi Fitness data.',
        );
      }
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Could not request Health Connect permissions.',
      );
    } finally {
      setIsBusyHc(false);
    }
  };

  const handleSyncNativeHealthConnect = async () => {
    setGlobalError(null);
    setGlobalNotice(null);
    setIsBusyHc(true);
    try {
      const pulled = await syncNativeHealthConnectData({
        days: hcDays,
        fallbackDate: selectedDate,
      });
      const summary = await applyHealthSyncBundle(pulled.bundle);
      setGlobalNotice(formatSummaryMessage(summary));
      onSyncApplied?.(summary);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Failed to sync from Android Health Connect.',
      );
    } finally {
      setIsBusyHc(false);
    }
  };

  const handleOpenNativeHcSettings = async () => {
    setGlobalError(null);
    try {
      await openNativeHealthConnectSettings();
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Could not open Health Connect settings.',
      );
    }
  };

  const handleReportFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setExtractedReport(null);
    setIsScanningReport(true);

    try {
      const preview = URL.createObjectURL(file);
      setReportPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return preview;
      });
      const resized = await resizeImageForAi(file, {
        preserveTallReport: true,
        quality: 0.88,
      });
      const result = await analyzeHealthScreenshot({
        imageBase64: resized.base64,
        mimeType: resized.mimeType,
        fallbackDate: selectedDate,
        contextText: reportContext.trim() || undefined,
        apiKey: geminiApiKey,
        endpointMode: state.settings.geminiApiEndpointMode,
        modelPreference: state.settings.geminiModelPreference,
      });
      setExtractedReport(result);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Could not read the scale report image.',
      );
    } finally {
      event.target.value = '';
      setIsScanningReport(false);
    }
  };

  const handleApplyReport = async () => {
    if (!extractedReport) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setIsApplyingReport(true);
    try {
      const bundle = extractedScreenshotToBundle(extractedReport);
      const summary = await applyHealthSyncBundle(bundle);
      setGlobalNotice(formatSummaryMessage(summary));
      setExtractedReport(null);
      onSyncApplied?.(summary);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to import scale report.',
      );
    } finally {
      setIsApplyingReport(false);
    }
  };

  const handleExportFilesSelected = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setParsedImportBundle(null);
    setIsParsingFiles(true);

    try {
      const bundles: HealthSyncBundle[] = [];
      for (const file of files) {
        const text = await readFileAsText(file);
        const parsed = parseMiFitnessExportText(text, selectedDate, file.name);
        bundles.push(parsed);
      }
      const combined = combineHealthSyncBundles(bundles, 'mi_fitness_import');
      const totalItems =
        combined.dailySteps.length +
        (combined.dailyActiveCalories?.length ?? 0) +
        combined.sleep.length +
        combined.cardio.length +
        combined.weighIns.length;
      if (totalItems === 0) {
        throw new Error(
          'No Mi Fitness steps, calories, sleep, workouts, or weight records were found in the selected file(s).',
        );
      }
      setImportFileNames(files.map((f) => f.name));
      setParsedImportBundle(combined);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to parse Mi Fitness files.',
      );
    } finally {
      event.target.value = '';
      setIsParsingFiles(false);
    }
  };

  const handleApplyFileImport = async () => {
    if (!parsedImportBundle) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setIsApplyingImport(true);
    try {
      const summary = await applyHealthSyncBundle(parsedImportBundle);
      setGlobalNotice(formatSummaryMessage(summary));
      setParsedImportBundle(null);
      setImportFileNames([]);
      onSyncApplied?.(summary);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to import Mi Fitness data.',
      );
    } finally {
      setIsApplyingImport(false);
    }
  };

  const tabs: Array<{ id: MiFitnessHubTab; label: string; icon: typeof Upload }> = [
    { id: 'report', label: 'Scale Report', icon: Upload },
    { id: 'health_connect', label: 'Mi Fitness Watch', icon: Smartphone },
  ];

  return (
    <div className="space-y-3">
      {mode === 'both' && (
        <div
          role="tablist"
          aria-label="Scale report and Mi Fitness watch sync"
          className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  setGlobalError(null);
                }}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800/80'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {globalError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
        >
          {globalError}
        </div>
      )}

      {globalNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200"
        >
          {globalNotice}
        </div>
      )}

      {/* TAB 1: UPLOAD SCALE BODY COMPOSITION REPORT */}
      {activeTab === 'report' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Upload className="h-4 w-4 text-emerald-400" />
              <span>Upload Scale Body Composition Report</span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">
              Upload the full report image exported from your scale app (Xiaomi Home
              / S400). FitTrack reads weight, body score, body fat, muscle &amp;
              skeletal muscle mass, body water, protein, bone mineral, visceral fat,
              BMR, waist-to-hip ratio, body age, body type, and weight suggestions.
            </p>
          </div>

          <input
            type="text"
            value={reportContext}
            onChange={(e) => setReportContext(e.target.value)}
            placeholder="Optional note (e.g. 'Morning fasted weigh-in')"
            className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400">
            <Upload className="h-4 w-4" />
            <span>
              {isScanningReport
                ? 'Reading scale report...'
                : 'Upload Scale Report Image'}
            </span>
            <input
              type="file"
              accept="image/*"
              aria-label="Upload Scale Report Image"
              disabled={isScanningReport}
              onChange={(e) => void handleReportFileChange(e)}
              className="sr-only"
            />
          </label>

          {reportPreviewUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <img
                src={reportPreviewUrl}
                alt="Uploaded scale report preview"
                className="max-h-56 w-full object-contain"
              />
            </div>
          )}

          {extractedReport && (
            <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">
                  Report Extracted — Review &amp; Save
                </span>
                <input
                  type="date"
                  aria-label="Extracted report date"
                  value={extractedReport.date}
                  onChange={(e) =>
                    setExtractedReport((prev) =>
                      prev ? { ...prev, date: e.target.value } : prev,
                    )
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs tabular-nums text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    aria-label="Extracted weight kg"
                    value={extractedReport.weightKg ?? ''}
                    onChange={(e) =>
                      setExtractedReport((prev) =>
                        prev
                          ? {
                              ...prev,
                              weightKg: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            }
                          : prev,
                      )
                    }
                    placeholder="—"
                    className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs font-semibold tabular-nums text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">
                    Body Fat (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    aria-label="Extracted body fat percent"
                    value={extractedReport.bodyComp?.bodyFatPct ?? ''}
                    onChange={(e) =>
                      setExtractedReport((prev) =>
                        prev
                          ? {
                              ...prev,
                              bodyComp: {
                                ...(prev.bodyComp ?? {}),
                                bodyFatPct: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            }
                          : prev,
                      )
                    }
                    placeholder="—"
                    className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs font-semibold tabular-nums text-slate-100"
                  />
                </div>
              </div>

              {extractedReport.bodyComp && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-300">
                    Extracted Body Composition Details
                  </div>
                  <BodyCompPreviewGrid comp={extractedReport.bodyComp} />
                </div>
              )}

              {(extractedReport.steps !== undefined ||
                extractedReport.sleepHours !== undefined ||
                extractedReport.workouts.length > 0) && (
                <div className="flex flex-wrap gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-[11px] text-slate-300">
                  {extractedReport.steps !== undefined && (
                    <span>Steps: {extractedReport.steps.toLocaleString()}</span>
                  )}
                  {extractedReport.sleepHours !== undefined && (
                    <span>Sleep: {extractedReport.sleepHours}h</span>
                  )}
                  {extractedReport.workouts.length > 0 && (
                    <span>Workouts: {extractedReport.workouts.length}</span>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={isApplyingReport}
                onClick={() => void handleApplyReport()}
                className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
              >
                {isApplyingReport ? 'Saving...' : 'Save Scale Report to FitTrack'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MI FITNESS WATCH (DIRECT ANDROID HEALTH CONNECT) */}
      {activeTab === 'health_connect' && (
        <div className="space-y-3">
          {nativeHcSupported ? (
            <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-100">
                  <Smartphone className="h-4 w-4 text-emerald-400" />
                  <span>Direct Android Health Connect</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    hcStatus?.allGranted || hcStatus?.hasAnyPermission
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : hcStatus?.available
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {hcStatus === null
                    ? 'Checking...'
                    : hcStatus.allGranted
                      ? 'All Permissions Granted'
                      : hcStatus.hasAnyPermission
                        ? `${hcStatus.grantedPermissions.length} Permissions Active`
                        : hcStatus.available
                          ? 'Permissions Needed'
                          : hcStatus.status === 'provider_update_required'
                            ? 'Install/Update Health Connect'
                            : 'Unavailable'}
                </span>
              </div>

              <p className="leading-relaxed text-slate-300">
                Reads steps, smartwatch active &amp; total calories burned, sleep,
                and workouts directly from Mi Fitness via Android Health Connect.
                Synced watch calories and steps automatically apply to Today&apos;s
                calorie budget.
              </p>

              {hcStatus?.available &&
                hcStatus.hasAnyPermission &&
                !hcStatus.allGranted && (
                  <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-2 text-[11px] text-cyan-200">
                    Additional Health Connect permissions are available (such as
                    daily watch calories burned). Tap{' '}
                    <strong>Grant Health Connect Permissions</strong> once, then
                    sync again.
                  </div>
                )}

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400">Sync range:</span>
                {([7, 14, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setHcDays(d)}
                    className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                      hcDays === d
                        ? 'bg-emerald-500 text-slate-950'
                        : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    Last {d}d
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {(!hcStatus?.allGranted || !hcStatus?.available) && (
                  <button
                    type="button"
                    disabled={isBusyHc}
                    onClick={() =>
                      void (hcStatus?.available === false
                        ? handleOpenNativeHcSettings()
                        : handleRequestNativeHcPermissions())
                    }
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-60"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    {hcStatus?.available === false
                      ? 'Install / Open Health Connect'
                      : 'Grant Health Connect Permissions'}
                  </button>
                )}

                {hcStatus?.available &&
                  (hcStatus.allGranted || hcStatus.hasAnyPermission) && (
                    <button
                      type="button"
                      disabled={isBusyHc}
                      onClick={() => void handleSyncNativeHealthConnect()}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isBusyHc ? 'animate-spin' : ''}`}
                      />
                      {isBusyHc
                        ? 'Syncing Health Connect...'
                        : `Sync Last ${hcDays} Days Now`}
                    </button>
                  )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/20 pt-2 text-[11px] text-slate-400">
                <span>
                  Make sure Mi Fitness is linked to Google Health Connect.
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenNativeHcSettings()}
                  className="font-semibold text-cyan-300 underline hover:text-cyan-200"
                >
                  Open Health Connect
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <Smartphone className="h-4 w-4 text-cyan-400" />
                <span>Mi Fitness Health Connect (Android APK)</span>
              </div>
              <p className="mt-1 leading-relaxed text-slate-400">
                Open the installed <strong className="text-slate-200">FitTrack Android App</strong>{' '}
                to sync steps, watch active calories, sleep, and workouts straight
                from Mi Fitness via Health Connect. For your Xiaomi scale, use the{' '}
                <strong className="text-emerald-300">Scale Report</strong> upload tab.
              </p>
            </div>
          )}

          {/* Optional Mi Fitness CSV / JSON Export Import */}
          <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <summary className="flex cursor-pointer items-center gap-2 font-semibold text-slate-300">
              <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400" />
              <span>Import Mi Fitness CSV / JSON Export (Optional)</span>
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-[11px] leading-relaxed text-slate-400">
                Import exported Xiaomi Mi Fitness CSV/JSON history files directly
                from your device.
              </p>
              <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25">
                <Upload className="h-4 w-4" />
                <span>
                  {isParsingFiles
                    ? 'Reading export files...'
                    : 'Select Mi Fitness CSV / JSON Files'}
                </span>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  multiple
                  disabled={isParsingFiles}
                  onChange={(e) => void handleExportFilesSelected(e)}
                  className="sr-only"
                />
              </label>

              {parsedImportBundle && (
                <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-emerald-300">
                      Ready to Import ({importFileNames.length} file
                      {importFileNames.length === 1 ? '' : 's'})
                    </div>
                    <div className="truncate text-[11px] text-slate-400">
                      {importFileNames.join(', ')}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <div className="text-[10px] text-slate-400">Step Days</div>
                      <div className="text-sm font-bold tabular-nums text-slate-100">
                        {parsedImportBundle.dailySteps.length}
                      </div>
                    </div>
                    {(parsedImportBundle.dailyActiveCalories?.length ?? 0) > 0 && (
                      <div className="rounded-lg bg-slate-900/80 p-2">
                        <div className="text-[10px] text-slate-400">
                          Watch Calorie Days
                        </div>
                        <div className="text-sm font-bold tabular-nums text-cyan-300">
                          {parsedImportBundle.dailyActiveCalories?.length ?? 0}
                        </div>
                      </div>
                    )}
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <div className="text-[10px] text-slate-400">Sleep Logs</div>
                      <div className="text-sm font-bold tabular-nums text-slate-100">
                        {parsedImportBundle.sleep.length}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <div className="text-[10px] text-slate-400">Workouts</div>
                      <div className="text-sm font-bold tabular-nums text-emerald-300">
                        {parsedImportBundle.cardio.length}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isApplyingImport}
                    onClick={() => void handleApplyFileImport()}
                    className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {isApplyingImport ? 'Importing...' : 'Merge into FitTrack History'}
                  </button>
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
