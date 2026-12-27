import type { FoodMeasurementUnit, FoodPreset, MacroTotals } from './types';

export type MeasurableFoodCategory =
  | 'protein'
  | 'carb'
  | 'fat'
  | 'veggie'
  | 'drink'
  | 'custom';

export interface MeasurableFoodItem {
  id: string;
  name: string;
  category: MeasurableFoodCategory;
  unit: FoodMeasurementUnit;
  referenceAmount: number; // e.g. 100 (for per 100g or per 100ml)
  defaultAmount: number;
  quickAmounts: readonly number[];
  calories: number; // per referenceAmount
  proteinG: number; // per referenceAmount
  carbsG: number; // per referenceAmount
  fatG: number; // per referenceAmount
  isCaffeinated?: boolean;
  isCustom?: boolean;
}

export const MEASURABLE_FOOD_CATEGORIES: readonly {
  id: 'all' | MeasurableFoodCategory;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'protein', label: 'Protein' },
  { id: 'carb', label: 'Carbs' },
  { id: 'fat', label: 'Fats' },
  { id: 'veggie', label: 'Veggies' },
  { id: 'drink', label: 'Drinks' },
  { id: 'custom', label: 'Custom' },
];

const STANDARD_GRAM_CHIPS = [50, 100, 150, 200, 250] as const;
const CARB_GRAM_CHIPS = [50, 100, 150, 200] as const;
const SMALL_GRAM_CHIPS = [10, 15, 20, 30, 50] as const;
const LIQUID_ML_CHIPS = [100, 200, 240, 350] as const;

export const DEFAULT_MEASURABLE_FOODS: readonly MeasurableFoodItem[] = [
  // Protein
  {
    id: 'meas-chicken-breast-cooked',
    name: 'Chicken Breast (cooked, skinless)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 165,
    proteinG: 31,
    carbsG: 0,
    fatG: 3.6,
  },
  {
    id: 'meas-chicken-breast-raw',
    name: 'Chicken Breast (raw, skinless)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 120,
    proteinG: 22.5,
    carbsG: 0,
    fatG: 2.6,
  },
  {
    id: 'meas-chicken-thigh-cooked',
    name: 'Chicken Thigh (cooked, skinless)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 209,
    proteinG: 26,
    carbsG: 0,
    fatG: 10.9,
  },
  {
    id: 'meas-lean-ground-beef',
    name: 'Lean Ground Beef (90/10, cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 217,
    proteinG: 26.1,
    carbsG: 0,
    fatG: 11.8,
  },
  {
    id: 'meas-beef-sirloin-cooked',
    name: 'Beef Sirloin / Tenderloin (cooked, lean)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 201,
    proteinG: 29,
    carbsG: 0,
    fatG: 8.5,
  },
  {
    id: 'meas-pork-tenderloin-cooked',
    name: 'Pork Tenderloin / Loin (cooked, lean)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 143,
    proteinG: 26.2,
    carbsG: 0,
    fatG: 3.5,
  },
  {
    id: 'meas-pork-belly-cooked',
    name: 'Pork Belly / Liempo (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 100,
    quickAmounts: [50, 75, 100, 150],
    calories: 518,
    proteinG: 9.3,
    carbsG: 0,
    fatG: 53,
  },
  {
    id: 'meas-cream-dory-cooked',
    name: 'Cream Dory Fillet (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 92,
    proteinG: 15,
    carbsG: 0,
    fatG: 3,
  },
  {
    id: 'meas-tilapia-cooked',
    name: 'Tilapia (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 128,
    proteinG: 26.2,
    carbsG: 0,
    fatG: 2.7,
  },
  {
    id: 'meas-bangus-cooked',
    name: 'Bangus / Milkfish (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 190,
    proteinG: 26,
    carbsG: 0,
    fatG: 8.6,
  },
  {
    id: 'meas-salmon-cooked',
    name: 'Salmon Fillet (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 208,
    proteinG: 20.4,
    carbsG: 0,
    fatG: 13.4,
  },
  {
    id: 'meas-canned-tuna-water',
    name: 'Canned Tuna in Water (drained)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 100,
    quickAmounts: [75, 100, 140, 180],
    calories: 116,
    proteinG: 25.5,
    carbsG: 0,
    fatG: 0.8,
  },
  {
    id: 'meas-shrimp-cooked',
    name: 'Shrimp (cooked)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 120,
    quickAmounts: [80, 100, 120, 150, 200],
    calories: 99,
    proteinG: 24,
    carbsG: 0.2,
    fatG: 0.3,
  },
  {
    id: 'meas-whole-egg-boiled',
    name: 'Whole Egg (boiled / poached)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 100,
    quickAmounts: [50, 100, 150, 200],
    calories: 155,
    proteinG: 12.6,
    carbsG: 1.1,
    fatG: 10.6,
  },
  {
    id: 'meas-egg-whites',
    name: 'Egg Whites (cooked / liquid)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 52,
    proteinG: 10.9,
    carbsG: 0.7,
    fatG: 0.2,
  },
  {
    id: 'meas-firm-tofu',
    name: 'Firm Tofu (Tokwa)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 144,
    proteinG: 15.8,
    carbsG: 2.8,
    fatG: 8.7,
  },
  {
    id: 'meas-greek-yogurt-nonfat',
    name: 'Greek Yogurt (Plain, Nonfat)',
    category: 'protein',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: STANDARD_GRAM_CHIPS,
    calories: 59,
    proteinG: 10.2,
    carbsG: 3.6,
    fatG: 0.4,
  },

  // Carbs
  {
    id: 'meas-white-rice-cooked',
    name: 'Steamed White Rice (cooked)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: [80, 100, 150, 200, 250],
    calories: 130,
    proteinG: 2.7,
    carbsG: 28.2,
    fatG: 0.3,
  },
  {
    id: 'meas-brown-rice-cooked',
    name: 'Brown Rice (cooked)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: [80, 100, 150, 200],
    calories: 112,
    proteinG: 2.3,
    carbsG: 23.5,
    fatG: 0.8,
  },
  {
    id: 'meas-rolled-oats-dry',
    name: 'Rolled Oats (dry)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 50,
    quickAmounts: [30, 40, 50, 80, 100],
    calories: 389,
    proteinG: 16.9,
    carbsG: 66.3,
    fatG: 6.9,
  },
  {
    id: 'meas-sweet-potato-kamote',
    name: 'Sweet Potato / Kamote (boiled)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: CARB_GRAM_CHIPS,
    calories: 86,
    proteinG: 1.6,
    carbsG: 20.1,
    fatG: 0.1,
  },
  {
    id: 'meas-white-potato-boiled',
    name: 'White Potato (boiled)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: CARB_GRAM_CHIPS,
    calories: 87,
    proteinG: 1.9,
    carbsG: 20.1,
    fatG: 0.1,
  },
  {
    id: 'meas-pasta-cooked',
    name: 'Pasta (cooked)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 150,
    quickAmounts: CARB_GRAM_CHIPS,
    calories: 131,
    proteinG: 5,
    carbsG: 25,
    fatG: 1.1,
  },
  {
    id: 'meas-banana-peeled',
    name: 'Banana (peeled)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 120,
    quickAmounts: [80, 100, 120, 150],
    calories: 89,
    proteinG: 1.1,
    carbsG: 22.8,
    fatG: 0.3,
  },
  {
    id: 'meas-bread-sliced',
    name: 'Bread (White / Wheat)',
    category: 'carb',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 60,
    quickAmounts: [30, 60, 90, 120],
    calories: 265,
    proteinG: 9,
    carbsG: 49,
    fatG: 3.2,
  },

  // Fats
  {
    id: 'meas-avocado',
    name: 'Avocado',
    category: 'fat',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 75,
    quickAmounts: [50, 75, 100, 150],
    calories: 160,
    proteinG: 2,
    carbsG: 8.5,
    fatG: 14.7,
  },
  {
    id: 'meas-peanut-butter',
    name: 'Peanut Butter',
    category: 'fat',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 20,
    quickAmounts: SMALL_GRAM_CHIPS,
    calories: 588,
    proteinG: 25,
    carbsG: 20,
    fatG: 50,
  },
  {
    id: 'meas-cooking-oil',
    name: 'Olive / Cooking Oil',
    category: 'fat',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 10,
    quickAmounts: [5, 10, 15, 20],
    calories: 884,
    proteinG: 0,
    carbsG: 0,
    fatG: 100,
  },
  {
    id: 'meas-almonds-nuts',
    name: 'Almonds / Mixed Nuts',
    category: 'fat',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 30,
    quickAmounts: SMALL_GRAM_CHIPS,
    calories: 579,
    proteinG: 21.2,
    carbsG: 21.6,
    fatG: 49.9,
  },

  // Veggies
  {
    id: 'meas-broccoli-steamed',
    name: 'Broccoli (steamed / boiled)',
    category: 'veggie',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 100,
    quickAmounts: [50, 100, 150, 200],
    calories: 35,
    proteinG: 2.4,
    carbsG: 7.2,
    fatG: 0.4,
  },
  {
    id: 'meas-leafy-greens',
    name: 'Leafy Greens (Kangkong / Pechay / Salad)',
    category: 'veggie',
    unit: 'g',
    referenceAmount: 100,
    defaultAmount: 100,
    quickAmounts: [50, 100, 150, 200],
    calories: 20,
    proteinG: 2,
    carbsG: 3.5,
    fatG: 0.3,
  },

  // Drinks (ml)
  {
    id: 'meas-whole-milk',
    name: 'Whole Milk',
    category: 'drink',
    unit: 'ml',
    referenceAmount: 100,
    defaultAmount: 240,
    quickAmounts: LIQUID_ML_CHIPS,
    calories: 61,
    proteinG: 3.2,
    carbsG: 4.8,
    fatG: 3.3,
  },
  {
    id: 'meas-lowfat-milk',
    name: 'Low-Fat Milk',
    category: 'drink',
    unit: 'ml',
    referenceAmount: 100,
    defaultAmount: 240,
    quickAmounts: LIQUID_ML_CHIPS,
    calories: 42,
    proteinG: 3.4,
    carbsG: 5,
    fatG: 1,
  },
  {
    id: 'meas-soy-almond-milk',
    name: 'Unsweetened Soy Milk',
    category: 'drink',
    unit: 'ml',
    referenceAmount: 100,
    defaultAmount: 240,
    quickAmounts: LIQUID_ML_CHIPS,
    calories: 33,
    proteinG: 3.3,
    carbsG: 1.6,
    fatG: 1.8,
  },
];

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculateMacrosForWeight(
  food: Pick<
    MeasurableFoodItem,
    'referenceAmount' | 'calories' | 'proteinG' | 'carbsG' | 'fatG'
  >,
  amount: number,
): MacroTotals {
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isFinite(food.referenceAmount) ||
    food.referenceAmount <= 0
  ) {
    return { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
  }

  const ratio = amount / food.referenceAmount;
  return {
    calories: Math.round(food.calories * ratio),
    proteinG: round1(food.proteinG * ratio),
    carbsG: round1(food.carbsG * ratio),
    fatG: round1(food.fatG * ratio),
  };
}

export function formatAmountLabel(
  amount: number,
  unit: FoodMeasurementUnit,
): string {
  const clean = Number.isInteger(amount)
    ? String(amount)
    : String(Math.round(amount * 10) / 10);
  return `${clean}${unit}`;
}

export function formatMeasuredFoodMealName(
  foodName: string,
  amount: number,
  unit: FoodMeasurementUnit,
): string {
  return `${foodName} (${formatAmountLabel(amount, unit)})`;
}

export function presetToMeasurableFoodItem(
  preset: FoodPreset,
): MeasurableFoodItem | null {
  if (!preset.isMeasurable) return null;
  const unit: FoodMeasurementUnit = preset.unit === 'ml' ? 'ml' : 'g';
  const referenceAmount =
    typeof preset.referenceAmount === 'number' &&
    Number.isFinite(preset.referenceAmount) &&
    preset.referenceAmount > 0
      ? preset.referenceAmount
      : 100;
  const defaultAmount =
    typeof preset.defaultAmount === 'number' &&
    Number.isFinite(preset.defaultAmount) &&
    preset.defaultAmount > 0
      ? preset.defaultAmount
      : referenceAmount;

  return {
    id: preset.id,
    name: preset.name,
    category: 'custom',
    unit,
    referenceAmount,
    defaultAmount,
    quickAmounts: unit === 'ml' ? LIQUID_ML_CHIPS : STANDARD_GRAM_CHIPS,
    calories: preset.calories,
    proteinG: preset.proteinG,
    carbsG: preset.carbsG,
    fatG: preset.fatG,
    isCaffeinated: preset.isCaffeinated,
    isCustom: true,
  };
}
