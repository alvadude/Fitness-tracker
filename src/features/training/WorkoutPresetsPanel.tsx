import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Copy,
  Dumbbell,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import {
  EXERCISE_CATALOG_BY_ID,
  EXERCISE_CATALOG_GROUPS,
} from '../../domain/exerciseCatalog';
import type {
  IsoDate,
  WorkoutFocusSubtype,
  WorkoutPreset,
  WorkoutPresetCategory,
  WorkoutPresetExercise,
} from '../../domain/types';
import {
  WORKOUT_FOCUS_SUBTYPES,
  WORKOUT_PRESET_CATEGORIES,
  slugifyExerciseId,
} from '../../domain/workoutPresets';
import { useFitness } from '../../state/FitnessContext';

export interface WorkoutPresetsPanelProps {
  selectedDate: IsoDate;
  onAppliedPreset?: (date: IsoDate, preset: WorkoutPreset) => void;
}

type CategoryFilter = 'all' | WorkoutPresetCategory;
type FocusFilter = 'all' | WorkoutFocusSubtype;
type EquipmentType = WorkoutPresetExercise['equipment'];
type RestSecOption = WorkoutPresetExercise['defaultRestSec'];

interface DraftExercise {
  key: string;
  originalExerciseId: string;
  originalName: string;
  name: string;
  equipment: EquipmentType;
  sets: string;
  targetRepsMin: string;
  targetRepsMax: string;
  defaultRestSec: RestSecOption;
  notes: string;
}

const CATEGORY_PILL_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300',
  lower_body: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  accessories: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
};

const CATEGORY_ACTIVE_TAB_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-400/60 bg-cyan-500 text-slate-950',
  lower_body: 'border-emerald-400/60 bg-emerald-500 text-slate-950',
  accessories: 'border-violet-400/60 bg-violet-500 text-slate-950',
};

const CATEGORY_CARD_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-500/25',
  lower_body: 'border-emerald-500/25',
  accessories: 'border-violet-500/25',
};

const CATEGORY_ACCENT_BAR: Record<WorkoutPresetCategory, string> = {
  upper_body: 'bg-cyan-400',
  lower_body: 'bg-emerald-400',
  accessories: 'bg-violet-400',
};

const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  bodyweight: 'Bodyweight',
};

const REST_OPTIONS: readonly RestSecOption[] = [90, 120, 180];

function getCategoryLabel(category: WorkoutPresetCategory): string {
  return (
    WORKOUT_PRESET_CATEGORIES.find((c) => c.id === category)?.label ?? category
  );
}

function getFocusMeta(focus: WorkoutFocusSubtype) {
  return WORKOUT_FOCUS_SUBTYPES.find((f) => f.id === focus);
}

function formatRepRange(min: number, max: number): string {
  return min === max ? `${min}` : `${min}–${max}`;
}

function clampInt(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

export function WorkoutPresetsPanel({
  selectedDate,
  onAppliedPreset,
}: WorkoutPresetsPanelProps) {
  const {
    workoutPresets,
    saveWorkoutPreset,
    deleteWorkoutPreset,
    resetWorkoutPresets,
    applyPresetToDate,
  } = useFitness();

  // Filter state
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [focusFilter, setFocusFilter] = useState<FocusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Status / feedback / confirmations
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [busyPresetId, setBusyPresetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Customizer modal state
  const draftKeySeqRef = useRef(1);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingIsBuiltIn, setEditingIsBuiltIn] = useState<boolean>(false);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] =
    useState<WorkoutPresetCategory>('upper_body');
  const [draftFocus, setDraftFocus] =
    useState<WorkoutFocusSubtype>('muscle_building');
  const [draftDuration, setDraftDuration] = useState('40');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftExercises, setDraftExercises] = useState<DraftExercise[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const nextDraftKey = () => {
    draftKeySeqRef.current += 1;
    return `ex-draft-${draftKeySeqRef.current}`;
  };

  const makeEmptyDraftExercise = (): DraftExercise => ({
    key: nextDraftKey(),
    originalExerciseId: '',
    originalName: '',
    name: '',
    equipment: 'dumbbell',
    sets: '3',
    targetRepsMin: '8',
    targetRepsMax: '12',
    defaultRestSec: 90,
    notes: '',
  });

  const filteredPresets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return workoutPresets.filter((preset) => {
      if (categoryFilter !== 'all' && preset.category !== categoryFilter) {
        return false;
      }
      if (focusFilter !== 'all' && preset.focus !== focusFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      const catLabel = getCategoryLabel(preset.category).toLowerCase();
      const focusLabel = (getFocusMeta(preset.focus)?.label ?? '').toLowerCase();
      if (
        preset.name.toLowerCase().includes(query) ||
        (preset.description ?? '').toLowerCase().includes(query) ||
        catLabel.includes(query) ||
        focusLabel.includes(query)
      ) {
        return true;
      }
      return preset.exercises.some((ex) =>
        ex.name.toLowerCase().includes(query),
      );
    });
  }, [workoutPresets, categoryFilter, focusFilter, searchQuery]);

  const hasActiveFilters =
    categoryFilter !== 'all' ||
    focusFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const openCreateModal = () => {
    setEditingPresetId(null);
    setEditingIsBuiltIn(false);
    setDraftName('');
    setDraftCategory(
      categoryFilter === 'all' ? 'upper_body' : categoryFilter,
    );
    setDraftFocus(focusFilter === 'all' ? 'muscle_building' : focusFilter);
    setDraftDuration('40');
    setDraftDescription('');
    setDraftExercises([makeEmptyDraftExercise()]);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const openEditModal = (preset: WorkoutPreset) => {
    setEditingPresetId(preset.id);
    setEditingIsBuiltIn(Boolean(preset.isBuiltIn));
    setDraftName(preset.name);
    setDraftCategory(preset.category);
    setDraftFocus(preset.focus);
    setDraftDuration(String(preset.estimatedDurationMin));
    setDraftDescription(preset.description ?? '');
    setDraftExercises(
      preset.exercises.length > 0
        ? preset.exercises.map((ex) => ({
            key: nextDraftKey(),
            originalExerciseId: ex.exerciseId,
            originalName: ex.name,
            name: ex.name,
            equipment: ex.equipment,
            sets: String(ex.sets),
            targetRepsMin: String(ex.targetRepsMin),
            targetRepsMax: String(ex.targetRepsMax),
            defaultRestSec: ex.defaultRestSec,
            notes: ex.notes ?? '',
          }))
        : [makeEmptyDraftExercise()],
    );
    setFormError(null);
    setIsEditorOpen(true);
  };

  const closeEditorModal = () => {
    if (isSaving) return;
    setIsEditorOpen(false);
    setFormError(null);
  };

  const handleLoadForDate = async (preset: WorkoutPreset) => {
    setPanelError(null);
    setStatusMessage(null);
    setBusyPresetId(preset.id);
    try {
      await applyPresetToDate(selectedDate, preset.id);
      setStatusMessage(`Loaded "${preset.name}" for ${selectedDate}.`);
      onAppliedPreset?.(selectedDate, preset);
    } catch (err: unknown) {
      setPanelError(
        err instanceof Error
          ? err.message
          : 'Failed to apply workout preset.',
      );
    } finally {
      setBusyPresetId(null);
    }
  };

  const handleDuplicate = async (preset: WorkoutPreset) => {
    setPanelError(null);
    setStatusMessage(null);
    setBusyPresetId(preset.id);
    try {
      const copy = await saveWorkoutPreset({
        name: `${preset.name} (Copy)`,
        category: preset.category,
        focus: preset.focus,
        description: preset.description,
        estimatedDurationMin: preset.estimatedDurationMin,
        exercises: preset.exercises.map((ex) => ({ ...ex })),
        isBuiltIn: false,
      });
      setStatusMessage(`Duplicated preset as "${copy.name}".`);
    } catch (err: unknown) {
      setPanelError(
        err instanceof Error ? err.message : 'Failed to duplicate preset.',
      );
    } finally {
      setBusyPresetId(null);
    }
  };

  const handleConfirmDelete = async (preset: WorkoutPreset) => {
    setPanelError(null);
    setStatusMessage(null);
    setBusyPresetId(preset.id);
    try {
      await deleteWorkoutPreset(preset.id);
      setConfirmDeleteId(null);
      setStatusMessage(`Deleted preset "${preset.name}".`);
    } catch (err: unknown) {
      setPanelError(
        err instanceof Error ? err.message : 'Failed to delete preset.',
      );
    } finally {
      setBusyPresetId(null);
    }
  };

  const handleConfirmResetDefaults = async () => {
    setPanelError(null);
    setStatusMessage(null);
    setIsResetting(true);
    try {
      await resetWorkoutPresets();
      setConfirmReset(false);
      setStatusMessage('Restored built-in workout presets.');
    } catch (err: unknown) {
      setPanelError(
        err instanceof Error
          ? err.message
          : 'Failed to restore default presets.',
      );
    } finally {
      setIsResetting(false);
    }
  };

  const updateDraftExercise = (
    key: string,
    patch: Partial<Omit<DraftExercise, 'key'>>,
  ) => {
    setDraftExercises((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const moveDraftExercise = (index: number, direction: -1 | 1) => {
    setDraftExercises((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(targetIndex, 0, item);
      return next;
    });
  };

  const removeDraftExercise = (key: string) => {
    setDraftExercises((prev) => prev.filter((row) => row.key !== key));
  };

  const handleSaveEditor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setFormError('Please enter a preset name.');
      return;
    }

    const validExercises: WorkoutPresetExercise[] = [];
    for (const row of draftExercises) {
      const exName = row.name.trim();
      if (!exName) {
        continue;
      }
      const sets = clampInt(row.sets, 3, 1, 10);
      const minReps = clampInt(row.targetRepsMin, 8, 1, 100);
      const maxReps = Math.max(
        minReps,
        clampInt(row.targetRepsMax, Math.max(minReps, 12), 1, 100),
      );
      const restSec: RestSecOption = REST_OPTIONS.includes(row.defaultRestSec)
        ? row.defaultRestSec
        : 90;
      const nameChanged =
        !row.originalExerciseId.trim() ||
        row.originalName.trim().toLowerCase() !== exName.toLowerCase();
      const exerciseId = nameChanged
        ? slugifyExerciseId(exName)
        : row.originalExerciseId.trim();

      validExercises.push({
        exerciseId,
        name: exName,
        equipment: row.equipment,
        sets,
        targetRepsMin: minReps,
        targetRepsMax: maxReps,
        defaultRestSec: restSec,
        ...(row.notes.trim() ? { notes: row.notes.trim() } : {}),
      });
    }

    if (validExercises.length === 0) {
      setFormError('Add at least one exercise with a name before saving.');
      return;
    }

    const estimatedDurationMin = clampInt(draftDuration, 40, 5, 240);
    const trimmedDescription = draftDescription.trim();

    setIsSaving(true);
    setPanelError(null);
    try {
      const saved = await saveWorkoutPreset({
        ...(editingPresetId ? { id: editingPresetId } : {}),
        name: trimmedName,
        category: draftCategory,
        focus: draftFocus,
        ...(trimmedDescription ? { description: trimmedDescription } : {}),
        estimatedDurationMin,
        exercises: validExercises,
        isBuiltIn: editingPresetId ? editingIsBuiltIn : false,
      });
      setIsEditorOpen(false);
      setStatusMessage(
        editingPresetId
          ? `Updated preset "${saved.name}".`
          : `Created preset "${saved.name}".`,
      );
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save workout preset.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Top Actions */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">
                Workout Presets
              </h2>
              <span
                className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-200"
                aria-label={`${workoutPresets.length} presets`}
              >
                {workoutPresets.length}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Browse 3 workout types across 5 training focuses, customize any
              split, or load directly into {selectedDate}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              + New Preset
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Defaults</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-amber-200">
                  Restore built-in defaults?
                </span>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleConfirmResetDefaults()}
                  className="inline-flex min-h-[32px] items-center rounded-lg bg-amber-400 px-2.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                >
                  {isResetting ? 'Restoring...' : 'Confirm Reset'}
                </button>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => setConfirmReset(false)}
                  className="inline-flex min-h-[32px] items-center rounded-lg border border-slate-700 bg-slate-900 px-2 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Status / Error Banners */}
        {statusMessage && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <span>{statusMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              aria-label="Dismiss status message"
              className="rounded-lg p-1 text-emerald-300/80 hover:bg-emerald-500/20 hover:text-emerald-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {panelError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            <span>{panelError}</span>
            <button
              type="button"
              onClick={() => setPanelError(null)}
              aria-label="Dismiss error message"
              className="rounded-lg p-1 text-rose-300/80 hover:bg-rose-500/20 hover:text-rose-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* 3-Type x 5-Focus Filter Bar */}
        <div className="space-y-3 pt-1">
          {/* Workout Type segmented pills */}
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
            role="group"
            aria-label="Filter presets by workout type"
          >
            <button
              type="button"
              aria-pressed={categoryFilter === 'all'}
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                categoryFilter === 'all'
                  ? 'border-slate-200 bg-slate-100 text-slate-950'
                  : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
              }`}
            >
              All
            </button>
            {WORKOUT_PRESET_CATEGORIES.map((cat) => {
              const active = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    active
                      ? CATEGORY_ACTIVE_TAB_STYLES[cat.id]
                      : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Focus Subtype chips */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>Training focus</span>
              <span className="inline-flex items-center gap-1 text-amber-300/90">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Suggested focuses highlighted
              </span>
            </div>
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Filter presets by focus subtype"
            >
              <button
                type="button"
                aria-pressed={focusFilter === 'all'}
                onClick={() => setFocusFilter('all')}
                className={`inline-flex min-h-[34px] items-center rounded-full border px-3 text-xs font-medium transition-colors ${
                  focusFilter === 'all'
                    ? 'border-slate-200 bg-slate-100 text-slate-950'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                }`}
              >
                All Focuses
              </button>
              {WORKOUT_FOCUS_SUBTYPES.map((subtype) => {
                const active = focusFilter === subtype.id;
                return (
                  <button
                    key={subtype.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFocusFilter(subtype.id)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                      active
                        ? subtype.isSuggested
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-cyan-400 bg-cyan-400 text-slate-950'
                        : subtype.isSuggested
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                    }`}
                  >
                    {subtype.isSuggested && (
                      <Sparkles
                        className={`h-3 w-3 ${active ? 'text-slate-950' : 'text-amber-300'}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{subtype.label}</span>
                    {subtype.isSuggested && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                          active
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        Suggested
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by preset name, focus, or exercise..."
              aria-label="Filter presets"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter search"
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between px-1 text-xs text-slate-400">
        <span>
          Showing {filteredPresets.length} of {workoutPresets.length} presets
        </span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setFocusFilter('all');
              setSearchQuery('');
            }}
            className="font-medium text-cyan-400 hover:text-cyan-300"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Preset Cards Grid/List */}
      {filteredPresets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/60 px-6 py-10 text-center">
          <Dumbbell
            className="mx-auto mb-2.5 h-7 w-7 text-slate-600"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-slate-200">
            No workout presets found
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Adjust your filters or create a custom preset tailored to your split.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('all');
                  setFocusFilter('all');
                  setSearchQuery('');
                }}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Clear filters
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[38px] items-center rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              + New Preset
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPresets.map((preset) => {
            const focusMeta = getFocusMeta(preset.focus);
            const isBusy = busyPresetId === preset.id;
            const isConfirmingDelete = confirmDeleteId === preset.id;

            return (
              <article
                key={preset.id}
                className={`overflow-hidden rounded-2xl border bg-slate-900/85 shadow-sm ${CATEGORY_CARD_STYLES[preset.category]}`}
              >
                <div
                  className={`h-1 w-full ${CATEGORY_ACCENT_BAR[preset.category]}`}
                  aria-hidden="true"
                />
                <div className="p-4 space-y-3">
                  {/* Card Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">
                          {preset.name}
                        </h3>
                        {!preset.isBuiltIn && (
                          <span className="rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300">
                            Custom
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${CATEGORY_PILL_STYLES[preset.category]}`}
                        >
                          {getCategoryLabel(preset.category)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            focusMeta?.isSuggested
                              ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                              : 'border-slate-700 bg-slate-800/80 text-slate-200'
                          }`}
                        >
                          {focusMeta?.isSuggested && (
                            <Sparkles
                              className="h-3 w-3 text-amber-300"
                              aria-hidden="true"
                            />
                          )}
                          {focusMeta?.label ?? preset.focus}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[11px] text-slate-300">
                          <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          ~{preset.estimatedDurationMin} min
                        </span>
                      </div>
                    </div>
                  </div>

                  {preset.description && (
                    <p className="text-xs leading-relaxed text-slate-400">
                      {preset.description}
                    </p>
                  )}

                  {/* Exercise Breakdown */}
                  {preset.exercises.length > 0 && (
                    <ul className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/90 bg-slate-950/60">
                      {preset.exercises.map((ex, idx) => (
                        <li
                          key={`${preset.id}-${ex.exerciseId}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-200">
                                {ex.name}
                              </span>
                              <span className="rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[10px] capitalize text-slate-400">
                                {EQUIPMENT_LABELS[ex.equipment]}
                              </span>
                            </div>
                            {ex.notes && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {ex.notes}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-300">
                            <span className="font-semibold tabular-nums text-slate-200">
                              {ex.sets}×
                              {formatRepRange(
                                ex.targetRepsMin,
                                ex.targetRepsMax,
                              )}{' '}
                              reps
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="tabular-nums text-slate-400">
                              {ex.defaultRestSec}s rest
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleLoadForDate(preset)}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50 sm:flex-none"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Load for {selectedDate}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(preset)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDuplicate(preset)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Duplicate</span>
                    </button>

                    {!isConfirmingDelete ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(preset.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-2.5 py-1">
                        <span className="text-[11px] font-medium text-rose-200">
                          Delete?
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleConfirmDelete(preset)}
                          className="inline-flex min-h-[30px] items-center rounded-lg bg-rose-500 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-[30px] items-center rounded-lg border border-slate-700 bg-slate-900 px-2 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Preset Customizer Modal (Create & Edit) */}
      <Modal
        isOpen={isEditorOpen}
        onClose={closeEditorModal}
        title={editingPresetId ? 'Edit Workout Preset' : 'New Workout Preset'}
      >
        <form onSubmit={(e) => void handleSaveEditor(e)} noValidate className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
            >
              {formError}
            </div>
          )}

          {/* Preset Name */}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">
              Preset Name <span className="text-rose-400">*</span>
            </span>
            <input
              type="text"
              required
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="e.g. Upper Push Hypertrophy"
              aria-label="Preset name"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          {/* Workout Type & Focus Subtype */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">
                Workout Type
              </span>
              <select
                value={draftCategory}
                onChange={(e) =>
                  setDraftCategory(e.target.value as WorkoutPresetCategory)
                }
                aria-label="Preset type"
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {WORKOUT_PRESET_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">
                Focus Subtype
              </span>
              <select
                value={draftFocus}
                onChange={(e) =>
                  setDraftFocus(e.target.value as WorkoutFocusSubtype)
                }
                aria-label="Preset focus subtype"
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {WORKOUT_FOCUS_SUBTYPES.map((subtype) => (
                  <option key={subtype.id} value={subtype.id}>
                    {subtype.label}
                    {subtype.isSuggested ? ' ★' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Estimated Duration */}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">
              Estimated Duration (min)
            </span>
            <input
              type="number"
              min={5}
              max={240}
              value={draftDuration}
              onChange={(e) => setDraftDuration(e.target.value)}
              aria-label="Estimated duration (min)"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          {/* Description */}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">
              Description
            </span>
            <textarea
              rows={2}
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Short summary of goals, tempo, or split focus..."
              aria-label="Preset description"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          {/* Exercises Editor */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Exercises ({draftExercises.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraftExercises((prev) => [
                    ...prev,
                    makeEmptyDraftExercise(),
                  ])
                }
                className="inline-flex min-h-[34px] items-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/25"
              >
                + Add Exercise
              </button>
            </div>

            {draftExercises.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 px-3 py-4 text-center text-xs text-slate-500">
                No exercises yet. Click "+ Add Exercise" to add one.
              </p>
            ) : (
              <div className="space-y-2.5">
                {draftExercises.map((row, idx) => (
                  <div
                    key={row.key}
                    className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-400">
                        Exercise #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveDraftExercise(idx, -1)}
                          aria-label={`Move exercise ${idx + 1} up`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftExercises.length - 1}
                          onClick={() => moveDraftExercise(idx, 1)}
                          aria-label={`Move exercise ${idx + 1} down`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                        >
                          <ArrowDown
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeDraftExercise(row.key)}
                          aria-label={`Remove exercise ${idx + 1}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <select
                      aria-label={`Quick-pick exercise ${idx + 1} by body part`}
                      value=""
                      onChange={(e) => {
                        const picked = EXERCISE_CATALOG_BY_ID.get(
                          e.target.value,
                        );
                        if (!picked) return;
                        updateDraftExercise(row.key, {
                          originalExerciseId: picked.exerciseId,
                          originalName: picked.name,
                          name: picked.name,
                          equipment: picked.equipment,
                          sets: String(picked.defaultSets),
                          targetRepsMin: String(picked.targetRepsMin),
                          targetRepsMax: String(picked.targetRepsMax),
                          defaultRestSec: picked.defaultRestSec,
                        });
                      }}
                      className="min-h-[36px] w-full rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1 text-[11px] text-slate-300 focus:border-cyan-500 focus:outline-none"
                    >
                      <option value="">
                        — Quick-pick by body part (optional) —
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

                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        updateDraftExercise(row.key, { name: e.target.value })
                      }
                      placeholder="Exercise name (e.g. Barbell Bench Press)"
                      aria-label={`Exercise ${idx + 1} name`}
                      className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-400">
                          Equipment
                        </span>
                        <select
                          value={row.equipment}
                          onChange={(e) =>
                            updateDraftExercise(row.key, {
                              equipment: e.target.value as EquipmentType,
                            })
                          }
                          aria-label={`Exercise ${idx + 1} equipment`}
                          className="min-h-[36px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        >
                          <option value="barbell">Barbell</option>
                          <option value="dumbbell">Dumbbell</option>
                          <option value="bodyweight">Bodyweight</option>
                        </select>
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-400">Rest</span>
                        <select
                          value={row.defaultRestSec}
                          onChange={(e) =>
                            updateDraftExercise(row.key, {
                              defaultRestSec: Number(
                                e.target.value,
                              ) as RestSecOption,
                            })
                          }
                          aria-label={`Exercise ${idx + 1} rest`}
                          className="min-h-[36px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        >
                          <option value={90}>90s</option>
                          <option value={120}>120s</option>
                          <option value={180}>180s</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-400">
                          Sets (1–10)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={row.sets}
                          onChange={(e) =>
                            updateDraftExercise(row.key, {
                              sets: e.target.value,
                            })
                          }
                          aria-label={`Exercise ${idx + 1} sets`}
                          className="min-h-[36px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-400">
                          Min Reps
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={row.targetRepsMin}
                          onChange={(e) =>
                            updateDraftExercise(row.key, {
                              targetRepsMin: e.target.value,
                            })
                          }
                          aria-label={`Exercise ${idx + 1} min reps`}
                          className="min-h-[36px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-400">
                          Max Reps
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={row.targetRepsMax}
                          onChange={(e) =>
                            updateDraftExercise(row.key, {
                              targetRepsMax: e.target.value,
                            })
                          }
                          aria-label={`Exercise ${idx + 1} max reps`}
                          className="min-h-[36px] w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </label>
                    </div>

                    <input
                      type="text"
                      value={row.notes}
                      onChange={(e) =>
                        updateDraftExercise(row.key, { notes: e.target.value })
                      }
                      placeholder="Optional cue or notes (e.g. 2-sec eccentric)"
                      aria-label={`Exercise ${idx + 1} notes`}
                      className="min-h-[34px] w-full rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              disabled={isSaving}
              onClick={closeEditorModal}
              className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-[42px] items-center rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Preset'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
