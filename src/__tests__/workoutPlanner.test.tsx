import { describe, expect, it } from 'vitest';
import {
  buildOfflineSmartWeeklyPlan,
  buildWeeklyWorkoutPrompt,
  parseWeeklyWorkoutPlanPayload,
  summarizeWorkoutHistoryForPlanner,
} from '../services/ai/workoutPlanner';
import type { WorkoutSession } from '../domain/types';

const MOCK_GEMINI_WEEKLY_PLAN = {
  candidates: [
    {
      content: {
        parts: [
          {
            thought: true,
            text: 'Planning 7 days based on dumbbells and bands...',
          },
          {
            text: JSON.stringify({
              goalSummary:
                '4-day balanced dumbbell & band split with 3 active recovery days.',
              days: [
                {
                  dayOfWeek: 1,
                  dayName: 'Monday',
                  focus: 'Lower Body Strength',
                  isRestDay: false,
                  estimatedDurationMin: 40,
                  exercises: [
                    {
                      name: 'Goblet Squat',
                      equipment: 'Adjustable Dumbbells',
                      sets: 3,
                      reps: '10-12',
                    },
                    {
                      name: 'Banded Glute Bridge',
                      equipment: 'Resistance Bands',
                      sets: 3,
                      reps: '15',
                    },
                  ],
                  cardioNote: '15 min brisk incline walk',
                  coachingTip: 'Keep core braced on squats.',
                },
                {
                  dayOfWeek: 2,
                  dayName: 'Tuesday',
                  focus: 'Active Recovery Walk',
                  isRestDay: true,
                  estimatedDurationMin: 20,
                  exercises: [],
                  cardioNote: '20 min easy walk',
                },
                {
                  dayOfWeek: 3,
                  dayName: 'Wednesday',
                  focus: 'Upper Body Push & Pull',
                  isRestDay: false,
                  estimatedDurationMin: 35,
                  exercises: [
                    {
                      name: 'Dumbbell Floor Press',
                      equipment: 'Adjustable Dumbbells',
                      sets: 3,
                      reps: '10-12',
                    },
                  ],
                },
                {
                  dayOfWeek: 4,
                  dayName: 'Thursday',
                  focus: 'Mobility & Rest',
                  isRestDay: true,
                  estimatedDurationMin: 15,
                  exercises: [],
                },
                {
                  dayOfWeek: 5,
                  dayName: 'Friday',
                  focus: 'Full Body Circuit',
                  isRestDay: false,
                  estimatedDurationMin: 35,
                  exercises: [
                    {
                      name: 'Dumbbell Romanian Deadlift',
                      equipment: 'Adjustable Dumbbells',
                      sets: 3,
                      reps: '10-12',
                    },
                  ],
                },
                {
                  dayOfWeek: 6,
                  dayName: 'Saturday',
                  focus: 'Cardio & Core',
                  isRestDay: false,
                  estimatedDurationMin: 30,
                  exercises: [
                    {
                      name: 'Dead Bug',
                      equipment: 'Yoga / Exercise Mat',
                      sets: 3,
                      reps: '12',
                    },
                  ],
                },
                {
                  dayOfWeek: 0,
                  dayName: 'Sunday',
                  focus: 'Rest Day',
                  isRestDay: true,
                  estimatedDurationMin: 0,
                  exercises: [],
                },
              ],
            }),
          },
        ],
      },
    },
  ],
};

describe('AI Weekly Workout Planner Utilities', () => {
  it('builds a Gemini prompt with profile stats, checked equipment, and preferences, and parses 7 days ignoring thought parts', () => {
    const prompt = buildWeeklyWorkoutPrompt({
      profile: {
        name: 'Maria',
        age: 28,
        sex: 'female',
        heightCm: 160,
        activityLevel: 'light',
        startWeightKg: 60,
        startDate: '2026-11-26',
        targetWeightKg: 54,
        targetDate: '2027-05-25',
        caffeineCutoffHour: 18,
      },
      targets: {
        calories: 1450,
        proteinG: 100,
        carbsG: 160,
        fatG: 45,
        weekNumber: 1,
      },
      currentWeightKg: 60,
      availableEquipment: ['Adjustable Dumbbells', 'Resistance Bands'],
      preferences: '35 min home sessions, low impact',
    });

    expect(prompt).toContain('Maria');
    expect(prompt).toContain('Adjustable Dumbbells, Resistance Bands');
    expect(prompt).toContain('35 min home sessions, low impact');

    const parsed = parseWeeklyWorkoutPlanPayload(MOCK_GEMINI_WEEKLY_PLAN, {
      equipmentUsed: ['Adjustable Dumbbells', 'Resistance Bands'],
    });
    expect(parsed.days).toHaveLength(7);
    expect(parsed.days[0].dayName).toBe('Monday');
    expect(parsed.days[0].exercises).toHaveLength(2);
    expect(parsed.days[6].dayName).toBe('Sunday');
  });

  it('uses recent workout history (e.g. Legs & Back today) for 48h recovery scheduling tomorrow and progressive overload targets', () => {
    const legAndBackToday: WorkoutSession = {
      id: 'workout-2026-11-28',
      date: '2026-11-28', // Saturday
      dayType: 'offday_sat_lower',
      title: 'Saturday — Legs & Back',
      completed: true,
      completionStatus: 'completed',
      cardio: [],
      exercises: [
        {
          exerciseId: 'barbell_back_squat',
          name: 'Barbell Back Squat',
          equipment: 'barbell',
          defaultRestSec: 180,
          sets: [
            { setNumber: 1, targetRepsMin: 6, targetRepsMax: 8, weightKg: 60, reps: 8, completed: true },
            { setNumber: 2, targetRepsMin: 6, targetRepsMax: 8, weightKg: 60, reps: 8, completed: true },
            { setNumber: 3, targetRepsMin: 6, targetRepsMax: 8, weightKg: 60, reps: 8, completed: true },
            { setNumber: 4, targetRepsMin: 6, targetRepsMax: 8, weightKg: 60, reps: 8, completed: true },
          ],
        },
        {
          exerciseId: 'barbell_bent_over_row',
          name: 'Barbell Bent-Over Row',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            { setNumber: 1, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 10, completed: true },
            { setNumber: 2, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 10, completed: true },
            { setNumber: 3, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 10, completed: true },
          ],
        },
      ],
    };

    const summary = summarizeWorkoutHistoryForPlanner(
      [legAndBackToday],
      '2026-11-28',
    );
    expect(summary.musclesWorkedToday).toContain('Legs');
    expect(summary.musclesWorkedToday).toContain('Back');
    expect(summary.tomorrowDayName).toBe('Sunday');
    expect(summary.overloadEntries).toHaveLength(2);
    expect(summary.overloadEntries[0].readyForLoadIncrease).toBe(true);
    expect(summary.overloadEntries[0].suggestedWeightKg).toBe(62.5);
    expect(summary.overloadEntries[1].suggestedWeightKg).toBe(52.5);

    const prompt = buildWeeklyWorkoutPrompt({
      profile: {
        name: 'AJ',
        age: 29,
        sex: 'male',
        heightCm: 175,
        activityLevel: 'desk',
        startWeightKg: 84,
        startDate: '2026-11-24',
        targetWeightKg: 65,
        targetDate: '2027-06-15',
        caffeineCutoffHour: 18,
      },
      targets: {
        calories: 1900,
        proteinG: 160,
        carbsG: 180,
        fatG: 60,
        weekNumber: 1,
      },
      currentWeightKg: 84,
      availableEquipment: ['Barbell & Plates', 'Squat Rack', 'Weight Bench', 'Adjustable Dumbbells'],
      workouts: [legAndBackToday],
      referenceDate: '2026-11-28',
    });

    expect(prompt).toContain('Today is Saturday (2026-11-28)');
    expect(prompt).toContain('Sunday (2026-11-29)');
    expect(prompt).toContain('Legs, Back');
    expect(prompt).toContain('62.5 kg');
    expect(prompt).toContain('52.5 kg');

    // Offline smart plan also rotates tomorrow (Sunday) away from Legs & Back to Upper Push & Core
    // and attaches 62.5 kg overload to Barbell Back Squat on Saturday
    const offlinePlan = buildOfflineSmartWeeklyPlan({
      profile: {
        name: 'AJ',
        age: 29,
        sex: 'male',
        heightCm: 175,
        activityLevel: 'desk',
        startWeightKg: 84,
        startDate: '2026-11-24',
        targetWeightKg: 65,
        targetDate: '2027-06-15',
        caffeineCutoffHour: 18,
      },
      targets: {
        calories: 1900,
        proteinG: 160,
        carbsG: 180,
        fatG: 60,
        weekNumber: 1,
      },
      currentWeightKg: 84,
      availableEquipment: ['Barbell & Plates', 'Squat Rack', 'Weight Bench', 'Adjustable Dumbbells'],
      workouts: [legAndBackToday],
      referenceDate: '2026-11-28',
    });

    const sunday = offlinePlan.days.find((d) => d.dayOfWeek === 0)!;
    expect(sunday.focus).toContain('Upper Body Push & Core');
    expect(
      sunday.exercises.some((ex) => /row|squat|deadlift/i.test(ex.name)),
    ).toBe(false);

    const saturday = offlinePlan.days.find((d) => d.dayOfWeek === 6)!;
    const squat = saturday.exercises.find((ex) =>
      ex.name.includes('Barbell Back Squat'),
    );
    expect(squat?.targetWeightKg).toBe(62.5);
  });
});
