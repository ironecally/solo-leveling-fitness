import { Timestamp } from 'firebase/firestore';

// --- Template ---

export interface Template {
  id?: string;
  name: string;
  created_at: Timestamp;
  order: number;
}

export interface TemplateExercise {
  id?: string;
  catalog_id?: string; // Reference to exercises_catalog document ID
  exercise_name: string;
  exercise_type: 'strength' | 'timed' | 'cardio';
  muscle_groups: string[];
  sets_count: number;
  rest_seconds: number;
  order: number;
  notes: string;
}

// --- Workout ---

export interface Workout {
  id?: string;
  template_id: string;
  template_name: string;
  started_at: Timestamp;
  completed_at: Timestamp | null;
  status: 'in_progress' | 'completed' | 'partially_finished';
  total_duration_seconds: number;
  total_volume: number;
}

export interface WorkoutExercise {
  id?: string;
  exercise_name: string;
  exercise_type: 'strength' | 'timed' | 'cardio';
  order: number;
}

export interface WorkoutSet {
  id?: string;
  set_number: number;
  weight: number | null;
  reps: number | null;
  time_seconds: number | null;
  completed_at: Timestamp | null;
  rest_taken_seconds: number | null;
}

// --- Exercise Catalog ---

export interface ExerciseCatalog {
  id: string; // Firestore document ID (auto-generated)
  name: string;
  type: 'strength' | 'timed' | 'cardio';
  muscle_groups: string[];
  created_at: Timestamp;
  usage_count: number;
}
