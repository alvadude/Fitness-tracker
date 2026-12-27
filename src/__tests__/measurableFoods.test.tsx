import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import {
  DEFAULT_MEASURABLE_FOODS,
  calculateMacrosForWeight,
  formatMeasuredFoodMealName,
  presetToMeasurableFoodItem,
} from '../domain/measurableFoods';
import { IndexedDbRepository, validateBackupPayload } from '../services/storage';

afterEach(() => {
  localStorage.clear();
});

describe('Measurable foods domain helpers', () => {
  it('auto-calculates scaled calories and macros accurately for any positive weight and guards invalid amounts', () => {
    const chicken = DEFAULT_MEASURABLE_FOODS.find(
      (f) => f.id === 'meas-chicken-breast-cooked',
    )!;
    // 100g -> 165 kcal, 31g P, 0g C, 3.6g F
    // 150g -> 248 kcal, 46.5g P, 0g C, 5.4g F
    expect(calculateMacrosForWeight(chicken, 150)).toEqual({
      calories: 248,
      proteinG: 46.5,
      carbsG: 0,
      fatG: 5.4,
    });

    // 75g -> 124 kcal, 23.3g P, 0g C, 2.7g F
    expect(calculateMacrosForWeight(chicken, 75)).toEqual({
      calories: 124,
      proteinG: 23.3,
      carbsG: 0,
      fatG: 2.7,
    });

    // Zero / negative / NaN -> all zeros
    expect(calculateMacrosForWeight(chicken, 0)).toEqual({
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
    });
    expect(calculateMacrosForWeight(chicken, -50)).toEqual({
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
    });
    expect(calculateMacrosForWeight(chicken, Number.NaN)).toEqual({
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
    });

    expect(
      formatMeasuredFoodMealName('Steamed White Rice (cooked)', 180, 'g'),
    ).toBe('Steamed White Rice (cooked) (180g)');
  });

  it('converts measurable FoodPreset into MeasurableFoodItem and preserves fields through backup validation', async () => {
    const repo = new IndexedDbRepository({
      localStorageKey: 'test_measurable_backup_roundtrip',
    });
    const state = await repo.initializeIfNeeded();
    const customPreset = {
      id: 'preset-custom-adobo',
      name: 'Chicken Adobo (lean)',
      servingLabel: 'per 100g',
      calories: 180,
      proteinG: 24,
      carbsG: 4,
      fatG: 7.5,
      isCaffeinated: false,
      category: 'custom' as const,
      isMeasurable: true,
      unit: 'g' as const,
      referenceAmount: 100,
      defaultAmount: 150,
    };
    await repo.savePresets([...state.presets, customPreset]);

    const backup = await repo.exportBackup();
    const validated = validateBackupPayload(backup);
    const restoredPreset = validated.presets.find(
      (p) => p.id === 'preset-custom-adobo',
    );
    expect(restoredPreset?.isMeasurable).toBe(true);
    expect(restoredPreset?.unit).toBe('g');
    expect(restoredPreset?.referenceAmount).toBe(100);
    expect(restoredPreset?.defaultAmount).toBe(150);

    const converted = presetToMeasurableFoodItem(restoredPreset!);
    expect(converted).not.toBeNull();
    expect(calculateMacrosForWeight(converted!, 200)).toEqual({
      calories: 360,
      proteinG: 48,
      carbsG: 8,
      fatG: 15,
    });
  });
});

describe('QuickAddSheet By Weight measurable food flow', () => {
  it('auto-calculates calories and macros when weight is inputted, logs measured meal, and supports custom measurable foods across remount', async () => {
    const user = userEvent.setup();
    const key = 'test_quick_add_by_weight_ui';
    const repo = new IndexedDbRepository({ localStorageKey: key });

    const { unmount } = render(
      <App repository={repo} initialTab="today" initialDate="2026-11-26" />,
    );
    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2026-11-26')).toBeInTheDocument();
    });

    // Open Quick Add and switch to By Weight
    await user.click(screen.getByRole('button', { name: /Quick Add/i }));
    const dialog = screen.getByRole('dialog', { name: 'Quick Add Meal' });
    await user.click(within(dialog).getByRole('button', { name: /By Weight/i }));

    // Search for white rice and select it
    await user.type(
      within(dialog).getByLabelText('Search measurable foods'),
      'Steamed White Rice',
    );
    await user.click(
      within(dialog).getByRole('button', {
        name: /Steamed White Rice \(cooked\)/i,
      }),
    );

    // Default 150g white rice -> 195 kcal, 4.1g P, 42.3g C, 0.5g F
    expect(within(dialog).getByTestId('measured-calories')).toHaveTextContent(
      '195',
    );

    // Input custom weight 180g -> 234 kcal, 4.9g P, 50.8g C, 0.5g F
    const weightField = within(dialog).getByLabelText('Food weight');
    await user.clear(weightField);
    await user.type(weightField, '180');

    expect(within(dialog).getByTestId('measured-calories')).toHaveTextContent(
      '234',
    );
    expect(within(dialog).getByTestId('measured-protein')).toHaveTextContent(
      '4.9g',
    );
    expect(within(dialog).getByTestId('measured-carbs')).toHaveTextContent(
      '50.8g',
    );
    expect(within(dialog).getByTestId('measured-fat')).toHaveTextContent(
      '0.5g',
    );

    // Log 180g white rice
    await user.click(
      within(dialog).getByRole('button', { name: /Log 180g \(234 kcal\)/i }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Quick Add Meal' }),
      ).not.toBeInTheDocument();
    });

    // Verify logged meal appears with calculated calories (560 + 234 = 794)
    expect(
      screen.getByText('Steamed White Rice (cooked) (180g)'),
    ).toBeInTheDocument();
    expect(screen.getByText('794')).toBeInTheDocument();

    // Add a custom measurable food, verify calculation, and confirm persistence across remount
    await user.click(screen.getByRole('button', { name: /Quick Add/i }));
    const dialog2 = screen.getByRole('dialog', { name: 'Quick Add Meal' });
    await user.click(within(dialog2).getByRole('button', { name: /By Weight/i }));
    await user.click(
      within(dialog2).getByRole('button', {
        name: /Add Custom Measurable Food/i,
      }),
    );

    await user.type(
      within(dialog2).getByLabelText('Food Name'),
      'Grilled Bangus Belly',
    );
    await user.type(within(dialog2).getByLabelText(/Calories/i), '220');
    await user.type(within(dialog2).getByLabelText('Protein (g)'), '20');
    await user.type(within(dialog2).getByLabelText('Carbs (g)'), '0');
    await user.type(within(dialog2).getByLabelText('Fat (g)'), '15');
    await user.click(
      within(dialog2).getByRole('button', { name: 'Save Measurable Food' }),
    );

    // Immediately selected -> enter 150g -> 330 kcal, 30g P, 0g C, 22.5g F
    await waitFor(() => {
      expect(
        within(dialog2).getByRole('heading', { name: 'Grilled Bangus Belly' }),
      ).toBeInTheDocument();
    });
    const customWeight = within(dialog2).getByLabelText('Food weight');
    await user.clear(customWeight);
    await user.type(customWeight, '150');
    expect(within(dialog2).getByTestId('measured-calories')).toHaveTextContent(
      '330',
    );
    expect(within(dialog2).getByTestId('measured-protein')).toHaveTextContent(
      '30g',
    );
    expect(within(dialog2).getByTestId('measured-fat')).toHaveTextContent(
      '22.5g',
    );

    unmount();

    // Remount and verify custom measurable food persisted in By Weight -> Custom
    const repo2 = new IndexedDbRepository({ localStorageKey: key });
    render(
      <App repository={repo2} initialTab="today" initialDate="2026-11-26" />,
    );
    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2026-11-26')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Quick Add/i }));
    const dialog3 = screen.getByRole('dialog', { name: 'Quick Add Meal' });
    await user.click(within(dialog3).getByRole('button', { name: /By Weight/i }));
    await user.click(
      within(dialog3).getByRole('button', {
        name: 'Filter measurable foods: Custom',
      }),
    );
    expect(within(dialog3).getByText('Grilled Bangus Belly')).toBeInTheDocument();
  });
});
