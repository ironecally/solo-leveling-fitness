import Head from 'next/head';
import { useRouter } from 'next/router';
import { useState, useEffect, useRef } from 'react';
import { db } from '../lib/firebase';
import {
  doc, getDoc, collection, query, orderBy, getDocs,
  updateDoc, Timestamp, where,
} from 'firebase/firestore';
import type { Workout, WorkoutExercise, WorkoutSet } from '../types';

export default function WorkoutPage() {
  const router = useRouter();
  const { workoutId } = router.query;
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [exercises, setExercises] = useState<(WorkoutExercise & { sets: WorkoutSet[] })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentExerciseIndex, setCurrentExerciseIndex] = useState(0);
  const [currentSetIndex, setCurrentSetIndex] = useState(0);
  const [inputWeight, setInputWeight] = useState('');
  const [inputReps, setInputReps] = useState('');
  const [inputTime, setInputTime] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [restSeconds, setRestSeconds] = useState(0);
  const [isResting, setIsResting] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const restTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [previousSessionData, setPreviousSessionData] = useState<{ weight: number | null; reps: number | null; time_seconds: number | null } | null>(null);
  const [completingSet, setCompletingSet] = useState(false);

  useEffect(() => {
    if (!workoutId) return;
    let cancelled = false;
    const loadWorkout = async () => {
      setLoading(true);
      try {
        const workoutRef = doc(db, 'workouts', String(workoutId));
        const workoutSnap = await getDoc(workoutRef);
        if (!workoutSnap.exists()) { setError('Workout not found'); return; }
        const workoutData = { id: workoutSnap.id, ...workoutSnap.data() } as Workout;
        if (!cancelled) setWorkout(workoutData);
        const exercisesRef = collection(workoutRef, 'exercises');
        const exercisesSnap = await getDocs(query(exercisesRef, orderBy('order')));
        const exercisesList = await Promise.all(
          exercisesSnap.docs.map(async (exDoc) => {
            const exercise = { id: exDoc.id, ...exDoc.data() } as WorkoutExercise;
            const setsRef = collection(exDoc.ref, 'sets');
            const setsSnap = await getDocs(query(setsRef, orderBy('set_number')));
            const sets = setsSnap.docs.map(s => ({ id: s.id, ...s.data() } as WorkoutSet));
            return { ...exercise, sets };
          })
        );
        if (!cancelled) setExercises(exercisesList);
        if (!cancelled && workoutData.template_id) await loadPreviousSession(workoutData.template_id, exercisesList[0]?.exercise_name || '');
      } catch (err) { if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load workout'); }
      finally { if (!cancelled) setLoading(false); }
    };
    loadWorkout();
    return () => { cancelled = true };
  }, [workoutId]);

  const loadPreviousSession = async (templateId: string, exerciseName: string) => {
    if (!workoutId || !exerciseName) return;
    try {
      const workoutsRef = collection(db, 'workouts');
      const q = query(workoutsRef, where('template_id', '==', templateId), where('status', '==', 'completed'));
      const workoutsSnap = await getDocs(q);
      if (workoutsSnap.empty) { setPreviousSessionData(null); return; }
      const workouts = workoutsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workout)).sort((a, b) => b.started_at.toMillis() - a.started_at.toMillis());
      const latestWorkout = workouts[0];
      if (!latestWorkout?.id) { setPreviousSessionData(null); return; }
      const exercisesRef = collection(doc(db, 'workouts', latestWorkout.id), 'exercises');
      const exercisesSnap = await getDocs(exercisesRef);
      const matchingExercise = exercisesSnap.docs.find(ex => ex.data().exercise_name === exerciseName);
      if (!matchingExercise) { setPreviousSessionData(null); return; }
      const setsRef = collection(matchingExercise.ref, 'sets');
      const setsSnap = await getDocs(query(setsRef, orderBy('set_number', 'desc')));
      const lastSet = setsSnap.docs.find(s => s.data().completed_at !== null);
      if (lastSet) { const setData = lastSet.data() as WorkoutSet; setPreviousSessionData({ weight: setData.weight, reps: setData.reps, time_seconds: setData.time_seconds }); }
      else { setPreviousSessionData(null); }
    } catch (err) { console.error('Failed to load previous session:', err); setPreviousSessionData(null); }
  };

  useEffect(() => {
    if (!workout || workout.status !== 'in_progress') return;
    const startTime = workout.started_at.toMillis();
    timerRef.current = setInterval(() => { const now = Date.now(); setElapsedSeconds(Math.floor((now - startTime) / 1000)); }, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [workout]);

  useEffect(() => {
    if (!exercises.length) return;
    const currentExercise = exercises[currentExerciseIndex];
    if (!currentExercise) return;
    const currentSet = currentExercise.sets[currentSetIndex];
    if (!currentSet) return;
    setInputWeight(currentSet.weight?.toString() || '');
    setInputReps(currentSet.reps?.toString() || '');
    setInputTime(formatTimeInput(currentSet.time_seconds));
  }, [currentExerciseIndex, currentSetIndex, exercises]);

  const formatTime = (seconds: number) => { const mins = Math.floor(seconds / 60); const secs = seconds % 60; return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`; };
  const formatTimeInput = (val: string | number | null) => {
    if (val === null || val === undefined || val === '') return '';
    const s = Number(val);
    if (isNaN(s)) return String(val);
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };
  const parseTimeInput = (val: string): number | null => {
    if (!val) return null;
    const parts = val.split(':');
    if (parts.length === 2) {
      const mins = parseInt(parts[0], 10) || 0;
      const secs = parseInt(parts[1], 10) || 0;
      return mins * 60 + secs;
    }
    const s = parseInt(val, 10);
    return isNaN(s) ? null : s;
  };

  const handleCompleteSet = async () => {
    if (!workoutId || !workout) return;
    const currentExercise = exercises[currentExerciseIndex];
    if (!currentExercise) return;
    const currentSet = currentExercise.sets[currentSetIndex];
    if (!currentSet || !currentSet.id) return;
    setCompletingSet(true);
    try {
      const exerciseType = currentExercise.exercise_type;
      const setData: Partial<WorkoutSet> = { completed_at: Timestamp.now() };
      if (exerciseType === 'strength') { setData.weight = inputWeight ? Number(inputWeight) : null; setData.reps = inputReps ? Number(inputReps) : null; }
      else if (exerciseType === 'timed' || exerciseType === 'cardio') { setData.time_seconds = inputTime ? parseTimeInput(inputTime) : null; }
      const setRef = doc(db, 'workouts', String(workoutId), 'exercises', currentExercise.id!, 'sets', currentSet.id);
      await updateDoc(setRef, setData);
      const updatedExercises = [...exercises];
      updatedExercises[currentExerciseIndex].sets[currentSetIndex] = { ...currentSet, ...setData };
      setExercises(updatedExercises);
      if (currentSetIndex < currentExercise.sets.length - 1) { setIsResting(true); setRestSeconds(currentExercise.rest_seconds || 90); }
      else if (currentExerciseIndex < exercises.length - 1) { setCurrentExerciseIndex(currentExerciseIndex + 1); setCurrentSetIndex(0); await loadPreviousSession(workout.template_id, exercises[currentExerciseIndex + 1]?.exercise_name || ''); }
      else { setIsResting(false); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to complete set'); }
    finally { setCompletingSet(false); }
  };

  useEffect(() => {
    if (!isResting || restSeconds <= 0) return;
    restTimerRef.current = setInterval(() => { setRestSeconds(prev => { if (prev <= 1) { if (restTimerRef.current) clearInterval(restTimerRef.current); return 0; } return prev - 1; }); }, 1000);
    return () => { if (restTimerRef.current) clearInterval(restTimerRef.current); };
  }, [isResting]);

  const handleSkipRest = () => {
    setIsResting(false); setRestSeconds(0);
    if (currentSetIndex < exercises[currentExerciseIndex]?.sets.length - 1) { setCurrentSetIndex(currentSetIndex + 1); }
    else if (currentExerciseIndex < exercises.length - 1) { setCurrentExerciseIndex(currentExerciseIndex + 1); setCurrentSetIndex(0); loadPreviousSession(workout?.template_id || '', exercises[currentExerciseIndex + 1]?.exercise_name || ''); }
  };

  const handleFinishWorkout = async () => {
    if (!workoutId || !workout) return;
    setCompletingSet(true);
    try {
      const totalDurationSeconds = elapsedSeconds;
      let totalVolume = 0;
      for (const exercise of exercises) { for (const set of exercise.sets) { if (set.weight && set.reps) { totalVolume += set.weight * set.reps; } } }
      const workoutRef = doc(db, 'workouts', String(workoutId));
      await updateDoc(workoutRef, { status: 'completed', completed_at: Timestamp.now(), total_duration_seconds: totalDurationSeconds, total_volume: totalVolume });
      router.push('/history');
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to finish workout'); setCompletingSet(false); }
  };

  const handleCancelWorkout = async () => {
    if (!workoutId || !confirm('Mark this workout as partially finished?')) return;
    try {
      const workoutRef = doc(db, 'workouts', String(workoutId));
      await updateDoc(workoutRef, { status: 'partially_finished', completed_at: Timestamp.now(), total_duration_seconds: elapsedSeconds });
      router.push('/history');
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to cancel workout'); }
  };

  const s = {
    page: { maxWidth: '600px', margin: '0 auto', padding: '1rem', paddingBottom: '100px' },
    card: { padding: '1.5rem', background: 'var(--bg-card)', borderRadius: '0.5rem', border: '1px solid var(--border)', marginBottom: '1.5rem' },
    restCard: { padding: '2rem', background: 'rgba(245,158,11,0.1)', borderRadius: '0.5rem', border: '1px solid rgba(245,158,11,0.3)', textAlign: 'center', marginBottom: '1.5rem' },
    input: { width: '100%', padding: '0.75rem', border: '1px solid var(--input-border)', borderRadius: '0.375rem', fontSize: '1.25rem', textAlign: 'center', background: 'var(--input-bg)', color: 'var(--text-primary)' },
    label: { display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' },
    btnPrimary: { width: '100%', padding: '0.75rem', background: 'var(--success)', color: 'white', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', fontWeight: '600', cursor: 'pointer' },
    btnSecondary: { padding: '0.75rem', background: 'var(--border)', color: 'var(--text-primary)', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', cursor: 'pointer' },
    previousBadge: { padding: '0.75rem', background: 'rgba(16,185,129,0.1)', borderRadius: '0.375rem', marginBottom: '1rem', fontSize: '0.875rem', border: '1px solid rgba(16,185,129,0.2)', color: 'var(--success)' },
    error: { background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(239,68,68,0.2)' },
    exerciseDot: (done: boolean) => ({ width: '24px', height: '24px', borderRadius: '50%', background: done ? 'var(--success)' : 'var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.625rem', color: done ? 'white' : 'var(--text-muted)' }),
  };

  if (loading) return <div style={{ ...s.page, textAlign: 'center', padding: '4rem' }}><p style={{ color: 'var(--text-secondary)' }}>Loading workout...</p></div>;
  if (error && !workout) return <div style={s.page}><div style={s.error}>{error}</div><button onClick={() => router.push('/')} style={{ ...s.btnSecondary, marginTop: '1rem' }}>Go Home</button></div>;
  if (!workout || !exercises.length) return <div style={s.page}><p style={{ color: 'var(--text-secondary)' }}>No workout data.</p></div>;

  const currentExercise = exercises[currentExerciseIndex];
  const currentSet = currentExercise?.sets[currentSetIndex];
  const isLastSet = currentExerciseIndex === exercises.length - 1 && currentSetIndex === currentExercise.sets.length - 1;

  return (
    <>
      <Head><title>{workout.template_name} | Solo Leveling</title></Head>
      <main style={s.page}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>{workout.template_name}</h1>
          <div style={{ fontSize: '1.5rem', fontWeight: 'bold', fontFamily: 'monospace', color: 'var(--accent)' }}>{formatTime(elapsedSeconds)}</div>
        </div>
        {error && <div style={s.error}>{error}</div>}
        <div style={{ marginBottom: '1.5rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>Exercise {currentExerciseIndex + 1}/{exercises.length} — Set {currentSetIndex + 1}/{currentExercise?.sets.length || 0}</div>

        {currentExercise && currentSet && !isResting && (
          <div style={s.card}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: '600', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>{currentExercise.exercise_name}</h2>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>Type: {currentExercise.exercise_type} | Rest: {currentExercise.rest_seconds}s</p>
            {previousSessionData && (
              <div style={s.previousBadge}>
                <span style={{ fontWeight: '600' }}>Last session:</span>{' '}
                {currentExercise.exercise_type === 'strength'
                  ? `${previousSessionData.weight || 0} kg × ${previousSessionData.reps || 0} reps`
                  : formatTimeInput(previousSessionData.time_seconds)}
              </div>
            )}
            {currentExercise.exercise_type === 'strength' ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                <div><label style={s.label}>Weight (kg)</label><input type="number" value={inputWeight} onChange={(e) => setInputWeight(e.target.value)} placeholder="e.g., 80" style={s.input} /></div>
                <div><label style={s.label}>Reps</label><input type="number" value={inputReps} onChange={(e) => setInputReps(e.target.value)} placeholder="e.g., 8" style={s.input} /></div>
              </div>
            ) : (
              <div style={{ marginBottom: '1rem' }}><label style={s.label}>Time (seconds)</label><input type="number" value={inputTime} onChange={(e) => setInputTime(e.target.value)} placeholder="e.g., 60" style={s.input} /></div>
            )}
            <button onClick={handleCompleteSet} disabled={completingSet || (currentExercise.exercise_type === 'strength' && (!inputWeight || !inputReps)) || (currentExercise.exercise_type !== 'strength' && !inputTime)}
              style={{ ...s.btnPrimary, background: completingSet ? 'var(--text-muted)' : 'var(--success)', cursor: completingSet ? 'not-allowed' : 'pointer' }}>
              {completingSet ? 'Saving...' : 'Complete Set'}
            </button>
          </div>
        )}

        {isResting && (
          <div style={s.restCard}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: '600', marginBottom: '0.5rem', color: 'var(--warning)' }}>Rest Time</h2>
            <div style={{ fontSize: '3rem', fontWeight: 'bold', fontFamily: 'monospace', marginBottom: '1rem', color: 'var(--text-primary)' }}>{formatTime(restSeconds)}</div>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>{restSeconds === 0 ? 'Rest complete!' : 'Take a breather...'}</p>
            <button onClick={handleSkipRest} style={{ padding: '0.75rem 1.5rem', background: restSeconds === 0 ? 'var(--success)' : 'var(--accent)', color: 'white', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', cursor: 'pointer', fontWeight: '600' }}>
              {restSeconds === 0 ? 'Ready for Next Set →' : 'Skip Rest'}
            </button>
          </div>
        )}

        {!isResting && isLastSet && currentSet?.completed_at && (
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button onClick={handleCancelWorkout} style={{ ...s.btnSecondary, flex: 1 }}>Partially Finished</button>
            <button onClick={handleFinishWorkout} disabled={completingSet} style={{ ...s.btnPrimary, flex: 2, background: completingSet ? 'var(--text-muted)' : 'var(--success)', cursor: completingSet ? 'not-allowed' : 'pointer' }}>
              {completingSet ? 'Finishing...' : 'Finish Workout ✓'}
            </button>
          </div>
        )}

        <div style={{ marginTop: '2rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: '600', marginBottom: '0.75rem', color: 'var(--text-primary)' }}>Workout Progress</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {exercises.map((ex, exIdx) => (
              <div key={ex.id} style={{ fontSize: '0.875rem' }}>
                <div style={{ fontWeight: exIdx === currentExerciseIndex ? '600' : '400', color: exIdx === currentExerciseIndex ? 'var(--text-primary)' : 'var(--text-muted)' }}>{ex.exercise_name}</div>
                <div style={{ display: 'flex', gap: '0.25rem', marginTop: '0.25rem' }}>
                  {ex.sets.map((set, setIdx) => (
                    <div key={set.id} style={s.exerciseDot(!!set.completed_at)}>{setIdx + 1}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </>
  );
}
