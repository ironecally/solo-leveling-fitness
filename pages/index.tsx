import Head from 'next/head';
import { useRouter } from 'next/router';
import { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, query, orderBy, getDocs, addDoc, Timestamp, doc } from 'firebase/firestore';
import type { Template, TemplateExercise } from '../types';

export default function Home() {
  const router = useRouter();
  const [templates, setTemplates] = useState<(Template & { exercises?: TemplateExercise[] })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingTemplate, setStartingTemplate] = useState<string | null>(null);

  useEffect(() => {
    const loadTemplates = async () => {
      setLoading(true);
      try {
        const templatesRef = collection(db, 'templates');
        const templatesSnap = await getDocs(query(templatesRef, orderBy('created_at', 'desc')));
        const templatesList = await Promise.all(
          templatesSnap.docs.map(async (d) => {
            const template = { id: d.id, ...d.data() } as Template;
            const exercisesRef = collection(doc(db, 'templates', d.id), 'exercises');
            const exercisesSnap = await getDocs(exercisesRef);
            const exercises = exercisesSnap.docs.map(ex => ({ id: ex.id, ...ex.data() } as TemplateExercise));
            return { ...template, exercises };
          })
        );
        setTemplates(templatesList);
      } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load templates'); }
      finally { setLoading(false); }
    };
    loadTemplates();
  }, []);

  const handleStartWorkout = async (template: Template) => {
    if (!template.id) return;
    setStartingTemplate(template.id); setError(null);
    try {
      const workoutRef = await addDoc(collection(db, 'workouts'), {
        template_id: template.id, template_name: template.name,
        started_at: Timestamp.now(), completed_at: null,
        status: 'in_progress', total_duration_seconds: 0, total_volume: 0,
      });
      const templateExercisesRef = collection(doc(db, 'templates', template.id), 'exercises');
      const templateExercisesSnap = await getDocs(query(templateExercisesRef, orderBy('order')));
      for (const templateEx of templateExercisesSnap.docs) {
        const templateExData = templateEx.data() as TemplateExercise;
        const workoutExerciseRef = await addDoc(collection(workoutRef, 'exercises'), {
          exercise_name: templateExData.exercise_name, exercise_type: templateExData.exercise_type, order: templateExData.order,
        });
        const setsRef = collection(workoutExerciseRef, 'sets');
        for (let i = 1; i <= templateExData.sets_count; i++) {
          await addDoc(setsRef, { set_number: i, weight: null, reps: null, time_seconds: null, completed_at: null, rest_taken_seconds: null });
        }
      }
      router.push(`/workout?workoutId=${workoutRef.id}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to start workout'); setStartingTemplate(null); }
  };

  const styles = {
    page: { maxWidth: '800px', margin: '0 auto', padding: '2rem' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' },
    heading: { fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--text-primary)', background: 'linear-gradient(135deg, var(--accent), #a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' },
    error: { background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(239,68,68,0.2)' },
    card: { padding: '1rem', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '0.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' },
    btn: { padding: '0.5rem 1rem', border: '1px solid var(--border)', borderRadius: '0.375rem', cursor: 'pointer', background: 'var(--bg-secondary)', color: 'var(--text-primary)' },
    btnPrimary: { padding: '0.5rem 1rem', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: '0.375rem', cursor: 'pointer' },
    emptyState: { textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' },
  };

  return (
    <>
      <Head><title>Solo Leveling</title></Head>
      <main style={styles.page}>
        <div style={styles.header}>
          <h1 style={styles.heading}>Solo Leveling</h1>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={() => router.push('/catalog')} style={styles.btn}>Catalog</button>
            <button onClick={() => router.push('/history')} style={styles.btn}>History</button>
            <button onClick={() => router.push('/templates/new')} style={styles.btnPrimary}>+ New Template</button>
          </div>
        </div>
        {error && <div style={styles.error}>{error}</div>}
        {loading ? (
          <p style={{ color: 'var(--text-secondary)' }}>Loading templates...</p>
        ) : templates.length === 0 ? (
          <div style={styles.emptyState}>
            <p style={{ fontSize: '1.125rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>No templates yet</p>
            <p style={{ marginBottom: '1rem' }}>Create your first workout template to get started.</p>
            <button onClick={() => router.push('/templates/new')} style={{ ...styles.btnPrimary, padding: '0.75rem 1.5rem', fontSize: '1rem' }}>Create Template</button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {templates.map((template) => (
              <div key={template.id} style={styles.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h2 style={{ fontSize: '1.125rem', fontWeight: '600', color: 'var(--text-primary)' }}>{template.name}</h2>
                    <button
                      onClick={() => router.push(`/templates/new?id=${template.id}`)}
                      style={{ padding: '0.25rem 0.5rem', background: 'transparent', border: '1px solid var(--accent)', borderRadius: '0.25rem', color: 'var(--accent)', cursor: 'pointer', fontSize: '0.75rem' }}
                    >
                      ✎ Edit
                    </button>
                  </div>
                  <span style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>{template.exercises?.length || 0} exercise{(template.exercises?.length || 0) !== 1 ? 's' : ''}</span>
                </div>
                {template.exercises && template.exercises.length > 0 && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    {template.exercises.map((ex, idx) => (
                      <div key={idx} style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>{idx + 1}. {ex.exercise_name} — {ex.sets_count} sets</div>
                    ))}
                  </div>
                )}
                <button onClick={() => handleStartWorkout(template)} disabled={startingTemplate === template.id}
                  style={{ width: '100%', padding: '0.5rem', background: startingTemplate === template.id ? 'var(--text-muted)' : 'var(--success)', color: 'white', border: 'none', borderRadius: '0.375rem', fontSize: '0.875rem', cursor: startingTemplate === template.id ? 'not-allowed' : 'pointer', fontWeight: '600' }}>
                  {startingTemplate === template.id ? 'Starting...' : 'Start Workout'}
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
