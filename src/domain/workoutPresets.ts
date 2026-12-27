import type {
  ExerciseLog,
  ExerciseSetLog,
  IsoDate,
  WorkoutDayType,
  WorkoutFocusSubtype,
  WorkoutPreset,
  WorkoutPresetCategory,
  WorkoutSession,
} from './types';

export interface WorkoutPresetCategoryMeta {
  id: WorkoutPresetCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export interface WorkoutFocusSubtypeMeta {
  id: WorkoutFocusSubtype;
  label: string;
  shortLabel: string;
  description: string;
  isSuggested?: boolean;
}

export const WORKOUT_PRESET_CATEGORIES: readonly WorkoutPresetCategoryMeta[] = [
  {
    id: 'upper_body',
    label: 'Upper Body',
    shortLabel: 'Upper',
    description: 'Chest, back, shoulders, and upper-body pushing & pulling splits.',
  },
  {
    id: 'lower_body',
    label: 'Lower Body',
    shortLabel: 'Lower',
    description: 'Quads, hamstrings, glutes, and lower-body strength & unilateral work.',
  },
  {
    id: 'accessories',
    label: 'Accessories',
    shortLabel: 'Accessories',
    description: 'Arms, delts, core stability, grip, calves, and targeted joint prehab.',
  },
];

export const WORKOUT_FOCUS_SUBTYPES: readonly WorkoutFocusSubtypeMeta[] = [
  {
    id: 'muscle_building',
    label: 'Muscle Building',
    shortLabel: 'Hypertrophy',
    description: 'Moderate-to-high volume in the 8–15 rep range to drive lean muscle growth.',
  },
  {
    id: 'functional',
    label: 'Functional',
    shortLabel: 'Functional',
    description: 'Unilateral, multi-planar, and core-braced patterns for athletic carryover.',
  },
  {
    id: 'strength_power',
    label: 'Strength & Power',
    shortLabel: 'Strength',
    description: 'Heavier compound lifts at lower reps with full rest to build peak force.',
    isSuggested: true,
  },
  {
    id: 'endurance_conditioning',
    label: 'Endurance & Conditioning',
    shortLabel: 'Endurance',
    description: 'Higher-rep density work with crisp rest periods to boost stamina and work capacity.',
    isSuggested: true,
  },
  {
    id: 'mobility_recovery',
    label: 'Mobility & Prehab',
    shortLabel: 'Mobility',
    description: 'Controlled joint range-of-motion, stabilization, and recovery drills.',
    isSuggested: true,
  },
];

export const DEFAULT_WORKOUT_PRESETS: WorkoutPreset[] = [
  // =========================================================================
  // UPPER BODY (5 focus subtypes)
  // =========================================================================
  {
    id: 'preset-upper-muscle',
    name: 'Upper Body Hypertrophy',
    category: 'upper_body',
    focus: 'muscle_building',
    description:
      'Balanced push/pull hypertrophy session targeting chest, upper back, and shoulders.',
    estimatedDurationMin: 50,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'barbell_bench_press',
        name: 'Barbell Bench Press',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 120,
        notes: 'Controlled 2-sec eccentric; pause lightly at chest.',
      },
      {
        exerciseId: 'barbell_bent_over_row',
        name: 'Barbell Bent-Over Row',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 120,
        notes: 'Brace core and pull toward lower ribs without swinging.',
      },
      {
        exerciseId: 'incline_db_press',
        name: 'Incline Dumbbell Press',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: '30° bench angle for upper chest focus.',
      },
      {
        exerciseId: 'db_shoulder_press',
        name: 'Dumbbell Shoulder Press',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_lateral_raise',
        name: 'Dumbbell Lateral Raise',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
      },
    ],
  },
  {
    id: 'preset-upper-functional',
    name: 'Upper Body Functional Athletic',
    category: 'upper_body',
    focus: 'functional',
    description:
      'Unilateral pressing, pulling, and anti-rotation upper-body work for real-world stability.',
    estimatedDurationMin: 40,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'single_arm_db_row',
        name: 'Single-Arm Dumbbell Row',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Reps per side; keep hips square to the floor.',
      },
      {
        exerciseId: 'half_kneeling_db_press',
        name: 'Half-Kneeling Dumbbell Press',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 90,
        notes: 'Squeeze rear glute and lock ribs down.',
      },
      {
        exerciseId: 'push_up',
        name: 'Tempo Push-Up',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
        notes: '3-sec lowering phase, crisp lockout at top.',
      },
      {
        exerciseId: 'renegade_row',
        name: 'Dumbbell Renegade Row',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 90,
        notes: 'Reps per arm; minimize hip rotation.',
      },
    ],
  },
  {
    id: 'preset-upper-strength',
    name: 'Upper Body Strength & Power',
    category: 'upper_body',
    focus: 'strength_power',
    description:
      'Heavy compound barbell pressing and rowing with full recovery between sets.',
    estimatedDurationMin: 55,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'barbell_bench_press',
        name: 'Barbell Bench Press',
        equipment: 'barbell',
        sets: 5,
        targetRepsMin: 4,
        targetRepsMax: 6,
        defaultRestSec: 180,
        notes: 'Drive feet into floor; aim for clean bar speed.',
      },
      {
        exerciseId: 'barbell_bent_over_row',
        name: 'Barbell Bent-Over Row',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 5,
        targetRepsMax: 7,
        defaultRestSec: 180,
      },
      {
        exerciseId: 'barbell_overhead_press',
        name: 'Barbell Overhead Press',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 5,
        targetRepsMax: 6,
        defaultRestSec: 180,
        notes: 'Strict standing press; brace abs and glutes.',
      },
      {
        exerciseId: 'close_grip_barbell_bench',
        name: 'Close-Grip Barbell Bench Press',
        equipment: 'barbell',
        sets: 3,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
      },
    ],
  },
  {
    id: 'preset-upper-endurance',
    name: 'Upper Body Endurance & Density',
    category: 'upper_body',
    focus: 'endurance_conditioning',
    description:
      'Higher-rep upper-body stamina session to build muscular endurance and conditioning.',
    estimatedDurationMin: 35,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'incline_db_press',
        name: 'Incline Dumbbell Press',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 18,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_bent_over_row',
        name: 'Dumbbell Bent-Over Row',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 18,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'push_up',
        name: 'Push-Up',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 20,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_thruster',
        name: 'Dumbbell Thruster',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
        notes: 'Smooth squat-to-press rhythm; steady breathing.',
      },
    ],
  },
  {
    id: 'preset-upper-mobility',
    name: 'Upper Body Mobility & Prehab',
    category: 'upper_body',
    focus: 'mobility_recovery',
    description:
      'Shoulder health, scapular control, and thoracic mobility sequence for recovery days.',
    estimatedDurationMin: 25,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'scapular_wall_slide',
        name: 'Scapular Wall Slide',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Keep lower back and wrists flush against the wall.',
      },
      {
        exerciseId: 'prone_ytw_raise',
        name: 'Prone Y-T-W Raise',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Hold each top position for 2 seconds.',
      },
      {
        exerciseId: 'db_external_rotation',
        name: 'Side-Lying Dumbbell External Rotation',
        equipment: 'dumbbell',
        sets: 2,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
        notes: 'Light weight; elbow pinned gently to side.',
      },
      {
        exerciseId: 'thoracic_open_book',
        name: 'Thoracic Open-Book Rotation',
        equipment: 'bodyweight',
        sets: 2,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Exhale as top shoulder opens toward the floor.',
      },
    ],
  },

  // =========================================================================
  // LOWER BODY (5 focus subtypes)
  // =========================================================================
  {
    id: 'preset-lower-muscle',
    name: 'Lower Body Hypertrophy',
    category: 'lower_body',
    focus: 'muscle_building',
    description:
      'Complete quad, hamstring, and glute volume block built around squats and hinge work.',
    estimatedDurationMin: 50,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'barbell_back_squat',
        name: 'Barbell Back Squat',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 120,
        notes: 'Full depth with braced core and controlled descent.',
      },
      {
        exerciseId: 'barbell_rdl',
        name: 'Barbell Romanian Deadlift',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 120,
        notes: 'Push hips back until deep hamstring stretch.',
      },
      {
        exerciseId: 'db_bulgarian_split_squat',
        name: 'Dumbbell Bulgarian Split Squat',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Reps per leg; slight forward torso lean for glutes.',
      },
      {
        exerciseId: 'db_goblet_squat',
        name: 'Dumbbell Goblet Squat',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
      },
    ],
  },
  {
    id: 'preset-lower-functional',
    name: 'Lower Body Functional & Unilateral',
    category: 'lower_body',
    focus: 'functional',
    description:
      'Single-leg balance, hip stability, and athletic lower-body mechanics.',
    estimatedDurationMin: 40,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'db_goblet_squat',
        name: 'Dumbbell Goblet Squat',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Keep torso upright and knees tracking over toes.',
      },
      {
        exerciseId: 'db_reverse_lunge',
        name: 'Dumbbell Reverse Lunge',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Reps per leg; drive up through front mid-foot.',
      },
      {
        exerciseId: 'single_leg_db_rdl',
        name: 'Single-Leg Dumbbell RDL',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 90,
        notes: 'Keep hips level; soft knee bend on standing leg.',
      },
      {
        exerciseId: 'db_step_up',
        name: 'Dumbbell Step-Up',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Control the lowering phase without pushing off back foot.',
      },
    ],
  },
  {
    id: 'preset-lower-strength',
    name: 'Lower Body Strength & Power',
    category: 'lower_body',
    focus: 'strength_power',
    description:
      'Heavy bilateral lower-body compounds to push maximal squat and hinge strength.',
    estimatedDurationMin: 55,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'barbell_back_squat',
        name: 'Barbell Back Squat',
        equipment: 'barbell',
        sets: 5,
        targetRepsMin: 4,
        targetRepsMax: 6,
        defaultRestSec: 180,
        notes: 'Take full rest; focus on explosive drive out of the hole.',
      },
      {
        exerciseId: 'barbell_deadlift',
        name: 'Barbell Deadlift',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 4,
        targetRepsMax: 5,
        defaultRestSec: 180,
        notes: 'Reset brace between every rep; keep bar close to shins.',
      },
      {
        exerciseId: 'barbell_rdl',
        name: 'Barbell Romanian Deadlift',
        equipment: 'barbell',
        sets: 3,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
      },
      {
        exerciseId: 'barbell_hip_thrust',
        name: 'Barbell Hip Thrust',
        equipment: 'barbell',
        sets: 3,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
        notes: 'Pause 1 sec at full glute lockout.',
      },
    ],
  },
  {
    id: 'preset-lower-endurance',
    name: 'Lower Body Endurance & Conditioning',
    category: 'lower_body',
    focus: 'endurance_conditioning',
    description:
      'High-rep lower-body work to build leg stamina, glute endurance, and metabolic output.',
    estimatedDurationMin: 35,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'db_goblet_squat',
        name: 'Dumbbell Goblet Squat',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 20,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'walking_db_lunge',
        name: 'Dumbbell Walking Lunge',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 14,
        targetRepsMax: 16,
        defaultRestSec: 90,
        notes: 'Total alternating steps per set.',
      },
      {
        exerciseId: 'db_rdl',
        name: 'Dumbbell Romanian Deadlift',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 18,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'bodyweight_glute_bridge',
        name: 'Bodyweight Glute Bridge',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 18,
        targetRepsMax: 20,
        defaultRestSec: 90,
      },
    ],
  },
  {
    id: 'preset-lower-mobility',
    name: 'Lower Body Mobility & Hip Prehab',
    category: 'lower_body',
    focus: 'mobility_recovery',
    description:
      'Hip internal/external rotation, ankle dorsiflexion, and gentle glute activation.',
    estimatedDurationMin: 25,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'hip_90_90_switch',
        name: '90/90 Hip Mobility Switch',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Move slowly without collapsing posture.',
      },
      {
        exerciseId: 'cossack_squat',
        name: 'Assisted Cossack Squat',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 8,
        targetRepsMax: 10,
        defaultRestSec: 90,
        notes: 'Keep heel planted on working leg.',
      },
      {
        exerciseId: 'ankle_dorsiflexion_rock',
        name: 'Kneeling Ankle Dorsiflexion Rock',
        equipment: 'bodyweight',
        sets: 2,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
        notes: 'Drive knee past toes while keeping heel glued down.',
      },
      {
        exerciseId: 'single_leg_glute_bridge',
        name: 'Single-Leg Glute Bridge',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Reps per leg; hold 2 sec at top.',
      },
    ],
  },

  // =========================================================================
  // ACCESSORIES (5 focus subtypes)
  // =========================================================================
  {
    id: 'preset-accessories-muscle',
    name: 'Arms, Delts & Calves Hypertrophy',
    category: 'accessories',
    focus: 'muscle_building',
    description:
      'Targeted isolation volume for biceps, triceps, side/rear delts, and calves.',
    estimatedDurationMin: 35,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'db_bicep_curl',
        name: 'Dumbbell Bicep Curl',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_overhead_tricep_ext',
        name: 'Dumbbell Overhead Tricep Extension',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_lateral_raise',
        name: 'Dumbbell Lateral Raise',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_rear_delt_fly',
        name: 'Dumbbell Rear Delt Fly',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'standing_db_calf_raise',
        name: 'Standing Dumbbell Calf Raise',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 12,
        targetRepsMax: 15,
        defaultRestSec: 90,
        notes: 'Full stretch at bottom, 1-sec pause at top.',
      },
    ],
  },
  {
    id: 'preset-accessories-functional',
    name: 'Core, Carry & Grip Functional',
    category: 'accessories',
    focus: 'functional',
    description:
      'Loaded carries, anti-extension core control, and grip resilience.',
    estimatedDurationMin: 30,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'db_farmer_carry',
        name: 'Dumbbell Farmer Carry',
        equipment: 'dumbbell',
        sets: 4,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Log 10–12 reps as ~30–40m controlled laps with tall posture.',
      },
      {
        exerciseId: 'dead_bug',
        name: 'Controlled Dead Bug',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Keep lower back pressed firmly into the floor.',
      },
      {
        exerciseId: 'side_plank_hip_lift',
        name: 'Side Plank Hip Lift',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Reps per side.',
      },
      {
        exerciseId: 'db_hammer_curl',
        name: 'Dumbbell Hammer Curl',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
    ],
  },
  {
    id: 'preset-accessories-strength',
    name: 'Heavy Arms, Traps & Grip Strength',
    category: 'accessories',
    focus: 'strength_power',
    description:
      'Lower-rep, heavier barbell and dumbbell accessory lifts to reinforce lockout and grip.',
    estimatedDurationMin: 40,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'barbell_curl',
        name: 'Barbell Bicep Curl',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
      },
      {
        exerciseId: 'barbell_skull_crusher',
        name: 'Barbell Skull Crusher',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
      },
      {
        exerciseId: 'barbell_shrug',
        name: 'Barbell Shrug',
        equipment: 'barbell',
        sets: 4,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
        notes: 'Pause at peak contraction; avoid rolling shoulders.',
      },
      {
        exerciseId: 'db_farmer_carry',
        name: 'Heavy Dumbbell Farmer Carry',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
        notes: 'Heavy grip sets (~25m laps).',
      },
    ],
  },
  {
    id: 'preset-accessories-endurance',
    name: 'Core & Conditioning Finisher',
    category: 'accessories',
    focus: 'endurance_conditioning',
    description:
      'High-tempo core and arm conditioning circuit to close out a session or add active volume.',
    estimatedDurationMin: 25,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'mountain_climber',
        name: 'Mountain Climber',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 20,
        targetRepsMax: 24,
        defaultRestSec: 90,
        notes: 'Count alternating knee drives.',
      },
      {
        exerciseId: 'hollow_body_flutter',
        name: 'Hollow-Body Flutter Kick',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 16,
        targetRepsMax: 20,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_hammer_curl',
        name: 'Dumbbell Hammer Curl',
        equipment: 'dumbbell',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 18,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'bench_tricep_dip',
        name: 'Bench Tricep Dip',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 15,
        targetRepsMax: 20,
        defaultRestSec: 90,
      },
    ],
  },
  {
    id: 'preset-accessories-mobility',
    name: 'Core Stability & Joint Prehab',
    category: 'accessories',
    focus: 'mobility_recovery',
    description:
      'Low-fatigue spine stability, forearm/wrist prehab, and restorative movement.',
    estimatedDurationMin: 20,
    isBuiltIn: true,
    exercises: [
      {
        exerciseId: 'bird_dog',
        name: 'Tempo Bird-Dog',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Hold 2 sec at full extension; hips stay level.',
      },
      {
        exerciseId: 'dead_bug',
        name: 'Slow Dead Bug',
        equipment: 'bodyweight',
        sets: 3,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
      {
        exerciseId: 'db_wrist_extension',
        name: 'Dumbbell Wrist Extension',
        equipment: 'dumbbell',
        sets: 2,
        targetRepsMin: 15,
        targetRepsMax: 18,
        defaultRestSec: 90,
        notes: 'Light dumbbell for elbow and forearm tendon health.',
      },
      {
        exerciseId: 'cat_cow_thoracic',
        name: 'Cat-Cow Spinal Mobilization',
        equipment: 'bodyweight',
        sets: 2,
        targetRepsMin: 10,
        targetRepsMax: 12,
        defaultRestSec: 90,
      },
    ],
  },
];

function cloneWorkoutPreset(preset: WorkoutPreset): WorkoutPreset {
  return {
    ...preset,
    exercises: preset.exercises.map((ex) => ({ ...ex })),
  };
}

export function getEffectiveWorkoutPresets(
  saved?: readonly WorkoutPreset[],
): WorkoutPreset[] {
  if (saved !== undefined) {
    return saved.map(cloneWorkoutPreset);
  }
  return DEFAULT_WORKOUT_PRESETS.map(cloneWorkoutPreset);
}

export function slugifyExerciseId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'custom_exercise';
}

function makeEmptySets(
  count: number,
  targetRepsMin: number,
  targetRepsMax: number,
): ExerciseSetLog[] {
  const safeCount = Math.max(1, Math.round(count));
  const safeMin = Math.max(0, Math.round(targetRepsMin));
  const safeMax = Math.max(safeMin, Math.round(targetRepsMax));
  return Array.from({ length: safeCount }, (_, idx) => ({
    setNumber: idx + 1,
    targetRepsMin: safeMin,
    targetRepsMax: safeMax,
    weightKg: null,
    reps: null,
    completed: false,
  }));
}

export function convertPresetToExercises(preset: WorkoutPreset): ExerciseLog[] {
  return preset.exercises.map((ex) => ({
    exerciseId: ex.exerciseId.trim() || slugifyExerciseId(ex.name),
    name: ex.name,
    equipment: ex.equipment,
    defaultRestSec: ex.defaultRestSec,
    ...(ex.notes && ex.notes.trim() ? { notes: ex.notes.trim() } : {}),
    sets: makeEmptySets(ex.sets, ex.targetRepsMin, ex.targetRepsMax),
  }));
}

function deriveDayTypeFromCategory(
  category: WorkoutPresetCategory,
): WorkoutDayType {
  switch (category) {
    case 'lower_body':
      return 'offday_sat_lower';
    case 'upper_body':
      return 'offday_sun_upper';
    case 'accessories':
    default:
      return 'offday_mon_full';
  }
}

export function createWorkoutSessionFromPreset(
  preset: WorkoutPreset,
  date: IsoDate,
  existing?: WorkoutSession,
): WorkoutSession {
  return {
    id: existing?.id ?? `workout-${date}`,
    date,
    dayType: deriveDayTypeFromCategory(preset.category),
    title: preset.name,
    presetId: preset.id,
    presetCategory: preset.category,
    presetFocus: preset.focus,
    exercises: convertPresetToExercises(preset),
    cardio: existing?.cardio ? existing.cardio.map((c) => ({ ...c })) : [],
    completed: false,
    completionStatus: 'not_completed',
    ...(existing?.sleepHours !== undefined
      ? { sleepHours: existing.sleepHours }
      : {}),
    ...(preset.description && preset.description.trim()
      ? { notes: preset.description.trim() }
      : {}),
  };
}
