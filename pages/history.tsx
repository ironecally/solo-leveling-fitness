import Head from 'next/head';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { db } from '../lib/firebase';
import { collection, query, orderBy, getDocs, where, doc, getDoc } from 'firebase/firestore';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isToday, parseISO } from 'date-fns';
import type { Workout, WorkoutExercise, WorkoutSet } from '../types';

export default function HistoryPage() {
  const router = useRouter();
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedExercise, setSelectedExercise] = useState('');
  const [exerciseList, setExerciseList] = useState<string[]>([]);
  const [volumeData, setVolumeData] = useState<{ date: string; volume: number }[]>([]);
  const [exportStartDate, setExportStartDate] = useState('');
  const [exportEndDate, setExportEndDate] = useState('');
  const [expandedWorkout, setExpandedWorkout] = useState<string | null>(null);
  const [expandedWorkoutData, setExpandedWorkoutData] = useState<any>(null);

  useEffect(() => {
    const loadWorkouts = async () => {
      setLoading(true);
      try {
        const workoutsRef = collection(db, 'workouts');
        const workoutsSnap = await getDocs(query(workoutsRef, orderBy('started_at', 'desc')));
        const workoutsList = workoutsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workout));
        setWorkouts(workoutsList);
        const exerciseNames = new Set<string>();
        for (const workout of workoutsList) {
          if (!workout.id) continue;
          const exercisesRef = collection(doc(db, 'workouts', workout.id), 'exercises');
          const exercisesSnap = await getDocs(exercisesRef);
          exercisesSnap.docs.forEach(ex => exerciseNames.add(ex.data().exercise_name));
        }
        setExerciseList(Array.from(exerciseNames).sort());
      } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load workouts'); }
      finally { setLoading(false); }
    };
    loadWorkouts();
  }, []);

  useEffect(() => {
    if (!selectedExercise) { setVolumeData([]); return; }
    const loadVolumeData = async () => {
      try {
        const data: { date: string; volume: number }[] = [];
        for (const workout of workouts) {
          if (!workout.id || workout.status !== 'completed') continue;
          const workoutDate = format(workout.started_at.toDate(), 'yyyy-MM-dd');
          const exercisesRef = collection(doc(db, 'workouts', workout.id), 'exercises');
          const exercisesSnap = await getDocs(exercisesRef);
          const matchingExercise = exercisesSnap.docs.find(ex => ex.data().exercise_name === selectedExercise);
          if (!matchingExercise) continue;
          const setsRef = collection(matchingExercise.ref, 'sets');
          const setsSnap = await getDocs(setsRef);
          let totalVolume = 0;
          setsSnap.docs.forEach(set => { const setData = set.data() as WorkoutSet; if (setData.weight && setData.reps) totalVolume += setData.weight * setData.reps; });
          if (totalVolume > 0) data.push({ date: workoutDate, volume: totalVolume });
        }
        data.sort((a, b) => a.date.localeCompare(b.date));
        setVolumeData(data);
      } catch (err) { console.error('Failed to load volume data:', err); }
    };
    loadVolumeData();
  }, [selectedExercise, workouts]);

  const handleExpandWorkout = async (workoutId: string) => {
    if (expandedWorkout === workoutId) { setExpandedWorkout(null); setExpandedWorkoutData(null); return; }
    try {
      const workoutRef = doc(db, 'workouts', workoutId);
      const workoutSnap = await getDoc(workoutRef);
      if (!workoutSnap.exists()) return;
      const workout = { id: workoutSnap.id, ...workoutSnap.data() } as Workout;
      const exercisesRef = collection(workoutRef, 'exercises');
      const exercisesSnap = await getDocs(query(exercisesRef, orderBy('order')));
      const exercises = await Promise.all(exercisesSnap.docs.map(async (exDoc) => {
        const exercise = { id: exDoc.id, ...exDoc.data() } as WorkoutExercise;
        const setsRef = collection(exDoc.ref, 'sets');
        const setsSnap = await getDocs(query(setsRef, orderBy('set_number')));
        const sets = setsSnap.docs.map(s => ({ id: s.id, ...s.data() } as WorkoutSet));
        return { ...exercise, sets };
      }));
      setExpandedWorkout(workoutId);
      setExpandedWorkoutData({ ...workout, exercises });
    } catch (err) { console.error('Failed to load workout details:', err); }
  };

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const getWorkoutsForDate = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return workouts.filter(w => format(w.started_at.toDate(), 'yyyy-MM-dd') === dateStr);
  };
  const getStatusBadge = (status: string) => {
    const colors: Record<string, string> = { completed: '#10b981', partially_finished: '#f59e0b', in_progress: '#3b82f6' };
    const labels: Record<string, string> = { completed: 'Completed', partially_finished: 'Partial', in_progress: 'In Progress' };
    return { color: colors[status] || '#9ca3af', label: labels[status] || status };
  };
  const formatDuration = (seconds: number) => { const mins = Math.floor(seconds / 60); const secs = seconds % 60; return `${mins}m ${secs.toString().padStart(2, '0')}s`; };
  const formatTimeDisplay = (val: number | null | undefined) => {
    if (val === null || val === undefined) return '-';
    const mins = Math.floor(val / 60);
    const secs = val % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleExportCSV = async () => {
    if (!exportStartDate || !exportEndDate) { setError('Please select a date range'); return; }
    try {
      const startDate = new Date(exportStartDate);
      const endDate = new Date(exportEndDate);
      endDate.setHours(23, 59, 59, 999);
      const rows: string[] = ['Date,Template,Exercise,Set Number,Weight (kg),Reps,Time (mm:ss),Volume'];
      for (const workout of workouts) {
        if (!workout.id) continue;
        const workoutDate = workout.started_at.toDate();
        if (workoutDate < startDate || workoutDate > endDate) continue;
        const dateStr = format(workoutDate, 'yyyy-MM-dd');
        const exercisesRef = collection(doc(db, 'workouts', workout.id), 'exercises');
        const exercisesSnap = await getDocs(query(exercisesRef, orderBy('order')));
        for (const exDoc of exercisesSnap.docs) {
          const exercise = exDoc.data() as WorkoutExercise;
          const setsRef = collection(exDoc.ref, 'sets');
          const setsSnap = await getDocs(query(setsRef, orderBy('set_number')));
          for (const setDoc of setsSnap.docs) {
            const set = setDoc.data() as WorkoutSet;
            const volume = (set.weight || 0) * (set.reps || 0);
            rows.push(`${dateStr},${workout.template_name},${exercise.exercise_name},${set.set_number},${set.weight || ''},${set.reps || ''},${formatTimeDisplay(set.time_seconds)},${volume}`);
          }
        }
      }
      const csvContent = rows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `workout-export-${exportStartDate}-to-${exportEndDate}.csv`; a.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to export CSV'); }
  };

  const s = {
    page: { maxWidth: '900px', margin: '0 auto', padding: '2rem' },
    heading: { fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--text-primary)' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' },
    error: { background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(239,68,68,0.2)' },
    card: { padding: '1.5rem', background: 'var(--bg-card)', borderRadius: '0.5rem', border: '1px solid var(--border)' },
    btn: { padding: '0.5rem 1rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: '0.375rem', cursor: 'pointer' },
    btnPrimary: { padding: '0.5rem 1rem', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: '0.375rem', cursor: 'pointer' },
    input: { width: '100%', padding: '0.5rem 0.75rem', border: '1px solid var(--input-border)', borderRadius: '0.375rem', fontSize: '1rem', background: 'var(--input-bg)', color: 'var(--text-primary)' },
    label: { display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' },
    calendarGrid: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '0.25rem', textAlign: 'center' as const },
    calendarDay: (isTodayDate: boolean, isCurrentMonth: boolean) => ({
      padding: '0.5rem', minHeight: '60px',
      background: isTodayDate ? 'rgba(59,130,246,0.2)' : isCurrentMonth ? 'var(--bg-card)' : 'transparent',
      borderRadius: '0.25rem',
      border: isTodayDate ? '2px solid var(--accent)' : '1px solid var(--border)',
      opacity: isCurrentMonth ? 1 : 0.3,
    }),
  };

  return (
    <>
      <Head><title>History | Solo Leveling</title></Head>
      <main style={s.page}>
        <div style={s.header}>
          <h1 style={s.heading}>Workout History</h1>
          <button onClick={() => router.push('/')} style={s.btn}>← Home</button>
        </div>
        {error && <div style={s.error}>{error}</div>}
        {loading ? <p style={{ color: 'var(--text-secondary)' }}>Loading history...</p> : (
          <>
            {/* Calendar */}
            <section style={{ ...s.card, marginBottom: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))} style={{ padding: '0.25rem 0.5rem', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '1.25rem' }}>←</button>
                <h2 style={{ fontSize: '1.125rem', fontWeight: '600', color: 'var(--text-primary)' }}>{format(currentMonth, 'MMMM yyyy')}</h2>
                <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))} style={{ padding: '0.25rem 0.5rem', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '1.25rem' }}>→</button>
              </div>
              <div style={s.calendarGrid}>
                {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => (<div key={day} style={{ fontWeight: '600', fontSize: '0.75rem', color: 'var(--text-muted)', padding: '0.5rem' }}>{day}</div>))}
                {Array.from({ length: monthStart.getDay() }).map((_, i) => (<div key={`empty-${i}`} />))}
                {daysInMonth.map(day => {
                  const dayWorkouts = getWorkoutsForDate(day);
                  const isCurrentMonth = isSameMonth(day, currentMonth);
                  const isTodayDate = isToday(day);
                  return (
                    <div key={day.toString()} style={s.calendarDay(isTodayDate, isCurrentMonth)}>
                      <div style={{ fontSize: '0.75rem', fontWeight: isTodayDate ? '600' : '400', color: 'var(--text-primary)' }}>{format(day, 'd')}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px', justifyContent: 'center', marginTop: '0.25rem' }}>
                        {dayWorkouts.map(w => { const status = getStatusBadge(w.status); return (<div key={w.id} title={`${w.template_name} (${status.label})`} style={{ width: '8px', height: '8px', borderRadius: '50%', background: status.color, cursor: 'pointer' }} onClick={() => w.id && handleExpandWorkout(w.id)} />); })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Expanded Workout */}
            {expandedWorkout && expandedWorkoutData && (
              <section style={{ ...s.card, marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <h2 style={{ fontSize: '1.125rem', fontWeight: '600', color: 'var(--text-primary)' }}>{expandedWorkoutData.template_name}</h2>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{format(expandedWorkoutData.started_at.toDate(), 'PPP')}</span>
                </div>
                <div style={{ marginBottom: '1rem' }}>
                  <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Status: <span style={{ color: getStatusBadge(expandedWorkoutData.status).color, fontWeight: '600' }}>{getStatusBadge(expandedWorkoutData.status).label}</span></span>
                  <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginLeft: '1rem' }}>Duration: {formatDuration(expandedWorkoutData.total_duration_seconds || 0)}</span>
                  <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginLeft: '1rem' }}>Volume: {expandedWorkoutData.total_volume || 0}</span>
                </div>
                {expandedWorkoutData.exercises?.map((ex: any, exIdx: number) => (
                  <div key={ex.id} style={{ marginBottom: '1rem' }}>
                    <h3 style={{ fontSize: '0.95rem', fontWeight: '600', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>{exIdx + 1}. {ex.exercise_name}</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem', fontSize: '0.875rem' }}>
                      <div style={{ fontWeight: '600', color: 'var(--text-secondary)' }}>Set</div>
                      <div style={{ fontWeight: '600', color: 'var(--text-secondary)' }}>Weight</div>
                      <div style={{ fontWeight: '600', color: 'var(--text-secondary)' }}>Reps</div>
                      <div style={{ fontWeight: '600', color: 'var(--text-secondary)' }}>Time</div>
                      {ex.sets?.map((set: WorkoutSet) => (<><div key={set.id} style={{ color: 'var(--text-primary)' }}>{set.set_number}</div><div style={{ color: 'var(--text-primary)' }}>{set.weight ?? '-'}</div><div style={{ color: 'var(--text-primary)' }}>{set.reps ?? '-'}</div><div style={{ color: 'var(--text-primary)' }}>{set.time_seconds ? formatTimeDisplay(set.time_seconds) : '-'}</div></>))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Analytics */}
            <section style={{ ...s.card, marginBottom: '2rem' }}>
              <h2 style={{ fontSize: '1.125rem', fontWeight: '600', marginBottom: '1rem', color: 'var(--text-primary)' }}>Volume Analytics</h2>
              <div style={{ marginBottom: '1rem' }}>
                <label style={s.label}>Select Exercise</label>
                <select value={selectedExercise} onChange={(e) => setSelectedExercise(e.target.value)} style={s.input}>
                  <option value="">-- Select --</option>
                  {exerciseList.map(name => (<option key={name} value={name}>{name}</option>))}
                </select>
              </div>
              {selectedExercise && volumeData.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={volumeData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tickFormatter={(value) => format(parseISO(value), 'MMM d')} stroke="var(--text-muted)" />
                    <YAxis stroke="var(--text-muted)" />
                    <Tooltip contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' }} labelFormatter={(value) => format(parseISO(value), 'PPP')} formatter={(value: number) => [`${value} kg`, 'Volume']} />
                    <Line type="monotone" dataKey="volume" stroke="var(--accent)" strokeWidth={2} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : selectedExercise ? (<p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>No volume data for this exercise yet.</p>) : (<p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>Select an exercise to see volume over time.</p>)}
            </section>

            {/* CSV Export */}
            <section style={s.card}>
              <h2 style={{ fontSize: '1.125rem', fontWeight: '600', marginBottom: '1rem', color: 'var(--text-primary)' }}>Export CSV</h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '0.75rem', alignItems: 'end' }}>
                <div><label style={s.label}>Start Date</label><input type="date" value={exportStartDate} onChange={(e) => setExportStartDate(e.target.value)} style={s.input} /></div>
                <div><label style={s.label}>End Date</label><input type="date" value={exportEndDate} onChange={(e) => setExportEndDate(e.target.value)} style={s.input} /></div>
                <button onClick={handleExportCSV} style={{ ...s.btnPrimary, height: '42px' }}>Export</button>
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}
