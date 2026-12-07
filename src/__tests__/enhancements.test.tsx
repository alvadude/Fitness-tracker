import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  computeConsistencyStreaks,
  computeMovingAverageWeightSeries,
  computeStrengthProgressionSummary,
} from '../domain/progress';
import { createInitialSeedState } from '../domain/seed';
import type { WeighInEntry, WorkoutSession } from '../domain/types';
import { calculateBarbellPlates } from '../features/training/WorkoutLogger';
import { IndexedDbRepository } from '../services/storage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Domain helpers: plate calculator, moving average, strength & streaks', () => {
  it('calculates exact barbell plates per side for 62.5 kg and 20 kg bar', () => {
    const res = calculateBarbellPlates(62.5, 20);
    expect(res.perSideKg).toBe(21.25);
    expect(res.plates).toEqual([
      { weight: 20, count: 1 },
      { weight: 1.25, count: 1 },
    ]);
    expect(res.remainderKg).toBe(0);
  });

  it('computes 7-day moving average weight, lift progression, and consistency streaks', () => {
    const weighIns: WeighInEntry[] = [
      { id: 'w1', date: '2026-12-01', weightKg: 84, isFasted: true, createdAt: '2026-12-01T07:00:00Z' },
      { id: 'w2', date: '2026-12-04', weightKg: 83, isFasted: true, createdAt: '2026-12-04T07:00:00Z' },
      { id: 'w3', date: '2026-12-07', weightKg: 82, isFasted: true, createdAt: '2026-12-07T07:00:00Z' },
    ];
    const avg = computeMovingAverageWeightSeries(weighIns, 7);
    expect(avg).toHaveLength(3);
    expect(avg[2].avgWeightKg).toBe(83);

    const workouts: WorkoutSession[] = [
      {
        id: 'wo-1',
        date: '2026-12-05',
        dayType: 'offday_sat_lower',
        title: 'Lower',
        completed: true,
        cardio: [],
        exercises: [
          {
            exerciseId: 'barbell_back_squat',
            name: 'Barbell Back Squat',
            equipment: 'barbell',
            defaultRestSec: 180,
            sets: [{ setNumber: 1, targetRepsMin: 6, targetRepsMax: 8, weightKg: 60, reps: 8, completed: true }],
          },
        ],
      },
      {
        id: 'wo-2',
        date: '2026-12-07',
        dayType: 'offday_mon_full',
        title: 'Full',
        completed: true,
        cardio: [],
        exercises: [
          {
            exerciseId: 'barbell_back_squat',
            name: 'Barbell Back Squat',
            equipment: 'barbell',
            defaultRestSec: 180,
            sets: [{ setNumber: 1, targetRepsMin: 6, targetRepsMax: 8, weightKg: 70, reps: 6, completed: true }],
          },
        ],
      },
    ];
    const lifts = computeStrengthProgressionSummary(workouts);
    expect(lifts[0]).toMatchObject({
      exerciseId: 'barbell_back_squat',
      startWeightKg: 60,
      bestWeightKg: 70,
      deltaKg: 10,
      sessionsCount: 2,
    });

    const streaks = computeConsistencyStreaks({
      meals: [
        {
          id: 'm1',
          date: '2026-12-06',
          time: '12:00',
          name: 'Lunch',
          calories: 500,
          proteinG: 40,
          carbsG: 50,
          fatG: 15,
          source: 'manual',
          isCaffeinated: false,
          createdAt: '2026-12-06T04:00:00Z',
        },
        {
          id: 'm2',
          date: '2026-12-07',
          time: '12:00',
          name: 'Lunch',
          calories: 500,
          proteinG: 40,
          carbsG: 50,
          fatG: 15,
          source: 'manual',
          isCaffeinated: false,
          createdAt: '2026-12-07T04:00:00Z',
        },
      ],
      workouts,
      endDate: '2026-12-07',
    });
    expect(streaks.mealStreakDays).toBe(2);
    expect(streaks.weeklyCompliantDays).toBe(2);
  });
});

describe('Today, Training, and Progress UI enhancements', () => {
  it('logs AI Text meal, increments hydration & steps, and copies yesterday meals', async () => {
    const user = userEvent.setup();
    localStorage.setItem('fittrack_gemini_api_key', 'AIzaTestKey');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      mealName: 'Eggs & Garlic Rice',
                      items: [
                        {
                          name: 'Fried Eggs',
                          portion: '2 eggs',
                          calories: 180,
                          proteinG: 12,
                          carbsG: 1,
                          fatG: 14,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const repo = new IndexedDbRepository({
      localStorageKey: 'test_enhancements_today',
      initialStateFactory: () => ({
        ...createInitialSeedState(),
        meals: [
          {
            id: 'yest-meal-1',
            date: '2026-12-06',
            time: '08:00',
            name: 'Yesterday Oats',
            calories: 250,
            proteinG: 10,
            carbsG: 40,
            fatG: 5,
            source: 'manual',
            isCaffeinated: false,
            createdAt: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    });

    render(<App repository={repo} initialTab="today" initialDate="2026-12-07" />);

    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2026-12-07')).toBeInTheDocument();
    });

    // Hydration +250 ml & Steps +1,000 steps
    await user.click(screen.getByRole('button', { name: '+250 ml' }));
    await user.click(screen.getByRole('button', { name: '+1,000 steps' }));
    expect(screen.getByText('250 / 2500 ml')).toBeInTheDocument();
    expect(screen.getByText('1,000 / 8k')).toBeInTheDocument();

    // Copy Yesterday
    await user.click(screen.getByRole('button', { name: 'Copy Yesterday' }));
    await waitFor(() => {
      expect(screen.getByText('Yesterday Oats')).toBeInTheDocument();
    });

    // AI Text / Voice Meal
    await user.click(
      screen.getByRole('button', { name: 'AI Text / Voice Meal' }),
    );
    await user.type(
      screen.getByLabelText('Meal description'),
      '2 fried eggs',
    );
    await user.click(screen.getByRole('button', { name: 'Estimate Macros' }));
    await waitFor(() => {
      expect(screen.getByDisplayValue('Eggs & Garlic Rice')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Save to Daily Log' }));

    await waitFor(() => {
      expect(screen.getByText('Eggs & Garlic Rice')).toBeInTheDocument();
      expect(screen.getByText('AI Text')).toBeInTheDocument();
    });
  });

  it('supports Add Custom Exercise, Fill Prev, Plate Calculator, and Progress 7d Avg + Waist', async () => {
    const user = userEvent.setup();
    const seed = createInitialSeedState();
    const repo = new IndexedDbRepository({
      localStorageKey: 'test_enhancements_training_progress',
      initialStateFactory: () => ({
        ...seed,
        weighIns: [
          { id: 'w-a', date: '2026-11-24', weightKg: 84, isFasted: true, waistCm: 92, createdAt: '2026-11-24T07:00:00Z' },
          { id: 'w-b', date: '2026-11-28', weightKg: 83, isFasted: true, waistCm: 91, createdAt: '2026-11-28T07:00:00Z' },
        ],
        workouts: [
          {
            id: 'wo-prev',
            date: '2026-11-21',
            dayType: 'offday_sat_lower',
            title: 'Prev Sat',
            completed: true,
            cardio: [],
            exercises: [
              {
                exerciseId: 'barbell_back_squat',
                name: 'Barbell Back Squat',
                equipment: 'barbell',
                defaultRestSec: 180,
                sets: [
                  { setNumber: 1, targetRepsMin: 6, targetRepsMax: 8, weightKg: 62.5, reps: 8, completed: true },
                ],
              },
            ],
          },
        ],
      }),
    });

    render(
      <App repository={repo} initialTab="training" initialDate="2026-11-28" />,
    );

    await waitFor(() => {
      expect(screen.getByText('Barbell Back Squat')).toBeInTheDocument();
    });

    // Plate Calculator toggle
    await user.click(
      screen.getByRole('button', { name: 'Plate calculator for Barbell Back Squat' }),
    );
    expect(screen.getByText(/Barbell Plates/)).toBeInTheDocument();

    // Fill Prev
    await user.click(
      screen.getByRole('button', { name: 'Fill previous sets for Barbell Back Squat' }),
    );
    const set1Weight = screen.getByLabelText(
      'Barbell Back Squat Set 1 weight (kg)',
    ) as HTMLInputElement;
    expect(set1Weight.value).toBe('62.5');

    // Add Custom Exercise
    await user.click(
      screen.getByRole('button', { name: 'Add Custom Exercise' }),
    );
    await user.type(screen.getByLabelText('Custom exercise name'), 'Calf Raises');
    await user.click(screen.getByRole('button', { name: 'Add to Session' }));
    await waitFor(() => {
      expect(screen.getByText('Calf Raises')).toBeInTheDocument();
    });

    // Progress tab shows 7d avg line + Waist badge + Streaks card
    await user.click(screen.getByRole('button', { name: 'Progress' }));
    await waitFor(() => {
      expect(screen.getByTestId('moving-avg-weight-line')).toBeInTheDocument();
    });
    expect(screen.getByText('Waist 91 cm')).toBeInTheDocument();
    expect(screen.getByText('Streaks & Strength Progress')).toBeInTheDocument();
  });

  it('filters Quick Add presets by search/category and exports CSV summary in Settings', async () => {
    const user = userEvent.setup();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv-test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const repo = new IndexedDbRepository({
      localStorageKey: 'test_enhancements_presets_csv',
    });

    render(<App repository={repo} initialTab="today" initialDate="2026-11-24" />);
    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2026-11-24')).toBeInTheDocument();
    });

    // Quick Add preset search
    await user.click(screen.getByRole('button', { name: 'Quick Add' }));
    await user.type(screen.getByLabelText('Search food presets'), 'Black Coffee');
    expect(screen.getByText('Black Coffee')).toBeInTheDocument();
    expect(
      screen.queryByText('White Rice (1 cup cooked)'),
    ).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Export CSV Summary in Settings
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(
      screen.getByRole('button', { name: 'Export CSV Summary' }),
    );
    expect(screen.getByText('CSV summary exported.')).toBeInTheDocument();
  });
});
