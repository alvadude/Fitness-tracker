import {
  Activity,
  Bluetooth,
  BluetoothConnected,
  Camera,
  Check,
  Copy,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  Smartphone,
  Upload,
  Webhook,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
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
  IsoDate,
} from '../../domain/types';
import {
  calculateXiaomiBodyComposition,
  connectXiaomiScale,
  isWebBluetoothSupported,
  type ScaleConnectionStatus,
  type XiaomiScaleReading,
  type XiaomiScaleSession,
} from '../../domain/xiaomiScale';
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
import {
  acknowledgeHealthRecords,
  getHealthWebhookUrl,
  pullPendingHealthRecords,
  sendTestHealthWebhook,
} from '../../services/sync/healthIngestService';
import { useFitness } from '../../state/FitnessContext';

export type MiFitnessHubTab = 'scale' | 'screenshot' | 'webhook' | 'import';

export interface MiFitnessSyncHubProps {
  initialTab?: MiFitnessHubTab;
  cloudSyncCode?: string;
  activeProfileId?: string;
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
      `${summary.upsertedWeighIns} weigh-in${summary.upsertedWeighIns === 1 ? '' : 's'}`,
    );
  }
  if (parts.length === 0) {
    return summary.skippedDuplicateWorkouts > 0
      ? `Already up to date (skipped ${summary.skippedDuplicateWorkouts} duplicate workout${summary.skippedDuplicateWorkouts === 1 ? '' : 's'}).`
      : 'No new Mi Fitness data needed updating.';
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
  const tiles: Array<{ label: string; value: string; accent?: string }> = [];
  if (comp.bodyFatPct !== undefined) {
    tiles.push({ label: 'Body Fat', value: `${comp.bodyFatPct.toFixed(1)}%`, accent: 'text-amber-300' });
  }
  if (comp.muscleMassKg !== undefined) {
    tiles.push({ label: 'Muscle Mass', value: `${comp.muscleMassKg.toFixed(1)} kg`, accent: 'text-emerald-300' });
  }
  if (comp.waterPct !== undefined) {
    tiles.push({ label: 'Body Water', value: `${comp.waterPct.toFixed(1)}%`, accent: 'text-cyan-300' });
  }
  if (comp.visceralFat !== undefined) {
    tiles.push({ label: 'Visceral Fat', value: String(comp.visceralFat) });
  }
  if (comp.boneMassKg !== undefined) {
    tiles.push({ label: 'Bone Mass', value: `${comp.boneMassKg.toFixed(1)} kg` });
  }
  if (comp.bmrKcal !== undefined) {
    tiles.push({ label: 'BMR', value: `${comp.bmrKcal} kcal` });
  }
  if (comp.bmi !== undefined) {
    tiles.push({ label: 'BMI', value: comp.bmi.toFixed(1) });
  }
  if (comp.proteinPct !== undefined) {
    tiles.push({ label: 'Protein', value: `${comp.proteinPct.toFixed(1)}%` });
  }
  if (comp.leanBodyMassKg !== undefined) {
    tiles.push({ label: 'Lean Mass', value: `${comp.leanBodyMassKg.toFixed(1)} kg` });
  }
  if (comp.metabolicAge !== undefined) {
    tiles.push({ label: 'Body Age', value: `${comp.metabolicAge}y` });
  }
  if (comp.heartRateBpm !== undefined) {
    tiles.push({ label: 'Heart Rate', value: `${comp.heartRateBpm} bpm` });
  }
  if (comp.impedanceOhm !== undefined) {
    tiles.push({ label: 'Impedance', value: `${comp.impedanceOhm} Ω` });
  }

  if (tiles.length === 0) return null;

  return (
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
        </div>
      ))}
    </div>
  );
}

export function MiFitnessSyncHub({
  initialTab = 'scale',
  cloudSyncCode = '',
  activeProfileId = 'default',
  onSyncApplied,
}: MiFitnessSyncHubProps) {
  const {
    state,
    selectedDate,
    geminiApiKey,
    addOrUpdateWeighIn,
    applyHealthSyncBundle,
  } = useFitness();

  const [activeTab, setActiveTab] = useState<MiFitnessHubTab>(initialTab);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // --- Scale BLE state ---
  const bleSupported = useMemo(() => isWebBluetoothSupported(), []);
  const scaleSessionRef = useRef<XiaomiScaleSession | null>(null);
  const [scaleStatus, setScaleStatus] = useState<ScaleConnectionStatus>('idle');
  const [scaleStatusMsg, setScaleStatusMsg] = useState<string>('');
  const [liveReading, setLiveReading] = useState<XiaomiScaleReading | null>(null);
  const [scaleDate, setScaleDate] = useState<IsoDate>(selectedDate);
  const [scaleIsFasted, setScaleIsFasted] = useState<boolean>(true);
  const [isSavingScale, setIsSavingScale] = useState<boolean>(false);

  // --- Screenshot AI state ---
  const [screenshotContext, setScreenshotContext] = useState<string>('');
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [isScanningScreenshot, setIsScanningScreenshot] = useState<boolean>(false);
  const [extractedShot, setExtractedShot] = useState<ExtractedHealthScreenshot | null>(null);
  const [isApplyingShot, setIsApplyingShot] = useState<boolean>(false);

  // --- Native Android Health Connect state ---
  const nativeHcSupported = useMemo(() => isNativeHealthConnectSupported(), []);
  const [hcStatus, setHcStatus] = useState<NativeHealthConnectStatus | null>(null);
  const [hcDays, setHcDays] = useState<7 | 14 | 30>(14);
  const [isBusyHc, setIsBusyHc] = useState<boolean>(false);

  // --- Webhook state ---
  const webhookUrl = useMemo(() => getHealthWebhookUrl(), []);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isPullingWebhook, setIsPullingWebhook] = useState<boolean>(false);
  const [isTestingWebhook, setIsTestingWebhook] = useState<boolean>(false);

  // --- File Import state ---
  const [parsedImportBundle, setParsedImportBundle] = useState<HealthSyncBundle | null>(null);
  const [importFileNames, setImportFileNames] = useState<string[]>([]);
  const [isParsingFiles, setIsParsingFiles] = useState<boolean>(false);
  const [isApplyingImport, setIsApplyingImport] = useState<boolean>(false);

  useEffect(() => {
    setScaleDate(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    if (!nativeHcSupported || activeTab !== 'webhook') {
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
          `Health Connect permissions granted (${res.grantedPermissions.length} active). Tap "Sync Health Connect Now" to pull your Mi Fitness & scale data!`,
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

  useEffect(() => {
    return () => {
      scaleSessionRef.current?.disconnect();
      scaleSessionRef.current = null;
    };
  }, []);

  const computedScaleBodyComp = useMemo<BodyCompositionMetrics | null>(() => {
    if (!liveReading || liveReading.weightKg < 20) {
      return null;
    }
    return calculateXiaomiBodyComposition({
      weightKg: liveReading.weightKg,
      impedanceOhm: liveReading.impedanceOhm,
      heightCm: state.profile.heightCm,
      age: state.profile.age,
      sex: state.profile.sex,
    });
  }, [liveReading, state.profile.age, state.profile.heightCm, state.profile.sex]);

  const handleConnectScale = async () => {
    setGlobalError(null);
    setGlobalNotice(null);
    scaleSessionRef.current?.disconnect();
    scaleSessionRef.current = null;
    setLiveReading(null);

    try {
      const session = await connectXiaomiScale({
        onStatus: (status, message) => {
          setScaleStatus(status);
          setScaleStatusMsg(message);
        },
        onReading: (reading) => {
          setLiveReading(reading);
        },
      });
      scaleSessionRef.current = session;
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to connect to Xiaomi scale.';
      // Ignore silent cancel when user dismisses Bluetooth picker
      if (msg.toLowerCase().includes('cancel')) {
        setScaleStatus('idle');
        setScaleStatusMsg('');
        return;
      }
      setScaleStatus('error');
      setGlobalError(msg);
    }
  };

  const handleDisconnectScale = () => {
    scaleSessionRef.current?.disconnect();
    scaleSessionRef.current = null;
    setScaleStatus('disconnected');
    setScaleStatusMsg('Scale disconnected.');
  };

  const handleSaveScaleReading = async () => {
    if (!liveReading || liveReading.weightKg < 20) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setIsSavingScale(true);
    try {
      await addOrUpdateWeighIn({
        date: scaleDate,
        weightKg: liveReading.weightKg,
        isFasted: scaleIsFasted,
        bodyComp: computedScaleBodyComp ?? undefined,
        source: 'xiaomi_ble',
        notes: liveReading.impedanceOhm
          ? `Xiaomi Scale BLE (${liveReading.impedanceOhm} Ω)`
          : 'Xiaomi Scale BLE',
      });
      setGlobalNotice(
        `Saved ${liveReading.weightKg.toFixed(2)} kg${
          computedScaleBodyComp?.bodyFatPct !== undefined
            ? ` · ${computedScaleBodyComp.bodyFatPct.toFixed(1)}% BF · ${computedScaleBodyComp.muscleMassKg?.toFixed(1) ?? '--'} kg muscle`
            : ''
        } for ${scaleDate}.`,
      );
      onSyncApplied?.({
        updatedStepDays: 0,
        updatedSleepDays: 0,
        addedWorkouts: 0,
        skippedDuplicateWorkouts: 0,
        upsertedWeighIns: 1,
      });
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to save scale reading.',
      );
    } finally {
      setIsSavingScale(false);
    }
  };

  const handleScreenshotFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setExtractedShot(null);
    setIsScanningScreenshot(true);

    try {
      const preview = URL.createObjectURL(file);
      setScreenshotPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return preview;
      });
      const resized = await resizeImageForAi(file);
      const result = await analyzeHealthScreenshot({
        imageBase64: resized.base64,
        mimeType: resized.mimeType,
        fallbackDate: selectedDate,
        contextText: screenshotContext.trim() || undefined,
        apiKey: geminiApiKey,
        endpointMode: state.settings.geminiApiEndpointMode,
        modelPreference: state.settings.geminiModelPreference,
      });
      setExtractedShot(result);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Could not scan Mi Fitness screenshot.',
      );
    } finally {
      event.target.value = '';
      setIsScanningScreenshot(false);
    }
  };

  const handleApplyScreenshot = async () => {
    if (!extractedShot) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setIsApplyingShot(true);
    try {
      const bundle = extractedScreenshotToBundle(extractedShot);
      const summary = await applyHealthSyncBundle(bundle);
      setGlobalNotice(formatSummaryMessage(summary));
      setExtractedShot(null);
      onSyncApplied?.(summary);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to import screenshot data.',
      );
    } finally {
      setIsApplyingShot(false);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setGlobalNotice(`Copy value: ${text}`);
    }
  };

  const handlePullWebhookNow = async () => {
    setGlobalError(null);
    setGlobalNotice(null);
    setIsPullingWebhook(true);
    try {
      const pulled = await pullPendingHealthRecords({
        syncCode: cloudSyncCode,
        profileId: activeProfileId,
        fallbackDate: selectedDate,
      });
      if (pulled.recordIds.length === 0) {
        setGlobalNotice(
          'No new Health Connect webhook records waiting in the queue.',
        );
        return;
      }
      const summary = await applyHealthSyncBundle(pulled.bundle);
      await acknowledgeHealthRecords({
        syncCode: cloudSyncCode,
        profileId: activeProfileId,
        recordIds: pulled.recordIds,
      });
      setGlobalNotice(
        `Pulled ${pulled.recordIds.length} webhook payload${pulled.recordIds.length === 1 ? '' : 's'}: ${formatSummaryMessage(summary)}`,
      );
      onSyncApplied?.(summary);
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to pull webhook data.',
      );
    } finally {
      setIsPullingWebhook(false);
    }
  };

  const handleTestWebhook = async () => {
    setGlobalError(null);
    setGlobalNotice(null);
    setIsTestingWebhook(true);
    try {
      await sendTestHealthWebhook({
        syncCode: cloudSyncCode,
        profileId: activeProfileId,
        date: selectedDate,
        steps: Math.max(state.dailyMetrics?.[selectedDate]?.steps ?? 0, 6500),
        sleepHours: 7.5,
      });
      const pulled = await pullPendingHealthRecords({
        syncCode: cloudSyncCode,
        profileId: activeProfileId,
        fallbackDate: selectedDate,
      });
      if (pulled.recordIds.length > 0) {
        const summary = await applyHealthSyncBundle(pulled.bundle);
        await acknowledgeHealthRecords({
          syncCode: cloudSyncCode,
          profileId: activeProfileId,
          recordIds: pulled.recordIds,
        });
        setGlobalNotice(
          `Webhook test succeeded! ${formatSummaryMessage(summary)}`,
        );
        onSyncApplied?.(summary);
      } else {
        setGlobalNotice('Webhook test sent to D1 queue.');
      }
    } catch (err: unknown) {
      setGlobalError(
        err instanceof Error ? err.message : 'Webhook test failed.',
      );
    } finally {
      setIsTestingWebhook(false);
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
        combined.sleep.length +
        combined.cardio.length +
        combined.weighIns.length;
      if (totalItems === 0) {
        throw new Error(
          'No Mi Fitness steps, sleep, workouts, or weight records were found in the selected file(s).',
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

  const hasSyncCode = cloudSyncCode.trim().length >= 6;
  const samplePayload = useMemo(
    () =>
      JSON.stringify(
        {
          source: 'mi_fitness_health_connect',
          date: selectedDate,
          steps: 8420,
          sleepHours: 7.4,
          weightKg: 76.2,
          bodyComp: {
            bodyFatPct: 20.4,
            muscleMassKg: 57.6,
            waterPct: 55.2,
            boneMassKg: 3.1,
            visceralFat: 8,
            bmrKcal: 1680,
          },
          workouts: [
            {
              activityLabel: 'Outdoor Walk',
              durationMin: 35,
              estimatedCaloriesBurned: 190,
            },
          ],
        },
        null,
        2,
      ),
    [selectedDate],
  );

  const tabs: Array<{ id: MiFitnessHubTab; label: string; icon: typeof Scale }> = [
    { id: 'scale', label: 'Scale BLE', icon: Scale },
    { id: 'screenshot', label: 'Screenshot', icon: Camera },
    {
      id: 'webhook',
      label: nativeHcSupported ? 'Health Sync' : 'Auto-Sync',
      icon: nativeHcSupported ? Smartphone : Webhook,
    },
    { id: 'import', label: 'CSV / JSON', icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-3">
      {/* Sub-tab Switcher */}
      <div
        role="tablist"
        aria-label="Mi Fitness and Xiaomi Scale sync methods"
        className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1"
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
              className={`flex min-h-[40px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold transition-colors ${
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

      {/* TAB 1: XIAOMI BODY COMPOSITION SCALE (WEB BLUETOOTH) */}
      {activeTab === 'scale' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Bluetooth className="h-4 w-4 text-cyan-400" />
              <span>Direct Xiaomi Body Composition Scale (Bluetooth)</span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">
              Works directly in Chrome on Android with{' '}
              <strong className="text-slate-200">
                Mi Body Composition Scale 2 (MIBFS / XMTZC05HM)
              </strong>{' '}
              and standard BLE scales. Uses your profile ({state.profile.heightCm} cm ·{' '}
              {state.profile.age}y · {state.profile.sex}) to compute body fat %,
              muscle mass, water %, bone mass, visceral fat, and BMR live.
            </p>
          </div>

          {!bleSupported && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
              Web Bluetooth isn&apos;t available in this browser. Open FitTrack in{' '}
              <strong>Chrome on Android</strong> to connect directly, or use{' '}
              <button
                type="button"
                onClick={() => setActiveTab('screenshot')}
                className="font-semibold underline hover:text-amber-100"
              >
                Screenshot Scan
              </button>
              .
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {scaleStatus === 'waiting_step_on' ||
            scaleStatus === 'measuring' ||
            scaleStatus === 'stabilized' ? (
              <button
                type="button"
                onClick={handleDisconnectScale}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
              >
                <BluetoothConnected className="h-4 w-4" />
                Disconnect Scale
              </button>
            ) : (
              <button
                type="button"
                disabled={!bleSupported || scaleStatus === 'connecting'}
                onClick={() => void handleConnectScale()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
              >
                <Bluetooth className="h-4 w-4" />
                {scaleStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Connect Xiaomi Scale'}
              </button>
            )}
          </div>

          {scaleStatusMsg && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/25 px-3 py-2 text-xs text-cyan-200">
              {scaleStatusMsg}
            </div>
          )}

          {liveReading && (
            <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-emerald-300">
                    {liveReading.isStabilized ? 'Locked Reading' : 'Measuring...'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums text-slate-50">
                    {liveReading.weightKg.toFixed(2)}{' '}
                    <span className="text-sm font-medium text-slate-400">kg</span>
                  </div>
                </div>
                {liveReading.impedanceOhm ? (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-emerald-300">
                    BIA {liveReading.impedanceOhm} Ω
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300">
                    Weight only
                  </span>
                )}
              </div>

              {computedScaleBodyComp && (
                <BodyCompPreviewGrid comp={computedScaleBodyComp} />
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  aria-label="Scale weigh-in date"
                  value={scaleDate}
                  onChange={(e) => setScaleDate(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={scaleIsFasted}
                    onChange={(e) => setScaleIsFasted(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>Fasted</span>
                </label>
              </div>

              <button
                type="button"
                disabled={isSavingScale}
                onClick={() => void handleSaveScaleReading()}
                className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
              >
                {isSavingScale
                  ? 'Saving...'
                  : 'Save Weigh-In & Body Composition'}
              </button>
            </div>
          )}

          {/* S400 tip */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[11px] leading-relaxed text-slate-400">
            <strong className="text-slate-200">
              Using Xiaomi Body Composition Scale S400?
            </strong>{' '}
            The S400 encrypts its Bluetooth stream for Xiaomi Home, so direct browser
            BLE cannot read it. Use{' '}
            <button
              type="button"
              onClick={() => setActiveTab('screenshot')}
              className="font-semibold text-emerald-300 underline hover:text-emerald-200"
            >
              Screenshot Scan
            </button>{' '}
            on your Xiaomi Home / Mi Fitness scale report (extracts all 10+ body comp
            metrics in 1 tap) or{' '}
            <button
              type="button"
              onClick={() => setActiveTab('webhook')}
              className="font-semibold text-cyan-300 underline hover:text-cyan-200"
            >
              Health Connect Auto-Sync
            </button>
            .
          </div>
        </div>
      )}

      {/* TAB 2: AI SCREENSHOT SCAN (MI FITNESS & XIAOMI SCALE REPORT) */}
      {activeTab === 'screenshot' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Camera className="h-4 w-4 text-emerald-400" />
              <span>Scan Mi Fitness or Xiaomi Scale Screenshot</span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">
              Take a screenshot in <strong className="text-slate-200">Mi Fitness</strong>{' '}
              (daily steps, sleep, workout summary) or{' '}
              <strong className="text-slate-200">Xiaomi Home / Scale S400</strong>{' '}
              body composition report, then upload it here. Gemini extracts every metric
              for review before importing.
            </p>
          </div>

          <input
            type="text"
            value={screenshotContext}
            onChange={(e) => setScreenshotContext(e.target.value)}
            placeholder="Optional note (e.g. 'Yesterday morning weigh-in' or 'Treadmill walk')"
            className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400">
            <Upload className="h-4 w-4" />
            <span>
              {isScanningScreenshot
                ? 'Scanning screenshot with AI...'
                : 'Upload Mi Fitness / Scale Screenshot'}
            </span>
            <input
              type="file"
              accept="image/*"
              disabled={isScanningScreenshot}
              onChange={(e) => void handleScreenshotFileChange(e)}
              className="sr-only"
            />
          </label>

          {screenshotPreviewUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <img
                src={screenshotPreviewUrl}
                alt="Uploaded Mi Fitness screenshot preview"
                className="max-h-48 w-full object-contain"
              />
            </div>
          )}

          {extractedShot && (
            <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">
                  Detected Metrics — Ready to Import
                </span>
                <input
                  type="date"
                  aria-label="Extracted screenshot date"
                  value={extractedShot.date}
                  onChange={(e) =>
                    setExtractedShot((prev) =>
                      prev ? { ...prev, date: e.target.value } : prev,
                    )
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs tabular-nums text-slate-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">Steps</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={extractedShot.steps ?? ''}
                    onChange={(e) =>
                      setExtractedShot((prev) =>
                        prev
                          ? {
                              ...prev,
                              steps: e.target.value ? Number(e.target.value) : undefined,
                            }
                          : prev,
                      )
                    }
                    placeholder="—"
                    className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs tabular-nums text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">Sleep (hrs)</label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    value={extractedShot.sleepHours ?? ''}
                    onChange={(e) =>
                      setExtractedShot((prev) =>
                        prev
                          ? {
                              ...prev,
                              sleepHours: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            }
                          : prev,
                      )
                    }
                    placeholder="—"
                    className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs tabular-nums text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">Weight (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    value={extractedShot.weightKg ?? ''}
                    onChange={(e) =>
                      setExtractedShot((prev) =>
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
                    className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs tabular-nums text-slate-100"
                  />
                </div>
              </div>

              {extractedShot.bodyComp && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-300">
                    Xiaomi Body Composition
                  </div>
                  <BodyCompPreviewGrid comp={extractedShot.bodyComp} />
                </div>
              )}

              {extractedShot.workouts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">
                    Workouts ({extractedShot.workouts.length})
                  </div>
                  <ul className="space-y-1">
                    {extractedShot.workouts.map((w, idx) => (
                      <li
                        key={`${w.activityLabel}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-100">
                          {w.activityLabel}
                        </span>
                        <span className="tabular-nums text-emerald-300">
                          {w.durationMin} min · {w.estimatedCaloriesBurned} kcal
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                disabled={isApplyingShot}
                onClick={() => void handleApplyScreenshot()}
                className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
              >
                {isApplyingShot ? 'Importing...' : 'Import into FitTrack'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DIRECT ANDROID HEALTH CONNECT (APK) & WEBHOOK AUTO-SYNC */}
      {activeTab === 'webhook' && (
        <div className="space-y-3">
          {nativeHcSupported && (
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
                workouts, weight, and Xiaomi body composition straight from Android
                Health Connect —{' '}
                <strong className="text-emerald-300">
                  no third-party webhook app needed
                </strong>
                . Synced watch calories and steps automatically apply to Today&apos;s
                calorie budget.
              </p>

              {hcStatus?.available &&
                hcStatus.hasAnyPermission &&
                !hcStatus.allGranted && (
                  <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-2 text-[11px] text-cyan-200">
                    New Health Connect permissions are available (including daily
                    watch calories burned). Tap{' '}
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
                  Make sure Mi Fitness (and Xiaomi Home / Zepp Life) are linked to
                  Health Connect.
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
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Webhook className="h-4 w-4 text-cyan-400" />
              <span>
                {nativeHcSupported
                  ? 'Optional Cloud Webhook Bridge (Web / Other Devices)'
                  : 'Automatic Android Health Connect Bridge'}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">
              {nativeHcSupported
                ? 'Not required inside the FitTrack Android APK — use this only if you also push data from another phone or automation tool.'
                : 'Push Mi Fitness & Xiaomi Scale data from Android Health Connect to your FitTrack Cloudflare Worker, or install the FitTrack Android APK for direct zero-bridge Health Connect sync.'}
            </p>
          </div>

          {!hasSyncCode ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
              Enable <strong>Cloud Backup &amp; Cross-Device Sync</strong> above (with a
              6+ character Sync Code) to unlock your personal Health Connect webhook
              endpoint.
            </div>
          ) : (
            <>
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-400">
                      1. Webhook Endpoint (POST JSON)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('url', webhookUrl)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-slate-700"
                    >
                      {copiedKey === 'url' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === 'url' ? 'Copied' : 'Copy URL'}
                    </button>
                  </div>
                  <code className="block break-all rounded-lg bg-slate-900 px-2.5 py-2 text-[11px] text-cyan-300">
                    {webhookUrl}
                  </code>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-400">
                      2. Authorization Header (or X-Sync-Code)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText('auth', `Bearer ${cloudSyncCode.trim()}`)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-slate-700"
                    >
                      {copiedKey === 'auth' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === 'auth' ? 'Copied' : 'Copy Header'}
                    </button>
                  </div>
                  <code className="block break-all rounded-lg bg-slate-900 px-2.5 py-2 text-[11px] text-emerald-300">
                    Authorization: Bearer {cloudSyncCode.trim()}
                  </code>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isPullingWebhook || isTestingWebhook}
                  onClick={() => void handlePullWebhookNow()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isPullingWebhook ? 'animate-spin' : ''}`}
                  />
                  {isPullingWebhook ? 'Pulling...' : 'Pull Synced Data Now'}
                </button>
                <button
                  type="button"
                  disabled={isPullingWebhook || isTestingWebhook}
                  onClick={() => void handleTestWebhook()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/25 disabled:opacity-60"
                >
                  <Activity className="h-3.5 w-3.5" />
                  {isTestingWebhook ? 'Testing...' : 'Test Webhook'}
                </button>
              </div>
            </>
          )}

          {/* Setup Guide */}
          <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <summary className="cursor-pointer font-semibold text-slate-200">
              Android Setup Steps (Mi Fitness → Health Connect → FitTrack)
            </summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-slate-300">
              <li>
                Open <strong>Mi Fitness</strong> → <strong>Profile</strong> →{' '}
                <strong>App settings</strong> → turn on{' '}
                <strong>Sync with the cloud</strong>.
              </li>
              <li>
                Go to <strong>Profile</strong> → <strong>Third-party data</strong> →{' '}
                <strong>Google Health Connect</strong> and grant Steps, Sleep, Weight,
                Body Fat, and Exercise permissions. (If your Xiaomi scale uses{' '}
                <strong>Xiaomi Home</strong> or <strong>Zepp Life</strong>, connect it to
                Health Connect as well.)
              </li>
              <li>
                Use an Android Health Connect bridge app (such as{' '}
                <strong>MacroDroid</strong>, <strong>Tasker</strong>, or{' '}
                <strong>Health Connect Webhook</strong>) to POST JSON to the Webhook URL
                above with your <code>Authorization: Bearer ...</code> header. Both flat
                JSON and Health Connect <code>records[]</code> arrays are accepted.
              </li>
            </ol>
            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Sample JSON Body
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyText('sample', samplePayload)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200"
                >
                  {copiedKey === 'sample' ? 'Copied' : 'Copy JSON'}
                </button>
              </div>
              <pre className="max-h-40 overflow-auto rounded-lg bg-slate-950 p-2 text-[10px] text-slate-300">
                {samplePayload}
              </pre>
            </div>
          </details>
        </div>
      )}

      {/* TAB 4: XIAOMI MI FITNESS / ZEPP LIFE CSV & JSON EXPORT IMPORT */}
      {activeTab === 'import' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
              <span>Import Xiaomi Mi Fitness / Zepp Life Export Files</span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">
              Request your data copy at{' '}
              <strong className="text-slate-200">
                account.xiaomi.com → Privacy → Manage your data → Mi Fitness
              </strong>
              , unzip it, and select one or more CSV/JSON files (e.g.{' '}
              <code>hlth_center_aggregated_fitness_data.csv</code>,{' '}
              <code>hlth_center_sport_record.csv</code>, or Zepp Life CSVs).
            </p>
          </div>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25">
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
                    <div className="text-[10px] text-slate-400">Watch Calorie Days</div>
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
                <div className="rounded-lg bg-slate-900/80 p-2">
                  <div className="text-[10px] text-slate-400">Weigh-Ins / Body Comp</div>
                  <div className="text-sm font-bold tabular-nums text-cyan-300">
                    {parsedImportBundle.weighIns.length}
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
      )}
    </div>
  );
}
