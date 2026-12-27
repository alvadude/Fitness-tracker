import { useEffect, useRef, useState } from 'react';
import {
  BedDouble,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Layers,
  Moon,
  Plus,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import {
  EXERCISE_CATALOG_BY_ID,
  EXERCISE_CATALOG_GROUPS,
} from '../../domain/exerciseCatalog';
import {
  addDaysIsoDate,
  formatIsoDateLocal,
  getDayTypeForDate,
  isWorkday,
  parseIsoDateLocal,
} from '../../domain/training';
import type {
  CardioLog,
  ExerciseLog,
  IsoDate,
  WorkoutCompletionStatus,
  WorkoutPreset,
  WorkoutPresetCategory,
  WorkoutSession,
} from '../../domain/types';
import {
  WORKOUT_FOCUS_SUBTYPES,
  WORKOUT_PRESET_CATEGORIES,
} from '../../domain/workoutPresets';
import { useFitness } from '../../state/FitnessContext';
import { MonthlyWorkoutList } from './MonthlyWorkoutList';
import { PresetPickerModal } from './PresetPickerModal';
import { PrTrackerPanel } from './PrTrackerPanel';
import {
  RestTimer,
  type RestPresetSec,
  type RestTimerExternalStart,
} from './RestTimer';
import { TreadmillLogger } from './TreadmillLogger';
import { WorkoutLogger } from './WorkoutLogger';
import { WorkoutPresetsPanel } from './WorkoutPresetsPanel';

const HOME_GYM_EQUIPMENT = [
  'Barbell',
  'Adjustable Dumbbells',
  'Weight Bench',
  'Squat Rack',
  'Treadmill',
] as const;

type TrainingSubTab = 'daily' | 'schedule' | 'presets' | 'prs';

const CATEGORY_BADGE_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  lower_body: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  accessories: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
};

const CATEGORY_LABEL_MAP = new Map(
  WORKOUT_PRESET_CATEGORIES.map((c) => [c.id, c.label]),
);

const FOCUS_META_MAP = new Map(
  WORKOUT_FOCUS_SUBTYPES.map((f) => [f.id, f]),
);

export function TrainingView() {
  const {
    state,
    selectedDate,
    setSelectedDate,
    getOrCreateWorkoutForDate,
    saveWorkout,
    logCardioForDate,
    setDailyPlanStatus,
    applyPresetToDate,
  } = useFitness();

  const [subTab, setSubTab] = useState<TrainingSubTab>('daily');
  const [pickerTarget, setPickerTarget] = useState<{
    date: IsoDate;
    source: 'daily' | 'schedule';
  } | null>(null);
  const [scheduleNotice, setScheduleNotice] = useState<{
    date: IsoDate;
    presetName: string;
  } | null>(null);

  const storedSession = state.workouts.find((w) => w.date === selectedDate);
  const baseSession = storedSession ?? getOrCreateWorkoutForDate(selectedDate);
  const dayType = getDayTypeForDate(selectedDate);
  const plannedDayForSelectedDate = state.weeklyPlan?.days.find(
    (d) => d.dayOfWeek === parseIsoDateLocal(selectedDate).getDay(),
  );
  const isRestOrRecoveryDay = plannedDayForSelectedDate
    ? plannedDayForSelectedDate.isRestDay
    : isWorkday(dayType);
  const equipmentChips =
    state.weeklyPlan &&
    state.settings.availableEquipment &&
    state.settings.availableEquipment.length > 0
      ? state.settings.availableEquipment
      : HOME_GYM_EQUIPMENT;

  const latestByDateRef = useRef<Map<IsoDate, WorkoutSession>>(new Map());
  const pendingOpsByDateRef = useRef<Map<IsoDate, number>>(new Map());
  const selectedDateRef = useRef<IsoDate>(selectedDate);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const isSleepFocusedRef = useRef<boolean>(false);

  const hasPendingForSelectedDate =
    (pendingOpsByDateRef.current.get(selectedDate) ?? 0) > 0;
  const session =
    hasPendingForSelectedDate && latestByDateRef.current.has(selectedDate)
      ? latestByDateRef.current.get(selectedDate)!
      : baseSession;

  const workday =
    !session.presetId &&
    session.exercises.length === 0 &&
    isRestOrRecoveryDay;

  const latestSessionRef = useRef<WorkoutSession>(session);
  const lastSyncedSleepRef = useRef<{
    date: IsoDate;
    sleepHours: number | undefined;
  }>({
    date: selectedDate,
    sleepHours: session.sleepHours,
  });

  const [sleepInput, setSleepInput] = useState<string>(() =>
    session.sleepHours !== undefined ? String(session.sleepHours) : '',
  );
  const [sleepError, setSleepError] = useState<string | null>(null);
  const [timerTrigger, setTimerTrigger] =
    useState<RestTimerExternalStart | null>(null);
  const timerKeyRef = useRef<number>(1);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [customExCatalogId, setCustomExCatalogId] = useState('');
  const [customExName, setCustomExName] = useState('');
  const [customExEquipment, setCustomExEquipment] = useState<
    'barbell' | 'dumbbell' | 'bodyweight'
  >('dumbbell');
  const [customExSets, setCustomExSets] = useState('3');
  const [customExRepsMin, setCustomExRepsMin] = useState('8');
  const [customExRepsMax, setCustomExRepsMax] = useState('12');
  const [customExRestSec, setCustomExRestSec] = useState<90 | 120 | 180>(90);

  useEffect(() => {
    selectedDateRef.current = selectedDate;
    isSleepFocusedRef.current = false;
    const pending = pendingOpsByDateRef.current.get(selectedDate) ?? 0;
    if (pending === 0) {
      latestByDateRef.current.set(selectedDate, baseSession);
    }
    const activeSession =
      latestByDateRef.current.get(selectedDate) ?? baseSession;
    latestSessionRef.current = activeSession;
    lastSyncedSleepRef.current = {
      date: selectedDate,
      sleepHours: activeSession.sleepHours,
    };
    setSleepInput(
      activeSession.sleepHours !== undefined
        ? String(activeSession.sleepHours)
        : '',
    );
    setSleepError(null);
    setTimerTrigger(null);
    // Sync draft session ref, sleep field, and clear stale timer trigger when switching dates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  useEffect(() => {
    const pending = pendingOpsByDateRef.current.get(selectedDate) ?? 0;
    if (pending === 0) {
      latestSessionRef.current = baseSession;
      latestByDateRef.current.set(selectedDate, baseSession);
      const nextSleep = storedSession?.sleepHours;
      if (
        !isSleepFocusedRef.current &&
        lastSyncedSleepRef.current.date === selectedDate &&
        lastSyncedSleepRef.current.sleepHours !== nextSleep
      ) {
        lastSyncedSleepRef.current = {
          date: selectedDate,
          sleepHours: nextSleep,
        };
        setSleepInput(nextSleep !== undefined ? String(nextSleep) : '');
      }
    } else {
      latestSessionRef.current =
        latestByDateRef.current.get(selectedDate) ?? baseSession;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, storedSession, state.weeklyPlan]);

  const incrementPendingForDate = (targetDate: IsoDate) => {
    pendingOpsByDateRef.current.set(
      targetDate,
      (pendingOpsByDateRef.current.get(targetDate) ?? 0) + 1,
    );
  };

  const decrementPendingForDate = (targetDate: IsoDate) => {
    const nextPending = Math.max(
      0,
      (pendingOpsByDateRef.current.get(targetDate) ?? 1) - 1,
    );
    if (nextPending === 0) {
      pendingOpsByDateRef.current.delete(targetDate);
    } else {
      pendingOpsByDateRef.current.set(targetDate, nextPending);
    }
  };

  const enqueueQueuedOp = (op: () => Promise<void>): Promise<void> => {
    const next = saveQueueRef.current.then(op, op);
    saveQueueRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const runSessionSave = (
    updater: (base: WorkoutSession) => WorkoutSession,
  ): Promise<void> => {
    const targetDate = selectedDate;
    const fallbackBase = latestSessionRef.current;
    incrementPendingForDate(targetDate);

    return enqueueQueuedOp(async () => {
      try {
        const base = latestByDateRef.current.get(targetDate) ?? fallbackBase;
        const next = updater(base);
        if (next === base) {
          return;
        }
        latestByDateRef.current.set(targetDate, next);
        if (selectedDateRef.current === targetDate) {
          latestSessionRef.current = next;
        }
        await saveWorkout(next);
      } finally {
        decrementPendingForDate(targetDate);
      }
    });
  };

  const handleStepDate = (deltaDays: number) => {
    setSelectedDate(addDaysIsoDate(selectedDate, deltaDays));
  };

  const handleDateInputChange = (raw: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return;
    try {
      getDayTypeForDate(raw);
      setSelectedDate(raw);
    } catch {
      // Ignore invalid or incomplete calendar dates
    }
  };

  const handleJumpToday = () => {
    setSelectedDate(formatIsoDateLocal(new Date()));
  };

  const handleToggleWorkoutCompleted = () => {
    return runSessionSave((latest) => {
      const nextCompleted = !latest.completed;
      return {
        ...latest,
        completed: nextCompleted,
        completionStatus: nextCompleted ? 'completed' : 'not_completed',
        completedAt: nextCompleted ? new Date().toISOString() : undefined,
      };
    });
  };

  const handleSetDailyStatus = (status: WorkoutCompletionStatus) => {
    void setDailyPlanStatus(selectedDate, status);
  };

  const explicitDailyStatus: WorkoutCompletionStatus | undefined =
    state.weeklyPlan?.dailyStatusByDate[selectedDate] ??
    session.completionStatus ??
    (session.completed ? 'completed' : undefined);

  const currentDailyStatus: WorkoutCompletionStatus =
    explicitDailyStatus ?? 'not_completed';
  const isRestDayCompliedByDefault =
    workday && explicitDailyStatus === undefined;

  const persistSleepValue = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      setSleepError(null);
      return runSessionSave((latest) => {
        if (latest.sleepHours === undefined) return latest;
        return {
          ...latest,
          sleepHours: undefined,
        };
      });
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
      setSleepError('Enter sleep hours between 0 and 24.');
      return undefined;
    }
    setSleepError(null);
    const rounded = Math.round(parsed * 10) / 10;
    setSleepInput(String(rounded));
    return runSessionSave((latest) => {
      if (latest.sleepHours === rounded) return latest;
      return {
        ...latest,
        sleepHours: rounded,
      };
    });
  };

  const handleSaveExercises = (updatedExercises: ExerciseLog[]) => {
    return runSessionSave((latest) => ({
      ...latest,
      exercises: updatedExercises,
    }));
  };

  const handleAddCardio = (cardio: Omit<CardioLog, 'id'>): Promise<void> => {
    const targetDate = selectedDate;
    incrementPendingForDate(targetDate);

    return enqueueQueuedOp(async () => {
      try {
        const updated = await logCardioForDate(targetDate, cardio);
        latestByDateRef.current.set(targetDate, updated);
        if (selectedDateRef.current === targetDate) {
          latestSessionRef.current = updated;
        }
      } finally {
        decrementPendingForDate(targetDate);
      }
    });
  };

  const handleEditCardio = (id: string, payload: Omit<CardioLog, 'id'>) => {
    return runSessionSave((latest) => {
      if (!latest.cardio.some((c) => c.id === id)) {
        return latest;
      }
      return {
        ...latest,
        cardio: latest.cardio.map((c) =>
          c.id === id ? { ...payload, id } : c,
        ),
      };
    });
  };

  const handleRemoveCardio = (id: string) => {
    return runSessionSave((latest) => {
      if (!latest.cardio.some((c) => c.id === id)) {
        return latest;
      }
      return {
        ...latest,
        cardio: latest.cardio.filter((c) => c.id !== id),
      };
    });
  };

  const handleSelectPreset = async (preset: WorkoutPreset): Promise<void> => {
    if (!pickerTarget) return;
    const { date: targetDate, source } = pickerTarget;
    incrementPendingForDate(targetDate);

    try {
      await enqueueQueuedOp(async () => {
        const updated = await applyPresetToDate(targetDate, preset.id);
        latestByDateRef.current.set(targetDate, updated);
        if (selectedDateRef.current === targetDate) {
          latestSessionRef.current = updated;
        }
      });

      if (source === 'schedule') {
        setScheduleNotice({ date: targetDate, presetName: preset.name });
      } else {
        setScheduleNotice(null);
      }
    } finally {
      decrementPendingForDate(targetDate);
    }
  };

  const handleStartRestTimer = (durationSec: RestPresetSec) => {
    timerKeyRef.current += 1;
    setTimerTrigger({
      durationSec,
      key: timerKeyRef.current,
    });
  };

  const sleepStatusBadge =
    session.sleepHours !== undefined
      ? session.sleepHours >= 7
        ? {
            label: `${session.sleepHours}h logged · >=7h goal met`,
            className:
              'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
          }
        : {
            label: `${session.sleepHours}h logged · <7h (prioritize 7+ hrs)`,
            className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
          }
      : {
          label: 'Target: 7+ hrs sleep',
          className: 'border-slate-700 bg-slate-800/80 text-slate-300',
        };

  const activeCategoryLabel = session.presetCategory
    ? CATEGORY_LABEL_MAP.get(session.presetCategory) ?? session.presetCategory
    : null;
  const activeFocusMeta = session.presetFocus
    ? FOCUS_META_MAP.get(session.presetFocus)
    : undefined;

  return (
    <section className="space-y-4">
      <div
        className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-800 bg-slate-900/80 p-1.5"
        role="tablist"
        aria-label="Training view sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'daily'}
          onClick={() => setSubTab('daily')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
            subTab === 'daily'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Dumbbell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Daily</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'schedule'}
          onClick={() => setSubTab('schedule')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
            subTab === 'schedule'
              ? 'bg-cyan-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Schedule</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'presets'}
          onClick={() => setSubTab('presets')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
            subTab === 'presets'
              ? 'bg-violet-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Presets</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'prs'}
          onClick={() => setSubTab('prs')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
            subTab === 'prs'
              ? 'bg-amber-400 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>PRs</span>
        </button>
      </div>

      {subTab === 'schedule' ? (
        <div className="space-y-3">
          {scheduleNotice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-emerald-400"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words font-medium">
                  Scheduled {scheduleNotice.presetName} for{' '}
                  {scheduleNotice.date}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const targetDate = scheduleNotice.date;
                    setScheduleNotice(null);
                    setSelectedDate(targetDate);
                    setSubTab('daily');
                  }}
                  className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-emerald-500 px-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  Open Log
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleNotice(null)}
                  aria-label="Dismiss scheduled workout notice"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-300/80 transition-colors hover:bg-emerald-500/20 hover:text-emerald-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <MonthlyWorkoutList
            activeDate={selectedDate}
            onSelectDate={setSelectedDate}
            onOpenPresetPicker={(date) =>
              setPickerTarget({ date, source: 'schedule' })
            }
            onOpenDailyLog={(date) => {
              setSelectedDate(date);
              setSubTab('daily');
            }}
          />
        </div>
      ) : subTab === 'presets' ? (
        <WorkoutPresetsPanel
          selectedDate={selectedDate}
          onAppliedPreset={(date) => {
            setSelectedDate(date);
            setSubTab('daily');
          }}
        />
      ) : subTab === 'prs' ? (
        <PrTrackerPanel
          referenceDate={selectedDate}
          onSelectDate={(date) => {
            setSelectedDate(date);
            setSubTab('daily');
          }}
        />
      ) : (
        <>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStepDate(-1)}
              aria-label="Previous day"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition-colors hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <label className="relative flex min-w-0 flex-1 items-center">
              <Calendar
                className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="date"
                aria-label="Training date"
                value={selectedDate}
                onChange={(e) => handleDateInputChange(e.target.value)}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950/80 pl-9 pr-2 text-xs font-medium text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <button
              type="button"
              onClick={() => handleStepDate(1)}
              aria-label="Next day"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition-colors hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleJumpToday}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800"
          >
            Today
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                workday
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {workday
                ? isWorkday(dayType)
                  ? 'Workday · Active Recovery'
                  : 'Rest & Recovery'
                : session.presetId
                  ? 'Preset Workout'
                  : 'Off Day · Training Split'}
            </span>
            <span className="text-xs text-slate-400">{selectedDate}</span>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-[160px] flex-1 space-y-1.5">
              <h2 className="text-base font-semibold text-slate-100">
                {session.title}
              </h2>

              {(activeCategoryLabel || session.presetFocus) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {session.presetCategory && activeCategoryLabel && (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${CATEGORY_BADGE_STYLES[session.presetCategory]}`}
                    >
                      {activeCategoryLabel}
                    </span>
                  )}
                  {session.presetFocus && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        activeFocusMeta?.isSuggested
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                          : 'border-slate-700 bg-slate-800/80 text-slate-200'
                      }`}
                    >
                      {activeFocusMeta?.isSuggested && (
                        <Sparkles
                          className="h-3 w-3 text-amber-300"
                          aria-hidden="true"
                        />
                      )}
                      {activeFocusMeta?.label ?? session.presetFocus}
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                setPickerTarget({ date: selectedDate, source: 'daily' })
              }
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{session.presetId ? 'Change Preset' : 'Pick Preset'}</span>
            </button>
          </div>

          {isRestDayCompliedByDefault && (
            <div className="rounded-xl border border-teal-500/35 bg-teal-500/10 px-3 py-1.5 text-[11px] font-medium text-teal-300">
              Rest day — automatically counted as complied by default.
            </div>
          )}

          <div
            className="grid grid-cols-3 gap-1.5 pt-1"
            role="group"
            aria-label="Daily workout status"
          >
            <button
              type="button"
              aria-label="Set daily status: Completed"
              aria-pressed={currentDailyStatus === 'completed'}
              onClick={() => handleSetDailyStatus('completed')}
              className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                currentDailyStatus === 'completed'
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              Done
            </button>
            <button
              type="button"
              aria-label="Set daily status: Partially Completed"
              aria-pressed={currentDailyStatus === 'partial'}
              onClick={() => handleSetDailyStatus('partial')}
              className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                currentDailyStatus === 'partial'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                  : 'border-slate-700 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              Partial
            </button>
            <button
              type="button"
              aria-label="Set daily status: Not Completed"
              aria-pressed={currentDailyStatus === 'not_completed'}
              onClick={() => handleSetDailyStatus('not_completed')}
              className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                currentDailyStatus === 'not_completed'
                  ? 'border-slate-500 bg-slate-800 text-slate-100'
                  : 'border-slate-700 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              Not Done
            </button>
          </div>
        </div>
      </div>

      {workday ? (
        <>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                  <BedDouble className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Active Recovery &amp; Sleep Priority
                  </h3>
                  <p className="flex items-center gap-1 text-xs text-slate-400">
                    <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Workday hours: 7:30 AM – 8:00 PM</span>
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${sleepStatusBadge.className}`}
              >
                <Moon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{sleepStatusBadge.label}</span>
              </span>
            </div>

            <p className="text-xs text-slate-300">
              Prioritize 7+ hours sleep on Tue–Fri workdays. Keep movement light
              with an optional 15–20 min easy treadmill walk.
            </p>

            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void persistSleepValue(sleepInput);
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <label className="block min-w-0">
                  <span className="mb-1 block text-[11px] font-medium text-slate-400">
                    Sleep (hours)
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="24"
                    step="0.5"
                    placeholder="7.5"
                    aria-invalid={sleepError ? true : undefined}
                    value={sleepInput}
                    onFocus={() => {
                      isSleepFocusedRef.current = true;
                    }}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setSleepInput(nextVal);
                      const trimmed = nextVal.trim();
                      if (trimmed === '') {
                        setSleepError(null);
                      } else {
                        const parsed = Number(trimmed);
                        if (
                          Number.isFinite(parsed) &&
                          parsed >= 0 &&
                          parsed <= 24
                        ) {
                          setSleepError(null);
                        }
                      }
                    }}
                    onBlur={(e) => {
                      isSleepFocusedRef.current = false;
                      void persistSleepValue(e.target.value);
                    }}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/25"
                >
                  Save Sleep
                </button>
              </div>

              {sleepError && (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {sleepError}
                </p>
              )}
            </form>
          </div>

          <TreadmillLogger
            date={selectedDate}
            dayType={dayType}
            cardioLogs={session.cardio}
            weighIns={state.weighIns}
            startWeightKg={state.profile.startWeightKg}
            onAddCardio={handleAddCardio}
            onEditCardio={handleEditCardio}
            onRemoveCardio={handleRemoveCardio}
          />
        </>
      ) : (
        <>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Dumbbell className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>
                {state.weeklyPlan &&
                state.settings.availableEquipment &&
                state.settings.availableEquipment.length > 0
                  ? 'Available Equipment'
                  : 'Home Gym Equipment'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {equipmentChips.map((item) => (
                <span
                  key={item}
                  className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>

          <RestTimer externalStart={timerTrigger} />

          <WorkoutLogger
            exercises={session.exercises}
            selectedDate={selectedDate}
            workouts={state.workouts}
            onSaveExercises={handleSaveExercises}
            onSetCompleted={handleStartRestTimer}
          />

          <TreadmillLogger
            date={selectedDate}
            dayType={dayType}
            cardioLogs={session.cardio}
            weighIns={state.weighIns}
            startWeightKg={state.profile.startWeightKg}
            onAddCardio={handleAddCardio}
            onEditCardio={handleEditCardio}
            onRemoveCardio={handleRemoveCardio}
          />
        </>
      )}

      {/* Ad-hoc Custom Exercise Adder */}
      <div className="space-y-2">
        {!showAddExercise ? (
          <button
            type="button"
            onClick={() => setShowAddExercise(true)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-900/60 px-4 text-xs font-semibold text-slate-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Custom Exercise</span>
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = customExName.trim();
              if (!trimmed) return;
              const numSets = Math.max(1, Math.min(8, Number(customExSets) || 3));
              const minR = Math.max(1, Number(customExRepsMin) || 8);
              const maxR = Math.max(minR, Number(customExRepsMax) || 12);
              const catalogMatch = customExCatalogId
                ? EXERCISE_CATALOG_BY_ID.get(customExCatalogId)
                : undefined;
              const newExercise: ExerciseLog = {
                exerciseId:
                  catalogMatch &&
                  catalogMatch.name.toLowerCase() === trimmed.toLowerCase()
                    ? catalogMatch.exerciseId
                    : trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_') ||
                      `custom_${Date.now()}`,
                name: trimmed,
                equipment: customExEquipment,
                defaultRestSec: catalogMatch
                  ? customExRestSec
                  : customExEquipment === 'barbell'
                    ? 120
                    : 90,
                sets: Array.from({ length: numSets }, (_, i) => ({
                  setNumber: i + 1,
                  targetRepsMin: minR,
                  targetRepsMax: maxR,
                  weightKg: null,
                  reps: null,
                  completed: false,
                })),
              };
              void handleSaveExercises([...session.exercises, newExercise]);
              setCustomExCatalogId('');
              setCustomExName('');
              setShowAddExercise(false);
            }}
            className="space-y-2.5 rounded-2xl border border-slate-700 bg-slate-900/80 p-3.5"
          >
            <div className="text-xs font-semibold text-slate-100">
              Add Exercise to {selectedDate}
            </div>
            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-slate-400">
                Pick by Target Body Part
              </span>
              <select
                aria-label="Choose exercise by body part"
                value={customExCatalogId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomExCatalogId(id);
                  const picked = EXERCISE_CATALOG_BY_ID.get(id);
                  if (picked) {
                    setCustomExName(picked.name);
                    setCustomExEquipment(picked.equipment);
                    setCustomExSets(String(picked.defaultSets));
                    setCustomExRepsMin(String(picked.targetRepsMin));
                    setCustomExRepsMax(String(picked.targetRepsMax));
                    setCustomExRestSec(picked.defaultRestSec);
                  }
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="">
                  — Choose from library (or type custom below) —
                </option>
                {EXERCISE_CATALOG_GROUPS.map((group) => (
                  <optgroup key={group.id} label={group.label}>
                    {group.exercises.map((ex) => (
                      <option key={ex.exerciseId} value={ex.exerciseId}>
                        {ex.name} ({ex.equipment})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-slate-400">
                Exercise Name (or Custom)
              </span>
              <input
                type="text"
                aria-label="Custom exercise name"
                required
                placeholder="e.g., Dumbbell Bicep Curl"
                value={customExName}
                onChange={(e) => {
                  setCustomExName(e.target.value);
                  setCustomExCatalogId('');
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="block text-[10px] font-medium text-slate-400">
                  Equipment
                </span>
                <select
                  aria-label="Custom exercise equipment"
                  value={customExEquipment}
                  onChange={(e) =>
                    setCustomExEquipment(
                      e.target.value as 'barbell' | 'dumbbell' | 'bodyweight',
                    )
                  }
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                >
                  <option value="dumbbell">Dumbbell</option>
                  <option value="barbell">Barbell</option>
                  <option value="bodyweight">Bodyweight</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="block text-[10px] font-medium text-slate-400">
                  Sets
                </span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  aria-label="Custom exercise sets"
                  value={customExSets}
                  onChange={(e) => setCustomExSets(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                />
              </label>
              <div className="space-y-1">
                <span className="block text-[10px] font-medium text-slate-400">
                  Reps
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    aria-label="Custom exercise min reps"
                    value={customExRepsMin}
                    onChange={(e) => setCustomExRepsMin(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                  />
                  <span className="text-slate-500">–</span>
                  <input
                    type="number"
                    min={1}
                    aria-label="Custom exercise max reps"
                    value={customExRepsMax}
                    onChange={(e) => setCustomExRepsMax(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="min-h-[40px] flex-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
              >
                Add to Session
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomExCatalogId('');
                  setShowAddExercise(false);
                }}
                className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      <button
        type="button"
        aria-pressed={session.completed}
        onClick={() => void handleToggleWorkoutCompleted()}
        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors ${
          session.completed
            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
            : 'border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-800'
        }`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {session.completed ? 'Workout Completed' : 'Complete Workout'}
        </span>
      </button>
        </>
      )}

      <PresetPickerModal
        isOpen={pickerTarget !== null}
        targetDate={pickerTarget?.date ?? selectedDate}
        onClose={() => setPickerTarget(null)}
        onSelectPreset={handleSelectPreset}
        onCreateCustomPreset={() => {
          setPickerTarget(null);
          setSubTab('presets');
        }}
      />
    </section>
  );
}
