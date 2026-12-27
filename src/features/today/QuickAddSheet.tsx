import { AlertTriangle, Coffee, Plus, Scale, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import {
  DEFAULT_MEASURABLE_FOODS,
  MEASURABLE_FOOD_CATEGORIES,
  calculateMacrosForWeight,
  formatAmountLabel,
  formatMeasuredFoodMealName,
  presetToMeasurableFoodItem,
  type MeasurableFoodCategory,
  type MeasurableFoodItem,
} from '../../domain/measurableFoods';
import { shouldWarnCaffeine } from '../../domain/nutrition';
import type {
  FoodMeasurementUnit,
  FoodPreset,
  IsoDate,
  MealEntry,
} from '../../domain/types';
import { useFitness } from '../../state/FitnessContext';

export interface QuickAddSheetProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: IsoDate;
  initialMode?: 'presets' | 'measurable' | 'manual' | 'edit';
  editingMeal?: MealEntry | null;
  defaultTime?: string;
}

type PendingCaffeineAction =
  | {
      kind: 'preset';
      preset: FoodPreset;
      variant: 'caffeinated' | 'caffeine-free';
    }
  | {
      kind: 'manual';
      mealData: Omit<MealEntry, 'id' | 'createdAt'>;
      isEdit: boolean;
    };

function getCurrentHHmm(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatCutoffLabel(cutoffHour: number): string {
  if (cutoffHour === 18) return '6:00 PM';
  const suffix = cutoffHour >= 12 ? 'PM' : 'AM';
  const hour12 = cutoffHour % 12 === 0 ? 12 : cutoffHour % 12;
  return `${hour12}:00 ${suffix}`;
}

export function QuickAddSheet({
  isOpen,
  onClose,
  selectedDate,
  initialMode = 'presets',
  editingMeal = null,
  defaultTime,
}: QuickAddSheetProps) {
  const { state, addMeal, updateMeal, addPreset, deletePreset } = useFitness();

  const isEditMode = initialMode === 'edit' && editingMeal !== null;
  const [activeMode, setActiveMode] = useState<
    'presets' | 'measurable' | 'manual'
  >(
    initialMode === 'manual' || isEditMode
      ? 'manual'
      : initialMode === 'measurable'
        ? 'measurable'
        : 'presets',
  );
  const [time, setTime] = useState<string>(
    editingMeal?.time ?? defaultTime ?? getCurrentHHmm(),
  );
  const [variantByPresetId, setVariantByPresetId] = useState<
    Record<string, 'caffeinated' | 'caffeine-free'>
  >({});

  // Manual / edit form fields
  const [name, setName] = useState('');
  const [calories, setCalories] = useState('');
  const [proteinG, setProteinG] = useState('');
  const [carbsG, setCarbsG] = useState('');
  const [fatG, setFatG] = useState('');
  const [isCaffeinated, setIsCaffeinated] = useState(false);
  const [notes, setNotes] = useState('');
  const [saveAsPreset, setSaveAsPreset] = useState(false);
  const [servingLabel, setServingLabel] = useState('1 serving');

  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingCaffeine, setPendingCaffeine] =
    useState<PendingCaffeineAction | null>(null);
  const [showNewPresetForm, setShowNewPresetForm] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetCalories, setNewPresetCalories] = useState('');
  const [newPresetProtein, setNewPresetProtein] = useState('');
  const [newPresetCarbs, setNewPresetCarbs] = useState('');
  const [newPresetFat, setNewPresetFat] = useState('');
  const [newPresetServing, setNewPresetServing] = useState('1 serving');
  const [comboName, setComboName] = useState('');
  const [showComboForm, setShowComboForm] = useState(false);
  const [presetQuery, setPresetQuery] = useState('');
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<
    'all' | 'protein' | 'carb' | 'drink' | 'custom'
  >('all');

  // Measurable (By Weight) state
  const [measurableQuery, setMeasurableQuery] = useState('');
  const [measurableCategory, setMeasurableCategory] = useState<
    'all' | MeasurableFoodCategory
  >('all');
  const [selectedMeasurableId, setSelectedMeasurableId] = useState<string>(
    DEFAULT_MEASURABLE_FOODS[0]?.id ?? '',
  );
  const [weightInput, setWeightInput] = useState<string>(
    String(DEFAULT_MEASURABLE_FOODS[0]?.defaultAmount ?? 100),
  );
  const [showNewMeasurableForm, setShowNewMeasurableForm] = useState(false);
  const [newMeasName, setNewMeasName] = useState('');
  const [newMeasUnit, setNewMeasUnit] = useState<FoodMeasurementUnit>('g');
  const [newMeasRefAmount, setNewMeasRefAmount] = useState('100');
  const [newMeasCalories, setNewMeasCalories] = useState('');
  const [newMeasProtein, setNewMeasProtein] = useState('');
  const [newMeasCarbs, setNewMeasCarbs] = useState('');
  const [newMeasFat, setNewMeasFat] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setPendingCaffeine(null);
    setIsSaving(false);
    setShowNewPresetForm(false);
    setNewPresetName('');
    setNewPresetCalories('');
    setNewPresetProtein('');
    setNewPresetCarbs('');
    setNewPresetFat('');
    setNewPresetServing('1 serving');
    setComboName('');
    setShowComboForm(false);
    setPresetQuery('');
    setPresetCategoryFilter('all');
    setMeasurableQuery('');
    setMeasurableCategory('all');
    setSelectedMeasurableId(DEFAULT_MEASURABLE_FOODS[0]?.id ?? '');
    setWeightInput(String(DEFAULT_MEASURABLE_FOODS[0]?.defaultAmount ?? 100));
    setShowNewMeasurableForm(false);
    setNewMeasName('');
    setNewMeasUnit('g');
    setNewMeasRefAmount('100');
    setNewMeasCalories('');
    setNewMeasProtein('');
    setNewMeasCarbs('');
    setNewMeasFat('');

    if (initialMode === 'edit' && editingMeal) {
      setActiveMode('manual');
      setTime(editingMeal.time);
      setName(editingMeal.name);
      setCalories(String(editingMeal.calories));
      setProteinG(String(editingMeal.proteinG));
      setCarbsG(String(editingMeal.carbsG));
      setFatG(String(editingMeal.fatG));
      setIsCaffeinated(editingMeal.isCaffeinated);
      setNotes(editingMeal.notes ?? '');
      setSaveAsPreset(false);
      setServingLabel('1 serving');
    } else {
      setActiveMode(
        initialMode === 'manual'
          ? 'manual'
          : initialMode === 'measurable'
            ? 'measurable'
            : 'presets',
      );
      setTime(defaultTime ?? getCurrentHHmm());
      setName('');
      setCalories('');
      setProteinG('');
      setCarbsG('');
      setFatG('');
      setIsCaffeinated(false);
      setNotes('');
      setSaveAsPreset(false);
      setServingLabel('1 serving');
    }
  }, [isOpen, initialMode, editingMeal, defaultTime]);

  const allMeasurableFoods = useMemo<MeasurableFoodItem[]>(() => {
    const customMeasurable = state.presets
      .map(presetToMeasurableFoodItem)
      .filter((item): item is MeasurableFoodItem => item !== null);
    return [...customMeasurable, ...DEFAULT_MEASURABLE_FOODS];
  }, [state.presets]);

  const filteredMeasurableFoods = useMemo(() => {
    const q = measurableQuery.trim().toLowerCase();
    return allMeasurableFoods.filter((food) => {
      if (
        measurableCategory !== 'all' &&
        food.category !== measurableCategory
      ) {
        return false;
      }
      if (!q) return true;
      return food.name.toLowerCase().includes(q);
    });
  }, [allMeasurableFoods, measurableCategory, measurableQuery]);

  const selectedMeasurableFood = useMemo<MeasurableFoodItem | null>(() => {
    return (
      allMeasurableFoods.find((f) => f.id === selectedMeasurableId) ??
      filteredMeasurableFoods[0] ??
      allMeasurableFoods[0] ??
      null
    );
  }, [allMeasurableFoods, filteredMeasurableFoods, selectedMeasurableId]);

  const parsedWeightAmount = Number(weightInput);
  const validWeightAmount =
    Number.isFinite(parsedWeightAmount) && parsedWeightAmount > 0
      ? parsedWeightAmount
      : 0;

  const calculatedMeasuredMacros = useMemo(() => {
    if (!selectedMeasurableFood || validWeightAmount <= 0) {
      return { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
    }
    return calculateMacrosForWeight(selectedMeasurableFood, validWeightAmount);
  }, [selectedMeasurableFood, validWeightAmount]);

  const cutoffHour = state.profile.caffeineCutoffHour;
  const cutoffLabel = formatCutoffLabel(cutoffHour);

  function getPresetVariant(
    preset: FoodPreset,
  ): 'caffeinated' | 'caffeine-free' {
    return variantByPresetId[preset.id] ?? 'caffeinated';
  }

  const resolvedEffectiveTime = /^\d{2}:\d{2}$/.test(time)
    ? time
    : getCurrentHHmm();
  const hasCaffeinatedWheySelected = state.presets.some(
    (p) => p.supportsCaffeineToggle && getPresetVariant(p) === 'caffeinated',
  );
  const showProactiveCaffeineWarning =
    activeMode === 'presets' &&
    !isEditMode &&
    !pendingCaffeine &&
    hasCaffeinatedWheySelected &&
    shouldWarnCaffeine(resolvedEffectiveTime, true, cutoffHour);

  function handleProactiveSwitchToCaffeineFree() {
    setVariantByPresetId((prev) => {
      const next = { ...prev };
      for (const preset of state.presets) {
        if (preset.supportsCaffeineToggle) {
          next[preset.id] = 'caffeine-free';
        }
      }
      return next;
    });
  }

  async function handleCreateCustomPreset(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = newPresetName.trim();
    if (!trimmed) {
      setFormError('Preset name is required.');
      return;
    }
    const kcal = Number(newPresetCalories === '' ? '0' : newPresetCalories);
    const p = Number(newPresetProtein === '' ? '0' : newPresetProtein);
    const c = Number(newPresetCarbs === '' ? '0' : newPresetCarbs);
    const f = Number(newPresetFat === '' ? '0' : newPresetFat);
    if (![kcal, p, c, f].every((n) => Number.isFinite(n) && n >= 0)) {
      setFormError('Preset macros must be valid non-negative numbers.');
      return;
    }
    setIsSaving(true);
    try {
      await addPreset({
        name: trimmed,
        servingLabel: newPresetServing.trim() || '1 serving',
        calories: Math.round(kcal),
        proteinG: Math.round(p * 10) / 10,
        carbsG: Math.round(c * 10) / 10,
        fatG: Math.round(f * 10) / 10,
        isCaffeinated: false,
        category: 'custom',
      });
      setShowNewPresetForm(false);
      setNewPresetName('');
      setNewPresetCalories('');
      setNewPresetProtein('');
      setNewPresetCarbs('');
      setNewPresetFat('');
      setNewPresetServing('1 serving');
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save custom preset.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function commitPresetMeal(
    preset: FoodPreset,
    variant: 'caffeinated' | 'caffeine-free',
  ) {
    setIsSaving(true);
    setFormError(null);
    try {
      const effectiveCaffeinated = preset.supportsCaffeineToggle
        ? variant === 'caffeinated'
        : preset.isCaffeinated;

      const effectiveName =
        preset.supportsCaffeineToggle && variant === 'caffeine-free'
          ? (preset.caffeineFreeAlternativeName ??
            `${preset.name} (Caffeine-Free)`)
          : preset.supportsCaffeineToggle && preset.caffeinatedVariantLabel
            ? `${preset.name} — ${preset.caffeinatedVariantLabel}`
            : preset.name;

      const effectiveTime = /^\d{2}:\d{2}$/.test(time) ? time : getCurrentHHmm();

      await addMeal({
        date: selectedDate,
        time: effectiveTime,
        name: effectiveName,
        calories: preset.calories,
        proteinG: preset.proteinG,
        carbsG: preset.carbsG,
        fatG: preset.fatG,
        source: 'preset',
        isCaffeinated: effectiveCaffeinated,
        caffeineVariant: preset.supportsCaffeineToggle
          ? variant
          : effectiveCaffeinated
            ? 'caffeinated'
            : undefined,
      });
      onClose();
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to log preset meal.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePresetAddClick(preset: FoodPreset) {
    const variant = getPresetVariant(preset);
    const effectiveCaffeinated = preset.supportsCaffeineToggle
      ? variant === 'caffeinated'
      : preset.isCaffeinated;
    const effectiveTime = /^\d{2}:\d{2}$/.test(time) ? time : getCurrentHHmm();

    if (shouldWarnCaffeine(effectiveTime, effectiveCaffeinated, cutoffHour)) {
      setPendingCaffeine({ kind: 'preset', preset, variant });
      return;
    }

    await commitPresetMeal(preset, variant);
  }

  async function commitManualMeal(
    mealData: Omit<MealEntry, 'id' | 'createdAt'>,
    isEdit: boolean,
  ) {
    setIsSaving(true);
    setFormError(null);
    try {
      if (isEdit && editingMeal) {
        await updateMeal({
          ...editingMeal,
          ...mealData,
        });
      } else {
        await addMeal(mealData);
        if (saveAsPreset) {
          await addPreset({
            name: mealData.name,
            servingLabel: servingLabel.trim() || '1 serving',
            calories: mealData.calories,
            proteinG: mealData.proteinG,
            carbsG: mealData.carbsG,
            fatG: mealData.fatG,
            isCaffeinated: mealData.isCaffeinated,
            category: 'custom',
          });
        }
      }
      onClose();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save meal.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Meal name is required.');
      return;
    }

    const kcalNum = Number(calories === '' ? '0' : calories);
    const pNum = Number(proteinG === '' ? '0' : proteinG);
    const cNum = Number(carbsG === '' ? '0' : carbsG);
    const fNum = Number(fatG === '' ? '0' : fatG);

    if (
      ![kcalNum, pNum, cNum, fNum].every((n) => Number.isFinite(n) && n >= 0)
    ) {
      setFormError('Calories and macros must be valid non-negative numbers.');
      return;
    }

    const validTime = /^\d{2}:\d{2}$/.test(time) ? time : getCurrentHHmm();

    const mealData: Omit<MealEntry, 'id' | 'createdAt'> = {
      date: editingMeal?.date ?? selectedDate,
      time: validTime,
      name: trimmedName,
      calories: Math.round(kcalNum),
      proteinG: Math.round(pNum * 10) / 10,
      carbsG: Math.round(cNum * 10) / 10,
      fatG: Math.round(fNum * 10) / 10,
      source: editingMeal?.source ?? 'manual',
      isCaffeinated,
      caffeineVariant: isCaffeinated
        ? 'caffeinated'
        : editingMeal?.caffeineVariant === 'caffeine-free'
          ? 'caffeine-free'
          : undefined,
      notes: notes.trim() || undefined,
      aiItems: editingMeal?.aiItems,
    };

    if (shouldWarnCaffeine(validTime, isCaffeinated, cutoffHour)) {
      setPendingCaffeine({
        kind: 'manual',
        mealData,
        isEdit: isEditMode,
      });
      return;
    }

    await commitManualMeal(mealData, isEditMode);
  }

  async function handleSwitchToCaffeineFree() {
    if (!pendingCaffeine) return;
    const action = pendingCaffeine;
    setPendingCaffeine(null);
    if (action.kind === 'preset') {
      await commitPresetMeal(action.preset, 'caffeine-free');
    } else {
      await commitManualMeal(
        {
          ...action.mealData,
          isCaffeinated: false,
          caffeineVariant: 'caffeine-free',
        },
        action.isEdit,
      );
    }
  }

  async function handleLogCaffeineAnyway() {
    if (!pendingCaffeine) return;
    const action = pendingCaffeine;
    setPendingCaffeine(null);
    if (action.kind === 'preset') {
      await commitPresetMeal(action.preset, action.variant);
    } else {
      await commitManualMeal(action.mealData, action.isEdit);
    }
  }

  function handleSelectMeasurableFood(food: MeasurableFoodItem) {
    setSelectedMeasurableId(food.id);
    setWeightInput(String(food.defaultAmount));
    setFormError(null);
  }

  async function handleLogMeasuredFood(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!selectedMeasurableFood) {
      setFormError('Select a food first.');
      return;
    }
    if (validWeightAmount <= 0) {
      setFormError(`Enter a valid weight greater than 0 ${selectedMeasurableFood.unit}.`);
      return;
    }

    const validTime = /^\d{2}:\d{2}$/.test(time) ? time : getCurrentHHmm();
    const mealData: Omit<MealEntry, 'id' | 'createdAt'> = {
      date: selectedDate,
      time: validTime,
      name: formatMeasuredFoodMealName(
        selectedMeasurableFood.name,
        validWeightAmount,
        selectedMeasurableFood.unit,
      ),
      calories: calculatedMeasuredMacros.calories,
      proteinG: calculatedMeasuredMacros.proteinG,
      carbsG: calculatedMeasuredMacros.carbsG,
      fatG: calculatedMeasuredMacros.fatG,
      source: 'preset',
      isCaffeinated: Boolean(selectedMeasurableFood.isCaffeinated),
      caffeineVariant: selectedMeasurableFood.isCaffeinated
        ? 'caffeinated'
        : undefined,
      notes: `Measured: ${formatAmountLabel(validWeightAmount, selectedMeasurableFood.unit)} (ref ${selectedMeasurableFood.referenceAmount}${selectedMeasurableFood.unit})`,
    };

    if (
      shouldWarnCaffeine(
        validTime,
        Boolean(selectedMeasurableFood.isCaffeinated),
        cutoffHour,
      )
    ) {
      setPendingCaffeine({ kind: 'manual', mealData, isEdit: false });
      return;
    }

    await commitManualMeal(mealData, false);
  }

  async function handleCreateCustomMeasurableFood(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = newMeasName.trim();
    if (!trimmed) {
      setFormError('Food name is required.');
      return;
    }
    const refAmount = Number(newMeasRefAmount === '' ? '100' : newMeasRefAmount);
    const kcal = Number(newMeasCalories === '' ? '0' : newMeasCalories);
    const p = Number(newMeasProtein === '' ? '0' : newMeasProtein);
    const c = Number(newMeasCarbs === '' ? '0' : newMeasCarbs);
    const f = Number(newMeasFat === '' ? '0' : newMeasFat);
    if (!Number.isFinite(refAmount) || refAmount <= 0) {
      setFormError('Reference amount must be greater than 0.');
      return;
    }
    if (![kcal, p, c, f].every((n) => Number.isFinite(n) && n >= 0)) {
      setFormError('Calories and macros must be valid non-negative numbers.');
      return;
    }

    setIsSaving(true);
    try {
      const created = await addPreset({
        name: trimmed,
        servingLabel: `per ${refAmount}${newMeasUnit}`,
        calories: Math.round(kcal),
        proteinG: Math.round(p * 10) / 10,
        carbsG: Math.round(c * 10) / 10,
        fatG: Math.round(f * 10) / 10,
        isCaffeinated: false,
        category: 'custom',
        isMeasurable: true,
        unit: newMeasUnit,
        referenceAmount: refAmount,
        defaultAmount: refAmount,
      });
      setSelectedMeasurableId(created.id);
      setWeightInput(String(refAmount));
      setShowNewMeasurableForm(false);
      setNewMeasName('');
      setNewMeasUnit('g');
      setNewMeasRefAmount('100');
      setNewMeasCalories('');
      setNewMeasProtein('');
      setNewMeasCarbs('');
      setNewMeasFat('');
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Failed to save custom measurable food.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  const modalTitle = isEditMode ? 'Edit Meal' : 'Quick Add Meal';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={modalTitle}>
      <div className="space-y-4">
        {!isEditMode && (
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-800/80 p-1">
            <button
              type="button"
              onClick={() => {
                setActiveMode('presets');
                setPendingCaffeine(null);
                setFormError(null);
              }}
              className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                activeMode === 'presets'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Quick Presets
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMode('measurable');
                setPendingCaffeine(null);
                setFormError(null);
              }}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors ${
                activeMode === 'measurable'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>By Weight</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMode('manual');
                setPendingCaffeine(null);
                setFormError(null);
              }}
              className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                activeMode === 'manual'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Manual Entry
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
          <label
            htmlFor="quick-add-time"
            className="text-xs font-medium text-slate-300"
          >
            Meal Time
          </label>
          <input
            id="quick-add-time"
            aria-label="Meal time"
            type="time"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              setPendingCaffeine(null);
            }}
            className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {showProactiveCaffeineWarning && (
          <div
            role="alert"
            className="space-y-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-amber-300">
                  After-{cutoffLabel} Caffeine Warning ({resolvedEffectiveTime})
                </div>
                <p className="text-xs leading-relaxed text-amber-100/90">
                  Caramel Macchiato contains caffeine after {cutoffLabel} and
                  can disrupt your 7+ hr sleep.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleProactiveSwitchToCaffeineFree}
              className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              Switch to Caffeine-Free
            </button>
          </div>
        )}

        {pendingCaffeine && (
          <div
            role="alert"
            className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-300">
                  After-{cutoffLabel} Caffeine Warning (
                  {/^\d{2}:\d{2}$/.test(time) ? time : getCurrentHHmm()})
                </div>
                <p className="text-xs leading-relaxed text-amber-100/90">
                  Logging caffeine after {cutoffLabel} can disrupt your 7+ hr
                  recovery sleep. Switch to a caffeine-free option?
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {(pendingCaffeine.kind === 'manual' ||
                pendingCaffeine.preset.supportsCaffeineToggle) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSwitchToCaffeineFree}
                  className="min-h-[44px] w-full rounded-xl bg-emerald-500 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  Switch to Caffeine-Free &amp; Log
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleLogCaffeineAnyway}
                  className="min-h-[44px] rounded-xl border border-amber-500/40 bg-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30 disabled:opacity-50"
                >
                  Log Anyway
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setPendingCaffeine(null)}
                  className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300"
          >
            {formError}
          </div>
        )}

        {activeMode === 'presets' && !isEditMode ? (
          <div className="space-y-2.5">
            {!showNewPresetForm && (
              <div className="space-y-2">
                <input
                  type="text"
                  aria-label="Search food presets"
                  placeholder="Search presets..."
                  value={presetQuery}
                  onChange={(e) => setPresetQuery(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['protein', 'Protein'],
                      ['carb', 'Carbs'],
                      ['drink', 'Drinks'],
                      ['custom', 'Custom'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={`Filter presets: ${label}`}
                      aria-pressed={presetCategoryFilter === key}
                      onClick={() => setPresetCategoryFilter(key)}
                      className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                        presetCategoryFilter === key
                          ? 'bg-emerald-500 text-slate-950'
                          : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!showNewPresetForm &&
              state.presets
                .filter((preset) => {
                  if (preset.isMeasurable) {
                    return false;
                  }
                  if (
                    presetCategoryFilter !== 'all' &&
                    preset.category !== presetCategoryFilter
                  ) {
                    return false;
                  }
                  const q = presetQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    preset.name.toLowerCase().includes(q) ||
                    preset.servingLabel.toLowerCase().includes(q)
                  );
                })
                .map((preset) => {
                const variant = getPresetVariant(preset);
                const isCaffeinatedPreset = preset.supportsCaffeineToggle
                  ? variant === 'caffeinated'
                  : preset.isCaffeinated;

                return (
                  <div
                    key={preset.id}
                    className="min-w-0 space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/60 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-100">
                            {preset.name}
                          </span>
                          {isCaffeinatedPreset && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              <Coffee className="h-3 w-3" />
                              Caffeinated
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {preset.servingLabel} · {preset.calories} kcal ·{' '}
                          {preset.proteinG}g P · {preset.carbsG}g C ·{' '}
                          {preset.fatG}g F
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isSaving}
                          aria-label={`Log ${preset.name}`}
                          onClick={() => void handlePresetAddClick(preset)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                        >
                          <Plus className="h-4 w-4" />
                          Log
                        </button>
                        {preset.category === 'custom' && (
                          <button
                            type="button"
                            aria-label={`Delete preset ${preset.name}`}
                            onClick={() => void deletePreset(preset.id)}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {preset.supportsCaffeineToggle && (
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900 p-1">
                        <button
                          type="button"
                          aria-pressed={variant === 'caffeinated'}
                          onClick={() =>
                            setVariantByPresetId((prev) => ({
                              ...prev,
                              [preset.id]: 'caffeinated',
                            }))
                          }
                          className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                            variant === 'caffeinated'
                              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {preset.caffeinatedVariantLabel ?? 'Caramel Macchiato'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={variant === 'caffeine-free'}
                          onClick={() =>
                            setVariantByPresetId((prev) => ({
                              ...prev,
                              [preset.id]: 'caffeine-free',
                            }))
                          }
                          className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                            variant === 'caffeine-free'
                              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {preset.caffeineFreeVariantLabel ?? 'Caffeine-Free'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

            <div className={showNewPresetForm ? '' : 'space-y-2 border-t border-slate-800 pt-2.5'}>
              {state.meals.filter((m) => m.date === selectedDate).length >= 2 &&
                !showNewPresetForm && (
                  <div className="space-y-2">
                    {!showComboForm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setComboName(`Day Combo (${selectedDate})`);
                          setShowComboForm(true);
                        }}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Save Today as Combo Preset</span>
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          aria-label="Combo preset name"
                          value={comboName}
                          onChange={(e) => setComboName(e.target.value)}
                          className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={isSaving || !comboName.trim()}
                          onClick={async () => {
                            const dayMeals = state.meals.filter(
                              (m) => m.date === selectedDate,
                            );
                            const totals = dayMeals.reduce(
                              (acc, m) => ({
                                calories: acc.calories + m.calories,
                                proteinG: acc.proteinG + m.proteinG,
                                carbsG: acc.carbsG + m.carbsG,
                                fatG: acc.fatG + m.fatG,
                              }),
                              { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 },
                            );
                            setIsSaving(true);
                            try {
                              await addPreset({
                                name: comboName.trim(),
                                servingLabel: `${dayMeals.length} items combo`,
                                calories: Math.round(totals.calories),
                                proteinG: Math.round(totals.proteinG * 10) / 10,
                                carbsG: Math.round(totals.carbsG * 10) / 10,
                                fatG: Math.round(totals.fatG * 10) / 10,
                                isCaffeinated: dayMeals.some(
                                  (m) => m.isCaffeinated,
                                ),
                                category: 'custom',
                              });
                              setShowComboForm(false);
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                          className="min-h-[40px] rounded-xl bg-cyan-500 px-3 text-xs font-bold text-slate-950"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                )}
              {!showNewPresetForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setShowNewPresetForm(true);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-3 text-xs font-semibold text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Preset</span>
                </button>
              ) : (
                <form
                  onSubmit={handleCreateCustomPreset}
                  className="space-y-2.5 rounded-2xl border border-slate-700 bg-slate-950/80 p-3"
                >
                  <div className="text-xs font-semibold text-slate-100">
                    New Custom Preset
                  </div>
                  <div>
                    <label
                      htmlFor="custom-preset-name"
                      className="mb-1 block text-xs text-slate-300"
                    >
                      Preset Name
                    </label>
                    <input
                      id="custom-preset-name"
                      type="text"
                      required
                      placeholder="e.g., Greek Yogurt 150g"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="custom-preset-calories"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Calories (kcal)
                      </label>
                      <input
                        id="custom-preset-calories"
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={newPresetCalories}
                        onChange={(e) => setNewPresetCalories(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-preset-protein"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Protein (g)
                      </label>
                      <input
                        id="custom-preset-protein"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newPresetProtein}
                        onChange={(e) => setNewPresetProtein(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-preset-carbs"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Carbs (g)
                      </label>
                      <input
                        id="custom-preset-carbs"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newPresetCarbs}
                        onChange={(e) => setNewPresetCarbs(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-preset-fat"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Fat (g)
                      </label>
                      <input
                        id="custom-preset-fat"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newPresetFat}
                        onChange={(e) => setNewPresetFat(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="min-h-[44px] flex-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                    >
                      Save Preset
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewPresetForm(false)}
                      className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : activeMode === 'measurable' && !isEditMode ? (
          <div className="space-y-3">
            {/* Live Weight Calculator Card */}
            {selectedMeasurableFood && !showNewMeasurableForm && (
              <form
                onSubmit={handleLogMeasuredFood}
                className="space-y-3 rounded-2xl border border-cyan-500/35 bg-slate-950/80 p-3.5"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <h3 className="text-sm font-semibold text-slate-100">
                      {selectedMeasurableFood.name}
                    </h3>
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                      per {selectedMeasurableFood.referenceAmount}
                      {selectedMeasurableFood.unit}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Base: {selectedMeasurableFood.calories} kcal ·{' '}
                    {selectedMeasurableFood.proteinG}g P ·{' '}
                    {selectedMeasurableFood.carbsG}g C ·{' '}
                    {selectedMeasurableFood.fatG}g F
                  </p>
                </div>

                {/* Weight Input */}
                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="block text-[11px] font-medium text-slate-300">
                      Food Weight ({selectedMeasurableFood.unit})
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="1"
                        aria-label="Food weight"
                        placeholder={String(selectedMeasurableFood.defaultAmount)}
                        value={weightInput}
                        onChange={(e) => {
                          setWeightInput(e.target.value);
                          setFormError(null);
                        }}
                        className="min-h-[46px] w-full rounded-xl border border-slate-700 bg-slate-900 pl-3 pr-12 text-base font-semibold tabular-nums text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                      />
                      <span className="pointer-events-none absolute right-3 rounded-md bg-slate-800 px-2 py-0.5 text-xs font-semibold text-cyan-300">
                        {selectedMeasurableFood.unit}
                      </span>
                    </div>
                  </label>

                  {/* Quick Weight Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {selectedMeasurableFood.quickAmounts.map((amt) => {
                      const isActive = validWeightAmount === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            setWeightInput(String(amt));
                            setFormError(null);
                          }}
                          className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold tabular-nums transition-colors ${
                            isActive
                              ? 'bg-cyan-500 text-slate-950'
                              : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200'
                          }`}
                        >
                          {amt}
                          {selectedMeasurableFood.unit}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Auto-Calculated Calories & Macros */}
                <div
                  className="grid grid-cols-4 gap-1.5"
                  aria-label="Calculated calories and macros"
                >
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2 text-center">
                    <div className="text-[10px] font-medium text-emerald-300/90">
                      Calories
                    </div>
                    <div
                      data-testid="measured-calories"
                      className="mt-0.5 text-sm font-bold tabular-nums text-emerald-300"
                    >
                      {calculatedMeasuredMacros.calories}
                    </div>
                  </div>
                  <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-2 text-center">
                    <div className="text-[10px] font-medium text-cyan-300/90">
                      Protein
                    </div>
                    <div
                      data-testid="measured-protein"
                      className="mt-0.5 text-sm font-bold tabular-nums text-cyan-300"
                    >
                      {calculatedMeasuredMacros.proteinG}g
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-2 text-center">
                    <div className="text-[10px] font-medium text-amber-300/90">
                      Carbs
                    </div>
                    <div
                      data-testid="measured-carbs"
                      className="mt-0.5 text-sm font-bold tabular-nums text-amber-300"
                    >
                      {calculatedMeasuredMacros.carbsG}g
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-2 text-center">
                    <div className="text-[10px] font-medium text-rose-300/90">
                      Fat
                    </div>
                    <div
                      data-testid="measured-fat"
                      className="mt-0.5 text-sm font-bold tabular-nums text-rose-300"
                    >
                      {calculatedMeasuredMacros.fatG}g
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSaving || validWeightAmount <= 0}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {validWeightAmount > 0
                      ? `Log ${formatAmountLabel(validWeightAmount, selectedMeasurableFood.unit)} (${calculatedMeasuredMacros.calories} kcal)`
                      : 'Enter Weight to Log'}
                  </span>
                </button>
              </form>
            )}

            {/* Search & Category Filters */}
            {!showNewMeasurableForm && (
              <div className="space-y-2">
                <input
                  type="text"
                  aria-label="Search measurable foods"
                  placeholder="Search chicken, rice, tilapia, egg, oats..."
                  value={measurableQuery}
                  onChange={(e) => setMeasurableQuery(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {MEASURABLE_FOOD_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      aria-label={`Filter measurable foods: ${cat.label}`}
                      aria-pressed={measurableCategory === cat.id}
                      onClick={() => setMeasurableCategory(cat.id)}
                      className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                        measurableCategory === cat.id
                          ? 'bg-cyan-500 text-slate-950'
                          : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Measurable Food List */}
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {filteredMeasurableFoods.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 px-3 py-4 text-center text-xs text-slate-400">
                      No measurable foods match your filter. Add a custom one
                      below!
                    </p>
                  ) : (
                    filteredMeasurableFoods.map((food) => {
                      const isSelected = selectedMeasurableFood?.id === food.id;
                      return (
                        <div
                          key={food.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition-colors ${
                            isSelected
                              ? 'border-cyan-500/60 bg-cyan-500/10'
                              : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectMeasurableFood(food)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-100">
                                {food.name}
                              </span>
                              {food.isCustom && (
                                <span className="rounded-full bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-300">
                                  Custom
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              per {food.referenceAmount}
                              {food.unit}: {food.calories} kcal ·{' '}
                              {food.proteinG}g P · {food.carbsG}g C ·{' '}
                              {food.fatG}g F
                            </div>
                          </button>

                          {food.isCustom && (
                            <button
                              type="button"
                              aria-label={`Delete measurable food ${food.name}`}
                              onClick={() => void deletePreset(food.id)}
                              className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Add Custom Measurable Food */}
            <div
              className={
                showNewMeasurableForm
                  ? ''
                  : 'border-t border-slate-800 pt-2.5'
              }
            >
              {!showNewMeasurableForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setShowNewMeasurableForm(true);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-3 text-xs font-semibold text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Custom Measurable Food</span>
                </button>
              ) : (
                <form
                  onSubmit={handleCreateCustomMeasurableFood}
                  className="space-y-2.5 rounded-2xl border border-slate-700 bg-slate-950/80 p-3"
                >
                  <div className="text-xs font-semibold text-slate-100">
                    New Custom Measurable Food
                  </div>
                  <div>
                    <label
                      htmlFor="custom-meas-name"
                      className="mb-1 block text-xs text-slate-300"
                    >
                      Food Name
                    </label>
                    <input
                      id="custom-meas-name"
                      type="text"
                      required
                      placeholder="e.g., Chicken Adobo (lean)"
                      value={newMeasName}
                      onChange={(e) => setNewMeasName(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="custom-meas-ref"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Reference Amount
                      </label>
                      <input
                        id="custom-meas-ref"
                        type="number"
                        min="1"
                        step="1"
                        inputMode="numeric"
                        value={newMeasRefAmount}
                        onChange={(e) => setNewMeasRefAmount(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-meas-unit"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Unit
                      </label>
                      <select
                        id="custom-meas-unit"
                        value={newMeasUnit}
                        onChange={(e) =>
                          setNewMeasUnit(e.target.value as FoodMeasurementUnit)
                        }
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      >
                        <option value="g">Grams (g)</option>
                        <option value="ml">Milliliters (ml)</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="custom-meas-calories"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Calories (per {newMeasRefAmount || '100'}
                        {newMeasUnit})
                      </label>
                      <input
                        id="custom-meas-calories"
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={newMeasCalories}
                        onChange={(e) => setNewMeasCalories(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-meas-protein"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Protein (g)
                      </label>
                      <input
                        id="custom-meas-protein"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newMeasProtein}
                        onChange={(e) => setNewMeasProtein(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-meas-carbs"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Carbs (g)
                      </label>
                      <input
                        id="custom-meas-carbs"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newMeasCarbs}
                        onChange={(e) => setNewMeasCarbs(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="custom-meas-fat"
                        className="mb-1 block text-xs text-slate-300"
                      >
                        Fat (g)
                      </label>
                      <input
                        id="custom-meas-fat"
                        type="number"
                        min="0"
                        step="0.1"
                        inputMode="decimal"
                        value={newMeasFat}
                        onChange={(e) => setNewMeasFat(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="min-h-[44px] flex-1 rounded-xl bg-cyan-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
                    >
                      Save Measurable Food
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewMeasurableForm(false)}
                      className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div>
              <label
                htmlFor="manual-meal-name"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Meal Name
              </label>
              <input
                id="manual-meal-name"
                type="text"
                required
                placeholder="e.g., Grilled chicken breast + rice"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="manual-calories"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Calories (kcal)
                </label>
                <input
                  id="manual-calories"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="manual-protein"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Protein (g)
                </label>
                <input
                  id="manual-protein"
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="0"
                  value={proteinG}
                  onChange={(e) => setProteinG(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="manual-carbs"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Carbs (g)
                </label>
                <input
                  id="manual-carbs"
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="0"
                  value={carbsG}
                  onChange={(e) => setCarbsG(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="manual-fat"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Fat (g)
                </label>
                <input
                  id="manual-fat"
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="0"
                  value={fatG}
                  onChange={(e) => setFatG(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 px-3 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={isCaffeinated}
                onChange={(e) => {
                  setIsCaffeinated(e.target.checked);
                  setPendingCaffeine(null);
                }}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
              />
              <span>Contains caffeine</span>
            </label>

            <div>
              <label
                htmlFor="manual-notes"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Notes (optional)
              </label>
              <input
                id="manual-notes"
                type="text"
                placeholder="e.g., Skinless thigh, light sauce"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {!isEditMode && (
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={saveAsPreset}
                    onChange={(e) => setSaveAsPreset(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-emerald-500"
                  />
                  <span>Save as custom preset</span>
                </label>
                {saveAsPreset && (
                  <div>
                    <label
                      htmlFor="preset-serving-label"
                      className="mb-1 block text-xs font-medium text-slate-400"
                    >
                      Serving Label
                    </label>
                    <input
                      id="preset-serving-label"
                      type="text"
                      value={servingLabel}
                      onChange={(e) => setServingLabel(e.target.value)}
                      placeholder="1 serving"
                      className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[48px] w-full rounded-xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isSaving
                ? 'Saving...'
                : isEditMode
                  ? 'Save Changes'
                  : 'Save Meal'}
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
