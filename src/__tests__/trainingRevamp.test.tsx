import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import type { WorkoutSession } from '../domain/types';
import { DEFAULT_WORKOUT_PRESETS } from '../domain/workoutPresets';
import { IndexedDbRepository } from '../services/storage';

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

afterEach(() => {
  localStorage.clear();
});

describe('Training Tab Revamp Integration', () => {
  it('removes AI Weekly Plan and renders the 4-tab layout (Daily, Schedule, Presets, PRs)', async () => {
    const user = userEvent.setup();
    const repo = new IndexedDbRepository({
      localStorageKey: 'test_training_revamp_tabs',
    });

    render(
      <App repository={repo} initialTab="training" initialDate="2026-12-03" />,
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    // AI Weekly Plan tab must be absent
    expect(
      screen.queryByRole('tab', { name: /AI Weekly Plan/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/AI Weekly Plan/i)).not.toBeInTheDocument();

    // Verify exact 4-tab layout inside Training view sections
    const tablist = screen.getByRole('tablist', {
      name: 'Training view sections',
    });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Daily',
      'Schedule',
      'Presets',
      'PRs',
    ]);
    expect(within(tablist).getByRole('tab', { name: 'Daily' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Switch through each tab cleanly
    await user.click(within(tablist).getByRole('tab', { name: 'Schedule' }));
    expect(
      screen.getByRole('region', { name: 'Monthly Workout Agenda' }),
    ).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Presets' }));
    expect(
      screen.getByRole('heading', { name: 'Workout Presets' }),
    ).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'PRs' }));
    expect(
      screen.getByRole('heading', { name: 'PR Tracker & Weight Progression' }),
    ).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Daily' }));
    expect(screen.getByLabelText('Training date')).toHaveValue('2026-12-03');
  });

  it('supports Google Calendar Monthly Schedule navigation, PresetPickerModal filtering, status toggles, filter pills, opening into Daily Log, and persistence across remount', async () => {
    const user = userEvent.setup();
    const storageKey = 'test_training_revamp_schedule';
    const repo = new IndexedDbRepository({ localStorageKey: storageKey });

    const { unmount } = render(
      <App repository={repo} initialTab="training" initialDate="2026-12-03" />,
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    // Switch to Schedule tab
    await user.click(screen.getByRole('tab', { name: 'Schedule' }));
    const agenda = screen.getByRole('region', {
      name: 'Monthly Workout Agenda',
    });

    // Renders current month & week headers
    expect(
      within(agenda).getByRole('heading', { name: 'December 2026' }),
    ).toBeInTheDocument();
    expect(within(agenda).getByText('Dec 1 – Dec 6')).toBeInTheDocument();
    expect(within(agenda).getByText('Dec 7 – Dec 13')).toBeInTheDocument();

    // Month navigation: Previous month -> Next month -> Today -> back to December 2026
    await user.click(
      within(agenda).getByRole('button', { name: 'Previous month' }),
    );
    expect(
      within(agenda).getByRole('heading', { name: 'November 2026' }),
    ).toBeInTheDocument();

    await user.click(
      within(agenda).getByRole('button', { name: 'Next month' }),
    );
    expect(
      within(agenda).getByRole('heading', { name: 'December 2026' }),
    ).toBeInTheDocument();

    const now = new Date();
    const expectedTodayMonth = `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;
    await user.click(within(agenda).getByRole('button', { name: 'Today' }));
    expect(
      within(agenda).getByRole('heading', { name: expectedTodayMonth }),
    ).toBeInTheDocument();

    // Navigate back to December 2026 if Today isn't already December 2026
    const monthDiff =
      (2026 - now.getFullYear()) * 12 + (11 - now.getMonth());
    const stepButtonName = monthDiff >= 0 ? 'Next month' : 'Previous month';
    for (let i = 0; i < Math.abs(monthDiff); i++) {
      await user.click(
        within(agenda).getByRole('button', { name: stepButtonName }),
      );
    }
    expect(
      within(agenda).getByRole('heading', { name: 'December 2026' }),
    ).toBeInTheDocument();

    // Click "+ Pick Workout" on an open weekday (Thursday 2026-12-03)
    await user.click(
      within(agenda).getByRole('button', {
        name: 'Pick workout for 2026-12-03',
      }),
    );

    const modal = await screen.findByRole('dialog');
    expect(
      within(modal).getByText('Pick Workout · 2026-12-03'),
    ).toBeInTheDocument();

    // Filter by Type (Upper Body) and Focus Subtype (Functional)
    const typeGroup = within(modal).getByRole('group', {
      name: 'Filter by workout type',
    });
    const focusGroup = within(modal).getByRole('group', {
      name: 'Filter by focus subtype',
    });

    await user.click(
      within(typeGroup).getByRole('button', { name: 'Upper Body' }),
    );
    await user.click(
      within(focusGroup).getByRole('button', { name: 'Functional' }),
    );

    expect(
      within(modal).getByText('Upper Body Functional Athletic'),
    ).toBeInTheDocument();
    expect(
      within(modal).queryByText('Lower Body Hypertrophy'),
    ).not.toBeInTheDocument();

    // Select the preset
    await user.click(
      within(modal).getByRole('button', { name: /Use Preset/i }),
    );

    // Confirmation banner and scheduled event card render
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Scheduled Upper Body Functional Athletic for 2026-12-03',
    );
    expect(
      within(agenda).getByText('Upper Body Functional Athletic'),
    ).toBeInTheDocument();

    // Schedule a second open weekday (Friday 2026-12-04) with Lower Body + Strength & Power (stays Planned)
    await user.click(
      within(agenda).getByRole('button', {
        name: 'Pick workout for 2026-12-04',
      }),
    );
    const modal2 = await screen.findByRole('dialog');
    const typeGroup2 = within(modal2).getByRole('group', {
      name: 'Filter by workout type',
    });
    const focusGroup2 = within(modal2).getByRole('group', {
      name: 'Filter by focus subtype',
    });
    await user.click(
      within(typeGroup2).getByRole('button', { name: 'Lower Body' }),
    );
    await user.click(
      within(focusGroup2).getByRole('button', { name: 'Strength & Power' }),
    );
    expect(
      within(modal2).getByText('Lower Body Strength & Power'),
    ).toBeInTheDocument();
    await user.click(
      within(modal2).getByRole('button', { name: /Use Preset/i }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      within(agenda).getByText('Lower Body Strength & Power'),
    ).toBeInTheDocument();

    // Toggle status on 2026-12-03: Partial -> Done
    await user.click(
      within(agenda).getByRole('button', {
        name: 'Mark 2026-12-03 as Partial',
      }),
    );
    await waitFor(() => {
      expect(
        within(agenda).getByRole('button', {
          name: 'Mark 2026-12-03 as Partial',
        }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(
      within(agenda).getByRole('button', { name: 'Mark 2026-12-03 as Done' }),
    );
    await waitFor(() => {
      expect(
        within(agenda).getByRole('button', { name: 'Mark 2026-12-03 as Done' }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    // Verify filter pills: Workouts Only, Completed, Planned, All Days
    const filterGroup = within(agenda).getByRole('group', {
      name: 'Filter monthly workout days',
    });

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Workouts Only' }),
    );
    expect(
      within(agenda).getByText('Upper Body Functional Athletic'),
    ).toBeInTheDocument();
    expect(
      within(agenda).getByText('Lower Body Strength & Power'),
    ).toBeInTheDocument();
    expect(
      within(agenda).queryByText('Open / Rest Day'),
    ).not.toBeInTheDocument();

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Completed' }),
    );
    expect(
      within(agenda).getByText('Upper Body Functional Athletic'),
    ).toBeInTheDocument();
    expect(
      within(agenda).queryByText('Lower Body Strength & Power'),
    ).not.toBeInTheDocument();

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Planned' }),
    );
    expect(
      within(agenda).queryByText('Upper Body Functional Athletic'),
    ).not.toBeInTheDocument();
    expect(
      within(agenda).getByText('Lower Body Strength & Power'),
    ).toBeInTheDocument();

    await user.click(
      within(filterGroup).getByRole('button', { name: 'All Days' }),
    );
    expect(
      within(agenda).getAllByText('Open / Rest Day').length,
    ).toBeGreaterThan(0);

    // Open 2026-12-03 workout into Daily Log — renders preset exercises instead of Workday Recovery card
    await user.click(
      within(agenda).getByRole('button', {
        name: 'Open Log for 2026-12-03',
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Upper Body Functional Athletic' }),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Training date')).toHaveValue('2026-12-03');
    expect(screen.getByText('Single-Arm Dumbbell Row')).toBeInTheDocument();
    expect(
      screen.getByText('Half-Kneeling Dumbbell Press'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Active Recovery & Sleep Priority'),
    ).not.toBeInTheDocument();

    // Remount and verify scheduled workout & Done status persist
    unmount();
    const repo2 = new IndexedDbRepository({ localStorageKey: storageKey });
    render(
      <App repository={repo2} initialTab="training" initialDate="2026-12-03" />,
    );
    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    expect(
      screen.getByRole('heading', { name: 'Upper Body Functional Athletic' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Single-Arm Dumbbell Row')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Schedule' }));
    const agendaAfterRemount = screen.getByRole('region', {
      name: 'Monthly Workout Agenda',
    });
    expect(
      within(agendaAfterRemount).getByRole('button', {
        name: 'Mark 2026-12-03 as Done',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(agendaAfterRemount).getByText('Lower Body Strength & Power'),
    ).toBeInTheDocument();
  });

  it('browses 3 types × 5 focus subtypes, creates/edits/duplicates/deletes presets, persists across remount, and resets defaults', async () => {
    const user = userEvent.setup();
    const storageKey = 'test_training_revamp_presets';
    const repo = new IndexedDbRepository({ localStorageKey: storageKey });

    const { unmount } = render(
      <App repository={repo} initialTab="training" initialDate="2026-12-03" />,
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: 'Presets' }));

    const typeGroup = screen.getByRole('group', {
      name: 'Filter presets by workout type',
    });
    const focusGroup = screen.getByRole('group', {
      name: 'Filter presets by focus subtype',
    });

    // Verify all 3 workout types filter properly
    for (const typeLabel of ['Upper Body', 'Lower Body', 'Accessories']) {
      await user.click(
        within(typeGroup).getByRole('button', { name: typeLabel }),
      );
      expect(screen.getByText(/Showing 5 of 15 presets/i)).toBeInTheDocument();
    }
    await user.click(within(typeGroup).getByRole('button', { name: 'All' }));

    // Verify all 5 focus subtypes filter properly
    for (const focusLabel of [
      /Muscle Building/i,
      /Functional/i,
      /Strength & Power/i,
      /Endurance & Conditioning/i,
      /Mobility & Prehab/i,
    ]) {
      await user.click(
        within(focusGroup).getByRole('button', { name: focusLabel }),
      );
      expect(screen.getByText(/Showing 3 of 15 presets/i)).toBeInTheDocument();
    }
    await user.click(
      within(focusGroup).getByRole('button', { name: 'All Focuses' }),
    );
    expect(screen.getByText(/Showing 15 of 15 presets/i)).toBeInTheDocument();

    // Create a new custom preset with 2 custom exercises
    await user.click(screen.getByRole('button', { name: '+ New Preset' }));
    const createModal = await screen.findByRole('dialog');

    await user.type(
      within(createModal).getByLabelText('Preset name'),
      'Custom Grip & Core Flow',
    );
    await user.selectOptions(
      within(createModal).getByLabelText('Preset type'),
      'accessories',
    );
    await user.selectOptions(
      within(createModal).getByLabelText('Preset focus subtype'),
      'functional',
    );
    await user.clear(
      within(createModal).getByLabelText('Estimated duration (min)'),
    );
    await user.type(
      within(createModal).getByLabelText('Estimated duration (min)'),
      '28',
    );
    await user.type(
      within(createModal).getByLabelText('Preset description'),
      'Targeted carries and hollow holds.',
    );

    await user.type(
      within(createModal).getByLabelText('Exercise 1 name'),
      'Suitcase Dumbbell Carry',
    );
    await user.selectOptions(
      within(createModal).getByLabelText('Exercise 1 equipment'),
      'dumbbell',
    );
    await user.click(
      within(createModal).getByRole('button', { name: '+ Add Exercise' }),
    );
    await user.type(
      within(createModal).getByLabelText('Exercise 2 name'),
      'Hollow Body Hold',
    );
    await user.selectOptions(
      within(createModal).getByLabelText('Exercise 2 equipment'),
      'bodyweight',
    );

    await user.click(
      within(createModal).getByRole('button', { name: 'Save Preset' }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Created preset "Custom Grip & Core Flow".',
    );
    expect(
      screen.getByRole('heading', { name: 'Custom Grip & Core Flow' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Suitcase Dumbbell Carry')).toBeInTheDocument();

    // Edit an existing built-in preset (Upper Body Hypertrophy)
    const builtInCard = screen
      .getByRole('heading', { name: 'Upper Body Hypertrophy' })
      .closest('article')!;
    await user.click(
      within(builtInCard).getByRole('button', { name: 'Edit' }),
    );

    const editModal = await screen.findByRole('dialog');
    const nameInput = within(editModal).getByLabelText('Preset name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Upper Body Hypertrophy Pro');
    await user.click(
      within(editModal).getByRole('button', { name: 'Save Preset' }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole('heading', { name: 'Upper Body Hypertrophy Pro' }),
    ).toBeInTheDocument();

    // Duplicate the custom preset
    const customCard = screen
      .getByRole('heading', { name: 'Custom Grip & Core Flow' })
      .closest('article')!;
    await user.click(
      within(customCard).getByRole('button', { name: 'Duplicate' }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: 'Custom Grip & Core Flow (Copy)',
        }),
      ).toBeInTheDocument();
    });

    // Delete the duplicated custom preset via 2-step confirm
    const duplicateCard = screen
      .getByRole('heading', { name: 'Custom Grip & Core Flow (Copy)' })
      .closest('article')!;
    await user.click(
      within(duplicateCard).getByRole('button', { name: 'Delete' }),
    );
    await user.click(
      within(duplicateCard).getByRole('button', { name: 'Confirm Delete' }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', {
          name: 'Custom Grip & Core Flow (Copy)',
        }),
      ).not.toBeInTheDocument();
    });

    // Remount and verify custom preset + edited built-in preset persisted
    unmount();
    const repo2 = new IndexedDbRepository({ localStorageKey: storageKey });
    render(
      <App repository={repo2} initialTab="training" initialDate="2026-12-03" />,
    );
    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: 'Presets' }));
    expect(
      screen.getByRole('heading', { name: 'Custom Grip & Core Flow' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Upper Body Hypertrophy Pro' }),
    ).toBeInTheDocument();

    // Restore built-in defaults via Reset Defaults -> Confirm Reset
    await user.click(screen.getByRole('button', { name: 'Reset Defaults' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Reset' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Restored built-in workout presets.',
      );
    });
    expect(
      screen.getByRole('heading', { name: 'Upper Body Hypertrophy' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Upper Body Hypertrophy Pro' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Custom Grip & Core Flow' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        `Showing ${DEFAULT_WORKOUT_PRESETS.length} of ${DEFAULT_WORKOUT_PRESETS.length} presets`,
      ),
    ).toBeInTheDocument();
  }, 30_000);

  it('tracks PRs & weight progression in PRs tab, expands history, jumps to last session date, and shows inline WorkoutLogger progression cues', async () => {
    const user = userEvent.setup();
    const storageKey = 'test_training_revamp_prs';
    const repo = new IndexedDbRepository({ localStorageKey: storageKey });
    await repo.initializeIfNeeded();

    const earlierSquatSession: WorkoutSession = {
      id: 'workout-2026-11-21',
      date: '2026-11-21',
      dayType: 'offday_sat_lower',
      title: 'Saturday — Lower & Incline Walk',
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
            { setNumber: 1, targetRepsMin: 6, targetRepsMax: 8, weightKg: 55, reps: 6, completed: true },
            { setNumber: 2, targetRepsMin: 6, targetRepsMax: 8, weightKg: 55, reps: 6, completed: true },
            { setNumber: 3, targetRepsMin: 6, targetRepsMax: 8, weightKg: 55, reps: 6, completed: true },
            { setNumber: 4, targetRepsMin: 6, targetRepsMax: 8, weightKg: 55, reps: 6, completed: true },
          ],
        },
      ],
    };

    const topRepsSquatSession: WorkoutSession = {
      id: 'workout-2026-11-28',
      date: '2026-11-28',
      dayType: 'offday_sat_lower',
      title: 'Saturday — Lower & Incline Walk',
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
          exerciseId: 'barbell_rdl',
          name: 'Barbell Romanian Deadlift',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            { setNumber: 1, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 8, completed: true },
            { setNumber: 2, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 8, completed: true },
            { setNumber: 3, targetRepsMin: 8, targetRepsMax: 10, weightKg: 50, reps: 8, completed: true },
          ],
        },
      ],
    };

    await repo.upsertWorkout(earlierSquatSession);
    await repo.upsertWorkout(topRepsSquatSession);

    // Render on a later Saturday (2026-12-05) which includes Barbell Back Squat
    render(
      <App repository={repo} initialTab="training" initialDate="2026-12-05" />,
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    // Verify inline PR & weight progression cues inside WorkoutLogger on 2026-12-05
    const squatLoggerCard = screen
      .getByRole('heading', { name: 'Barbell Back Squat' })
      .closest('article')!;
    expect(within(squatLoggerCard).getByText('PR: 60 kg × 8')).toBeInTheDocument();
    expect(within(squatLoggerCard).getByText('Try 62.5 kg ↑')).toBeInTheDocument();

    // Switch to PRs tab
    await user.click(screen.getByRole('tab', { name: 'PRs' }));

    const squatPrCard = screen
      .getByRole('heading', { name: 'Barbell Back Squat' })
      .closest('article')!;
    expect(within(squatPrCard).getByText('60 kg × 8')).toBeInTheDocument();
    expect(within(squatPrCard).getByText('76 kg')).toBeInTheDocument();
    expect(
      within(squatPrCard).getByText('Ready to Progress'),
    ).toBeInTheDocument();
    expect(
      within(squatPrCard).getByText('Next: 62.5 kg (+2.5 kg)'),
    ).toBeInTheDocument();

    // Filter by Ready to Progress — Squat stays visible, RDL (Build Reps) is hidden
    const prFilterGroup = screen.getByRole('group', {
      name: 'Filter tracked lifts',
    });
    await user.click(
      within(prFilterGroup).getByRole('button', { name: 'Ready to Progress' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Barbell Back Squat' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Barbell Romanian Deadlift' }),
    ).not.toBeInTheDocument();

    // Expand History (2) and verify session breakdown
    const historyBtn = within(squatPrCard).getByRole('button', {
      name: /History \(2\)/i,
    });
    await user.click(historyBtn);
    expect(historyBtn).toHaveAttribute('aria-expanded', 'true');
    expect(within(squatPrCard).getByText('Recent Sessions')).toBeInTheDocument();
    expect(within(squatPrCard).getByText('55 kg × 6')).toBeInTheDocument();
    expect(within(squatPrCard).getByText('2026-11-21')).toBeInTheDocument();

    // Clicking the last session date button jumps straight to that workout date in Daily Log
    await user.click(
      within(squatPrCard).getByRole('button', { name: '2026-11-28' }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Training date')).toHaveValue('2026-11-28');
    });
    expect(
      screen.getByRole('tab', { name: 'Daily' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('heading', { name: 'Barbell Back Squat' }),
    ).toBeInTheDocument();
  });

  it('provides a body-part categorized dropdown in Add Custom Exercise that auto-fills details and preserves canonical exerciseId', async () => {
    const user = userEvent.setup();
    const storageKey = 'test_training_body_part_dropdown';
    const repo = new IndexedDbRepository({ localStorageKey: storageKey });
    render(
      <App repository={repo} initialTab="training" initialDate="2026-11-28" />,
    );
    await waitFor(() => {
      expect(
        screen.queryByText('Loading fitness data...'),
      ).not.toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: 'Add Custom Exercise' }),
    );

    const dropdown = screen.getByLabelText('Choose exercise by body part');
    const optgroups = Array.from(dropdown.querySelectorAll('optgroup')).map(
      (g) => g.getAttribute('label'),
    );
    expect(optgroups).toEqual(
      expect.arrayContaining([
        'Chest',
        'Back',
        'Shoulders & Traps',
        'Biceps & Forearms',
        'Triceps',
        'Quads',
        'Hamstrings & Glutes',
        'Calves',
        'Core & Abs',
      ]),
    );

    await user.selectOptions(dropdown, 'db_bicep_curl');

    expect(screen.getByLabelText('Custom exercise name')).toHaveValue(
      'Dumbbell Bicep Curl',
    );
    expect(screen.getByLabelText('Custom exercise equipment')).toHaveValue(
      'dumbbell',
    );
    expect(screen.getByLabelText('Custom exercise sets')).toHaveValue(3);
    expect(screen.getByLabelText('Custom exercise min reps')).toHaveValue(10);
    expect(screen.getByLabelText('Custom exercise max reps')).toHaveValue(12);

    await user.click(screen.getByRole('button', { name: 'Add to Session' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Dumbbell Bicep Curl' }),
      ).toBeInTheDocument();
    });

    const persisted = await repo.getState();
    const session = persisted.workouts.find((w) => w.date === '2026-11-28');
    expect(
      session?.exercises.some(
        (ex) =>
          ex.exerciseId === 'db_bicep_curl' &&
          ex.name === 'Dumbbell Bicep Curl',
      ),
    ).toBe(true);
  });
});
