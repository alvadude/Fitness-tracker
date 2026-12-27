import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Flame,
  ListFilter,
  Minus,
  PencilLine,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatIsoDateLocal, parseIsoDateLocal } from '../../domain/training';
import type {
  IsoDate,
  WorkoutCompletionStatus,
  WorkoutFocusSubtype,
  WorkoutPresetCategory,
  WorkoutSession,
} from '../../domain/types';
import {
  WORKOUT_FOCUS_SUBTYPES,
  WORKOUT_PRESET_CATEGORIES,
} from '../../domain/workoutPresets';
import { useFitness } from '../../state/FitnessContext';

export interface MonthlyWorkoutListProps {
  activeDate: IsoDate;
  todayIso?: IsoDate;
  onSelectDate: (date: IsoDate) => void;
  onOpenPresetPicker: (date: IsoDate) => void;
  onOpenDailyLog: (date: IsoDate) => void;
}

type AgendaFilter = 'all' | 'workouts' | 'completed' | 'planned';

interface MonthDayRow {
  date: IsoDate;
  dayOfMonth: number;
  weekdayIndex: number; // 0=Sun..6=Sat
  weekdayShort: string; // MON..SUN
  session?: WorkoutSession;
  hasWorkoutEntry: boolean;
  hasScheduledContent: boolean;
  resolvedStatus: WorkoutCompletionStatus | null;
  category?: WorkoutPresetCategory;
  focus?: WorkoutFocusSubtype;
}

interface WeekGroup {
  key: string;
  label: string;
  workoutCount: number;
  days: MonthDayRow[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const WEEKDAY_SHORT_UPPER = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
] as const;

const FILTER_OPTIONS: readonly { id: AgendaFilter; label: string }[] = [
  { id: 'all', label: 'All Days' },
  { id: 'workouts', label: 'Workouts Only' },
  { id: 'completed', label: 'Completed' },
  { id: 'planned', label: 'Planned' },
];

const CATEGORY_LABEL_MAP = new Map(
  WORKOUT_PRESET_CATEGORIES.map((c) => [c.id, c.label]),
);

const FOCUS_LABEL_MAP = new Map(
  WORKOUT_FOCUS_SUBTYPES.map((f) => [f.id, f.label]),
);

function isMeaningfulSession(
  session: WorkoutSession | undefined,
): session is WorkoutSession {
  if (!session) return false;
  return (
    session.exercises.length > 0 ||
    session.cardio.length > 0 ||
    Boolean(session.presetId) ||
    session.completed ||
    session.completionStatus !== undefined
  );
}

function hasScheduledWorkoutContent(
  session: WorkoutSession | undefined,
): boolean {
  if (!session) return false;
  return (
    session.exercises.length > 0 ||
    session.cardio.length > 0 ||
    Boolean(session.presetId)
  );
}

function resolveSessionStatus(
  session: WorkoutSession,
  planStatus?: WorkoutCompletionStatus,
): WorkoutCompletionStatus {
  const explicit = session.completionStatus ?? planStatus;
  if (explicit) {
    return explicit;
  }
  if (session.completed) {
    return 'completed';
  }
  const totalSets = session.exercises.reduce(
    (sum, ex) => sum + ex.sets.length,
    0,
  );
  const completedSets = session.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
    0,
  );
  if (totalSets > 0 && completedSets === totalSets) {
    return 'completed';
  }
  if (completedSets > 0) {
    return 'partial';
  }
  return 'not_completed';
}

function getAccentBarClass(
  category: WorkoutPresetCategory | undefined,
  session: WorkoutSession,
): string {
  switch (category) {
    case 'upper_body':
      return 'border-l-cyan-400';
    case 'lower_body':
      return 'border-l-emerald-400';
    case 'accessories':
      return 'border-l-violet-400';
    default:
      if (session.cardio.length > 0) {
        return 'border-l-amber-400';
      }
      return 'border-l-slate-500';
  }
}

function getCategoryBadgeClass(
  category: WorkoutPresetCategory | undefined,
): string {
  switch (category) {
    case 'upper_body':
      return 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300';
    case 'lower_body':
      return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
    case 'accessories':
      return 'border-violet-500/35 bg-violet-500/15 text-violet-300';
    default:
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

function getStatusBadge(status: WorkoutCompletionStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'Done',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'partial':
      return {
        label: 'Partial',
        className: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
      };
    case 'not_completed':
    default:
      return {
        label: 'Planned',
        className: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300',
      };
  }
}

function buildSessionMetaSummary(session: WorkoutSession): {
  strengthText: string | null;
  cardioText: string | null;
} {
  let strengthText: string | null = null;
  if (session.exercises.length > 0) {
    const totalSets = session.exercises.reduce(
      (sum, ex) => sum + ex.sets.length,
      0,
    );
    const completedSets = session.exercises.reduce(
      (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
      0,
    );
    const exWord = session.exercises.length === 1 ? 'exercise' : 'exercises';
    strengthText = `${session.exercises.length} ${exWord} · ${completedSets}/${totalSets} sets`;
  }

  let cardioText: string | null = null;
  if (session.cardio.length > 0) {
    const totalMin = session.cardio.reduce(
      (sum, c) => sum + Math.max(0, Math.round(c.durationMin)),
      0,
    );
    const totalKcal = session.cardio.reduce(
      (sum, c) => sum + Math.max(0, Math.round(c.estimatedCaloriesBurned)),
      0,
    );
    cardioText = `${totalMin} min cardio · ${totalKcal} kcal`;
  }

  return { strengthText, cardioText };
}

function formatWeekLabel(
  monthShort: string,
  startDay: number,
  endDay: number,
): string {
  if (startDay === endDay) {
    return `${monthShort} ${startDay}`;
  }
  return `${monthShort} ${startDay} – ${monthShort} ${endDay}`;
}

export function MonthlyWorkoutList({
  activeDate,
  todayIso,
  onSelectDate,
  onOpenPresetPicker,
  onOpenDailyLog,
}: MonthlyWorkoutListProps) {
  const { state, workoutPresets, setDailyPlanStatus } = useFitness();

  const resolvedTodayIso = todayIso ?? formatIsoDateLocal(new Date());
  const initialDate = parseIsoDateLocal(activeDate);

  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth());
  const [filter, setFilter] = useState<AgendaFilter>('all');

  const prevActiveMonthKeyRef = useRef<string>(
    `${initialDate.getFullYear()}-${initialDate.getMonth()}`,
  );

  useEffect(() => {
    const parsed = parseIsoDateLocal(activeDate);
    const nextKey = `${parsed.getFullYear()}-${parsed.getMonth()}`;
    if (nextKey !== prevActiveMonthKeyRef.current) {
      prevActiveMonthKeyRef.current = nextKey;
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [activeDate]);

  const workoutsByDate = useMemo(() => {
    const map = new Map<IsoDate, WorkoutSession>();
    for (const workout of state.workouts) {
      map.set(workout.date, workout);
    }
    return map;
  }, [state.workouts]);

  const presetsById = useMemo(
    () => new Map(workoutPresets.map((p) => [p.id, p])),
    [workoutPresets],
  );

  const monthLabel = `${MONTH_NAMES[viewMonth]} ${viewYear}`;
  const monthShort = MONTH_SHORT_NAMES[viewMonth];

  const { allDays, summary } = useMemo(() => {
    const daysInMonth = new Date(
      viewYear,
      viewMonth + 1,
      0,
      12,
      0,
      0,
      0,
    ).getDate();
    const rows: MonthDayRow[] = [];
    let doneCount = 0;
    let partialCount = 0;
    let scheduledCount = 0;
    let restOpenCount = 0;

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dateObj = new Date(viewYear, viewMonth, dayNum, 12, 0, 0, 0);
      const iso = formatIsoDateLocal(dateObj);
      const weekdayIndex = dateObj.getDay();
      const rawSession = workoutsByDate.get(iso);
      const hasEntry = isMeaningfulSession(rawSession);
      const hasScheduled = hasScheduledWorkoutContent(rawSession);

      const matchedPreset = rawSession?.presetId
        ? presetsById.get(rawSession.presetId)
        : undefined;
      const category = rawSession?.presetCategory ?? matchedPreset?.category;
      const focus = rawSession?.presetFocus ?? matchedPreset?.focus;

      const resolvedStatus = hasEntry
        ? resolveSessionStatus(
            rawSession,
            state.weeklyPlan?.dailyStatusByDate[iso],
          )
        : null;

      if (hasEntry) {
        if (resolvedStatus === 'completed') doneCount += 1;
        if (resolvedStatus === 'partial') partialCount += 1;
      } else {
        restOpenCount += 1;
      }

      if (hasScheduled) {
        scheduledCount += 1;
      }

      rows.push({
        date: iso,
        dayOfMonth: dayNum,
        weekdayIndex,
        weekdayShort: WEEKDAY_SHORT_UPPER[weekdayIndex],
        session: hasEntry ? rawSession : undefined,
        hasWorkoutEntry: hasEntry,
        hasScheduledContent: hasScheduled,
        resolvedStatus,
        category,
        focus,
      });
    }

    return {
      allDays: rows,
      summary: {
        doneCount,
        partialCount,
        scheduledCount,
        restOpenCount,
      },
    };
  }, [
    viewYear,
    viewMonth,
    workoutsByDate,
    presetsById,
    state.weeklyPlan?.dailyStatusByDate,
  ]);

  const weekGroups = useMemo<WeekGroup[]>(() => {
    const rawWeeks: {
      startDay: number;
      endDay: number;
      days: MonthDayRow[];
    }[] = [];

    for (const row of allDays) {
      // Start a new Monday-start week on the first day of the month or every Monday
      if (rawWeeks.length === 0 || row.weekdayIndex === 1) {
        rawWeeks.push({
          startDay: row.dayOfMonth,
          endDay: row.dayOfMonth,
          days: [row],
        });
      } else {
        const current = rawWeeks[rawWeeks.length - 1];
        current.endDay = row.dayOfMonth;
        current.days.push(row);
      }
    }

    const matchesFilter = (row: MonthDayRow): boolean => {
      switch (filter) {
        case 'workouts':
          return row.hasWorkoutEntry;
        case 'completed':
          return row.hasWorkoutEntry && row.resolvedStatus === 'completed';
        case 'planned':
          return row.hasWorkoutEntry && row.resolvedStatus === 'not_completed';
        case 'all':
        default:
          return true;
      }
    };

    const groups: WeekGroup[] = [];
    for (const week of rawWeeks) {
      const visibleDays = week.days.filter(matchesFilter);
      if (visibleDays.length === 0) continue;
      groups.push({
        key: `${viewYear}-${viewMonth}-w-${week.startDay}`,
        label: formatWeekLabel(monthShort, week.startDay, week.endDay),
        workoutCount: week.days.filter((d) => d.hasWorkoutEntry).length,
        days: visibleDays,
      });
    }
    return groups;
  }, [allDays, filter, monthShort, viewYear, viewMonth]);

  const handleStepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1, 12, 0, 0, 0);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleJumpToday = () => {
    const parsedToday = parseIsoDateLocal(resolvedTodayIso);
    setViewYear(parsedToday.getFullYear());
    setViewMonth(parsedToday.getMonth());
    prevActiveMonthKeyRef.current = `${parsedToday.getFullYear()}-${parsedToday.getMonth()}`;
    onSelectDate(resolvedTodayIso);
  };

  const defaultAssignDateForViewedMonth = useMemo<IsoDate>(() => {
    const activeParsed = parseIsoDateLocal(activeDate);
    if (
      activeParsed.getFullYear() === viewYear &&
      activeParsed.getMonth() === viewMonth
    ) {
      return activeDate;
    }
    const todayParsed = parseIsoDateLocal(resolvedTodayIso);
    if (
      todayParsed.getFullYear() === viewYear &&
      todayParsed.getMonth() === viewMonth
    ) {
      return resolvedTodayIso;
    }
    return formatIsoDateLocal(new Date(viewYear, viewMonth, 1, 12, 0, 0, 0));
  }, [activeDate, resolvedTodayIso, viewYear, viewMonth]);

  return (
    <section
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-4 space-y-3"
      aria-label="Monthly Workout Agenda"
    >
      {/* Month Navigation Header */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => handleStepMonth(-1)}
            className="inline-flex min-h-[40px] min-w-[36px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition-colors hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-1 px-0.5">
            <CalendarDays
              className="h-3.5 w-3.5 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <h2 className="whitespace-nowrap text-[13px] font-semibold text-slate-100">
              {monthLabel}
            </h2>
          </div>

          <button
            type="button"
            aria-label="Next month"
            onClick={() => handleStepMonth(1)}
            className="inline-flex min-h-[40px] min-w-[36px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition-colors hover:bg-slate-800"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleJumpToday}
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
        >
          Today
        </button>
      </div>

      {/* Monthly Summary Strip */}
      <div
        className="grid grid-cols-4 gap-1.5"
        role="region"
        aria-label={`Monthly summary for ${monthLabel}`}
      >
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-2 text-center">
          <div className="text-sm font-bold tabular-nums text-emerald-300">
            {summary.doneCount}
          </div>
          <div className="text-[10px] font-medium leading-tight text-emerald-200/80">
            Done
          </div>
        </div>
        <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-1.5 py-2 text-center">
          <div className="text-sm font-bold tabular-nums text-amber-300">
            {summary.partialCount}
          </div>
          <div className="text-[10px] font-medium leading-tight text-amber-200/80">
            Partial
          </div>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-2 text-center">
          <div className="text-sm font-bold tabular-nums text-cyan-300">
            {summary.scheduledCount}
          </div>
          <div className="text-[10px] font-medium leading-tight text-cyan-200/80">
            Scheduled
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-1.5 py-2 text-center">
          <div className="text-sm font-bold tabular-nums text-slate-200">
            {summary.restOpenCount}
          </div>
          <div className="text-[10px] font-medium leading-tight text-slate-400">
            Rest / Open
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Filter monthly workout days"
      >
        {FILTER_OPTIONS.map((opt) => {
          const isActiveFilter = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isActiveFilter}
              onClick={() => setFilter(opt.id)}
              className={`inline-flex min-h-[40px] items-center justify-center rounded-xl border px-3 text-xs font-medium transition-colors ${
                isActiveFilter
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Agenda List Grouped by Week */}
      {weekGroups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/70 p-5 text-center space-y-3">
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-800/90 text-slate-400">
            <ListFilter className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-200">
              No matching days in {monthLabel}
            </p>
            <p className="text-xs text-slate-400">
              Try switching back to All Days or assign a workout preset to a day
              in this month.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              Show All Days
            </button>
            <button
              type="button"
              onClick={() => onOpenPresetPicker(defaultAssignDateForViewedMonth)}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Assign Workout
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {weekGroups.map((week) => (
            <div key={week.key} className="space-y-2">
              {/* Sticky-style Week Divider */}
              <div className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/90 px-2.5 py-1.5 backdrop-blur-sm">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                  {week.label}
                </span>
                <span className="text-[10px] font-medium text-slate-400">
                  {week.workoutCount === 0
                    ? 'Open week'
                    : `${week.workoutCount} ${
                        week.workoutCount === 1 ? 'workout' : 'workouts'
                      }`}
                </span>
              </div>

              {/* Day Rows */}
              <div className="space-y-2">
                {week.days.map((day) => {
                  const isToday = day.date === resolvedTodayIso;
                  const isActive = day.date === activeDate;
                  const session = day.session;

                  return (
                    <div
                      key={day.date}
                      className={`flex items-start gap-2.5 rounded-xl p-1.5 transition-colors ${
                        isActive ? 'bg-cyan-500/5' : ''
                      }`}
                    >
                      {/* Left Date Gutter */}
                      <button
                        type="button"
                        onClick={() => onSelectDate(day.date)}
                        aria-label={`Select date ${day.date}`}
                        aria-pressed={isActive}
                        className="flex w-12 min-h-[44px] shrink-0 flex-col items-center justify-start gap-0.5 rounded-xl py-1 text-center transition-colors hover:bg-slate-800/60"
                      >
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider ${
                            isToday
                              ? 'text-emerald-400'
                              : isActive
                                ? 'text-cyan-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {day.weekdayShort}
                        </span>
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm tabular-nums transition-all ${
                            isToday
                              ? 'bg-emerald-500 font-bold text-slate-950'
                              : isActive
                                ? 'bg-slate-800 font-semibold text-cyan-200'
                                : 'font-semibold text-slate-200'
                          } ${
                            isActive
                              ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-slate-950'
                              : ''
                          }`}
                        >
                          {day.dayOfMonth}
                        </span>
                      </button>

                      {/* Right Event Area */}
                      <div className="min-w-0 flex-1">
                        {session && day.resolvedStatus ? (
                          <div
                            className={`rounded-xl border border-slate-800 border-l-4 bg-slate-950/70 p-2.5 space-y-2 ${getAccentBarClass(
                              day.category,
                              session,
                            )}`}
                          >
                            {/* Clickable Event Card Body */}
                            <button
                              type="button"
                              onClick={() => onOpenDailyLog(day.date)}
                              className="block w-full text-left space-y-1.5 rounded-lg p-0.5 transition-colors hover:bg-slate-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-slate-100">
                                  {session.title}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    getStatusBadge(day.resolvedStatus).className
                                  }`}
                                >
                                  {getStatusBadge(day.resolvedStatus).label}
                                </span>
                              </div>

                              {/* Category & Focus Badges */}
                              {(day.category ||
                                day.focus ||
                                session.cardio.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {day.category && (
                                    <span
                                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${getCategoryBadgeClass(
                                        day.category,
                                      )}`}
                                    >
                                      {CATEGORY_LABEL_MAP.get(day.category) ??
                                        day.category}
                                    </span>
                                  )}
                                  {day.focus && (
                                    <span className="rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                      {FOCUS_LABEL_MAP.get(day.focus) ??
                                        day.focus}
                                    </span>
                                  )}
                                  {!day.category &&
                                    session.cardio.length > 0 && (
                                      <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                        {session.cardio[0]?.activityLabel?.trim() ||
                                          'Cardio'}
                                      </span>
                                    )}
                                </div>
                              )}

                              {/* Exercise & Cardio Summary */}
                              {(() => {
                                const { strengthText, cardioText } =
                                  buildSessionMetaSummary(session);
                                if (!strengthText && !cardioText) {
                                  return (
                                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                                      <Clock
                                        className="h-3.5 w-3.5 shrink-0 text-slate-500"
                                        aria-hidden="true"
                                      />
                                      <span className="truncate">
                                        {session.notes?.trim() ||
                                          'Active recovery / rest log'}
                                      </span>
                                    </div>
                                  );
                                }
                                return (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                                    {strengthText && (
                                      <span className="inline-flex items-center gap-1">
                                        <Dumbbell
                                          className="h-3.5 w-3.5 shrink-0 text-slate-500"
                                          aria-hidden="true"
                                        />
                                        <span>{strengthText}</span>
                                      </span>
                                    )}
                                    {cardioText && (
                                      <span className="inline-flex items-center gap-1">
                                        <Flame
                                          className="h-3.5 w-3.5 shrink-0 text-amber-400/80"
                                          aria-hidden="true"
                                        />
                                        <span>{cardioText}</span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </button>

                            {/* Compact Action Row */}
                            <div className="space-y-1.5 border-t border-slate-800/80 pt-2">
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  aria-label={`Open Log for ${day.date}`}
                                  onClick={() => onOpenDailyLog(day.date)}
                                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-500/40 hover:bg-slate-800"
                                >
                                  <PencilLine
                                    className="h-3.5 w-3.5 shrink-0 text-cyan-400"
                                    aria-hidden="true"
                                  />
                                  <span className="whitespace-nowrap">Open Log</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Change Preset for ${day.date}`}
                                  onClick={() => onOpenPresetPicker(day.date)}
                                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-emerald-500/40 hover:bg-slate-800"
                                >
                                  <RefreshCw
                                    className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                                    aria-hidden="true"
                                  />
                                  <span className="whitespace-nowrap">Change Preset</span>
                                </button>
                              </div>

                              <div
                                className="grid grid-cols-3 gap-1.5"
                                role="group"
                                aria-label={`Workout status for ${day.date}`}
                              >
                                <button
                                  type="button"
                                  aria-label={`Mark ${day.date} as Done`}
                                  aria-pressed={
                                    day.resolvedStatus === 'completed'
                                  }
                                  onClick={() =>
                                    void setDailyPlanStatus(
                                      day.date,
                                      'completed',
                                    )
                                  }
                                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-semibold transition-colors ${
                                    day.resolvedStatus === 'completed'
                                      ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                      : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-emerald-500/40'
                                  }`}
                                >
                                  <Check
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>Done</span>
                                </button>

                                <button
                                  type="button"
                                  aria-label={`Mark ${day.date} as Partial`}
                                  aria-pressed={day.resolvedStatus === 'partial'}
                                  onClick={() =>
                                    void setDailyPlanStatus(day.date, 'partial')
                                  }
                                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-semibold transition-colors ${
                                    day.resolvedStatus === 'partial'
                                      ? 'border-amber-400 bg-amber-400 text-slate-950'
                                      : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-amber-400/40'
                                  }`}
                                >
                                  <Minus
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>Partial</span>
                                </button>

                                <button
                                  type="button"
                                  aria-label={`Mark ${day.date} as Not Done`}
                                  aria-pressed={
                                    day.resolvedStatus === 'not_completed'
                                  }
                                  onClick={() =>
                                    void setDailyPlanStatus(
                                      day.date,
                                      'not_completed',
                                    )
                                  }
                                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-semibold transition-colors ${
                                    day.resolvedStatus === 'not_completed'
                                      ? 'border-slate-600 bg-slate-800 text-slate-100'
                                      : 'border-slate-800 bg-slate-900/90 text-slate-400 hover:border-rose-500/40'
                                  }`}
                                >
                                  <X
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>Not Done</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* Empty / Rest Day Row */
                          <div className="flex min-h-[44px] items-center justify-between gap-1.5 rounded-xl border border-slate-800/70 bg-slate-950/40 px-2.5 py-1.5">
                            <span className="whitespace-nowrap text-[11px] font-medium text-slate-400">
                              Open / Rest Day
                            </span>
                            <button
                              type="button"
                              aria-label={`Pick workout for ${day.date}`}
                              onClick={() => onOpenPresetPicker(day.date)}
                              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-700/90 bg-slate-900/90 px-2 text-[11px] font-semibold text-emerald-300 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/10"
                            >
                              <Plus
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Pick Workout</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
