import Head from 'next/head';
import { useRouter } from 'next/router';
import { useState, useEffect, useRef } from 'react';
import { db } from '../../lib/firebase';
import {
  collection, addDoc, doc, getDoc, updateDoc, deleteDoc, Timestamp,
  query, orderBy, getDocs,
} from 'firebase/firestore';
import type { Template, TemplateExercise, ExerciseCatalog } from '../../types';

const EXERCISE_TYPES = ['strength', 'timed', 'cardio'] as const;

const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps',
  'Quads', 'Hamstrings', 'Glutes', 'Calves',
  'Abs', 'Obliques', 'Forearms', 'Traps', 'Lats',
  'Cardio', 'Full Body',
];

// Normalize exercise name to Title Case
const toTitleCase = (str: string) =>
  str.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function TemplateBuilderPage() {
  const router = useRouter();
  const { id } = router.query;
  const isEdit = Boolean(id);

  const [templateName, setTemplateName] = useState('');
  const [exercises, setExercises] = useState<TemplateExercise[]>([]);

  // Form state
  const [formExerciseName, setFormExerciseName] = useState('');
  const [formExerciseType, setFormExerciseType] = useState<'strength' | 'timed' | 'cardio'>('strength');
  const [formMuscleGroups, setFormMuscleGroups] = useState<string[]>([]);
  const [formCatalogId, setFormCatalogId] = useState<string | null>(null); // Track catalog ID of selected preset
  const [formSetsCount, setFormSetsCount] = useState(3);
  const [formRestSeconds, setFormRestSeconds] = useState(90);
  const [formNotes, setFormNotes] = useState('');

  // Edit mode
  const [editIndex, setEditIndex] = useState<number | null>(null);

  // Catalog suggestions
  const [catalogSuggestions, setCatalogSuggestions] = useState<ExerciseCatalog[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Drag and drop
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const dragOverIndex = useRef<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load template if editing
  useEffect(() => {
    if (!isEdit || !id) return;
    let cancelled = false;
    const loadTemplate = async () => {
      setLoading(true);
      try {
        const templateRef = doc(db, 'templates', String(id));
        const templateSnap = await getDoc(templateRef);
        if (!templateSnap.exists()) { setError('Template not found'); return; }
        if (!cancelled) setTemplateName(templateSnap.data().name);
        const exercisesRef = collection(templateRef, 'exercises');
        const exercisesSnap = await getDocs(query(exercisesRef, orderBy('order')));
        if (!cancelled) setExercises(exercisesSnap.docs.map(d => ({ id: d.id, ...d.data() } as TemplateExercise)));
      } catch (err) { if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load'); }
      finally { if (!cancelled) setLoading(false); }
    };
    loadTemplate();
    return () => { cancelled = true };
  }, [id, isEdit]);

  // Load catalog
  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const catalogRef = collection(db, 'exercises_catalog');
        const catalogSnap = await getDocs(query(catalogRef, orderBy('usage_count', 'desc')));
        setCatalogSuggestions(catalogSnap.docs.map(d => ({ name: d.id, ...d.data() } as ExerciseCatalog)));
      } catch (err) { console.error('Failed to load catalog:', err); }
    };
    loadCatalog();
  }, []);

  // Find matching preset (case-insensitive, punctuation-normalized)
  const normalizeName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
  const findMatchingPreset = (name: string): ExerciseCatalog | undefined => {
    const normalized = normalizeName(name.trim());
    return catalogSuggestions.find(c => normalizeName(c.name) === normalized);
  };

  const filteredSuggestions = catalogSuggestions.filter(c =>
    c.name.toLowerCase().includes(formExerciseName.toLowerCase()) && formExerciseName.length > 0
  );

  const toggleMuscleGroup = (mg: string) => {
    setFormMuscleGroups(prev => prev.includes(mg) ? prev.filter(m => m !== mg) : [...prev, mg]);
  };

  const selectSuggestion = (id: string, name: string, type: 'strength' | 'timed' | 'cardio', mgs: string[]) => {
    setFormCatalogId(id);
    setFormExerciseName(name);
    setFormExerciseType(type);
    setFormMuscleGroups(mgs || []);
    setShowSuggestions(false);
  };

  const resetForm = () => {
    setFormExerciseName('');
    setFormExerciseType('strength');
    setFormMuscleGroups([]);
    setFormCatalogId(null);
    setFormSetsCount(3);
    setFormRestSeconds(90);
    setFormNotes('');
    setEditIndex(null);
  };

  const saveExercise = () => {
    if (!formExerciseName.trim()) return;
    // Auto-apply preset if name matches
    const matchingPreset = findMatchingPreset(formExerciseName);
    const finalCatalogId = matchingPreset ? matchingPreset.id : formCatalogId;
    const finalName = matchingPreset ? matchingPreset.name : toTitleCase(formExerciseName.trim());
    const finalType = matchingPreset ? matchingPreset.type : formExerciseType;
    const finalMgs = matchingPreset && formMuscleGroups.length === 0 ? (matchingPreset.muscle_groups || []) : formMuscleGroups;

    const exerciseData: TemplateExercise = {
      catalog_id: finalCatalogId || undefined,
      exercise_name: finalName,
      exercise_type: finalType,
      muscle_groups: finalMgs,
      sets_count: formSetsCount,
      rest_seconds: formRestSeconds,
      order: editIndex !== null ? exercises[editIndex].order : exercises.length,
      notes: formNotes,
    };

    if (editIndex !== null) {
      const updated = [...exercises];
      updated[editIndex] = exerciseData;
      setExercises(updated);
    } else {
      setExercises([...exercises, exerciseData]);
    }
    resetForm();
  };

  const startEdit = (index: number) => {
    const ex = exercises[index];
    setEditIndex(index);
    setFormExerciseName(ex.exercise_name);
    setFormExerciseType(ex.exercise_type);
    setFormMuscleGroups(ex.muscle_groups || []);
    setFormSetsCount(ex.sets_count);
    setFormRestSeconds(ex.rest_seconds);
    setFormNotes(ex.notes || '');
  };

  const removeExercise = (index: number) => setExercises(exercises.filter((_, i) => i !== index));

  // Drag and drop handlers
  const handleDragStart = (index: number) => { setDragIndex(index); };
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    dragOverIndex.current = index;
    setDropTargetIndex(index);
  };
  const handleDrop = () => {
    if (dragIndex === null || dragOverIndex.current === null || dragIndex === dragOverIndex.current) {
      setDragIndex(null);
      setDropTargetIndex(null);
      dragOverIndex.current = null;
      return;
    }
    const newExercises = [...exercises];
    const [draggedItem] = newExercises.splice(dragIndex, 1);
    newExercises.splice(dragOverIndex.current, 0, draggedItem);
    newExercises.forEach((ex, i) => { ex.order = i; });
    setExercises(newExercises);
    setDragIndex(null);
    setDropTargetIndex(null);
    dragOverIndex.current = null;
  };
  const handleDragEnd = () => { setDragIndex(null); setDropTargetIndex(null); dragOverIndex.current = null; };

  // Touch-based drag (simple swap on long-press + tap)
  const [touchIndex, setTouchIndex] = useState<number | null>(null);
  const handleTouchStart = (index: number) => { setTouchIndex(index); };
  const handleTouchSwap = (index: number) => {
    if (touchIndex === null || touchIndex === index) { setTouchIndex(null); return; }
    const newExercises = [...exercises];
    [newExercises[touchIndex], newExercises[index]] = [newExercises[index], newExercises[touchIndex]];
    newExercises.forEach((ex, i) => { ex.order = i; });
    setExercises(newExercises);
    setTouchIndex(null);
  };

  const handleSave = async () => {
    if (!templateName.trim()) { setError('Template name is required'); return; }
    if (exercises.length === 0) { setError('Add at least one exercise'); return; }
    setSaving(true); setError(null);
    try {
      if (isEdit && id) {
        const templateRef = doc(db, 'templates', String(id));
        await updateDoc(templateRef, { name: templateName.trim() });
        const exercisesRef = collection(templateRef, 'exercises');
        const existing = await getDocs(exercisesRef);
        for (const exDoc of existing.docs) await deleteDoc(exDoc.ref);
        for (const ex of exercises) {
          await addDoc(exercisesRef, {
            exercise_name: ex.exercise_name, exercise_type: ex.exercise_type,
            muscle_groups: ex.muscle_groups || [], sets_count: ex.sets_count,
            rest_seconds: ex.rest_seconds, order: ex.order, notes: ex.notes,
          });
        }
        router.push('/');
      } else {
        const templateRef = await addDoc(collection(db, 'templates'), {
          name: templateName.trim(), created_at: Timestamp.now(), order: 0,
        });
        const exercisesRef = collection(templateRef, 'exercises');
        for (const ex of exercises) {
          await addDoc(exercisesRef, {
            exercise_name: ex.exercise_name, exercise_type: ex.exercise_type,
            muscle_groups: ex.muscle_groups || [], sets_count: ex.sets_count,
            rest_seconds: ex.rest_seconds, order: ex.order, notes: ex.notes,
          });
        }
        for (const ex of exercises) {
          // Update catalog usage count
          if (ex.catalog_id) {
            const catalogRef = doc(db, 'exercises_catalog', ex.catalog_id);
            const catalogSnap = await getDoc(catalogRef);
            if (catalogSnap.exists()) {
              await updateDoc(catalogRef, {
                usage_count: (catalogSnap.data().usage_count || 0) + 1,
              });
            }
          } else {
            // Fallback: find by name for old templates without catalog_id
            const catalogRef = collection(db, 'exercises_catalog');
            const catalogSnap = await getDocs(query(catalogRef, orderBy('usage_count', 'desc')));
            const match = catalogSnap.docs.find(d => d.data().name?.toLowerCase() === ex.exercise_name.toLowerCase());
            if (match) {
              await updateDoc(match.ref, {
                usage_count: (match.data().usage_count || 0) + 1,
              });
            }
          }
        }
        router.push('/');
      }
    } catch (err) {
      console.error('Save error:', err);
      setError(err instanceof Error ? err.message : 'Failed to save');
      setSaving(false);
    }
  };

  const s = {
    page: { maxWidth: '800px', margin: '0 auto', padding: '2rem' },
    heading: { fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1.5rem', color: 'var(--text-primary)' },
    error: { background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(239,68,68,0.2)' },
    input: { width: '100%', padding: '0.5rem 0.75rem', border: '1px solid var(--input-border)', borderRadius: '0.375rem', fontSize: '1rem', background: 'var(--input-bg)', color: 'var(--text-primary)' },
    label: { display: 'block', fontWeight: '600', marginBottom: '0.5rem', color: 'var(--text-primary)' },
    smallLabel: { display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' },
    btnPrimary: { padding: '0.75rem', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', cursor: 'pointer', fontWeight: '600' },
    btnSecondary: { padding: '0.75rem', background: 'var(--border)', color: 'var(--text-primary)', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', cursor: 'pointer' },
    btnDanger: { padding: '0.25rem 0.5rem', border: '1px solid var(--danger)', borderRadius: '0.25rem', background: 'transparent', color: 'var(--danger)', cursor: 'pointer' },
    btnEdit: { padding: '0.25rem 0.5rem', border: '1px solid var(--accent)', borderRadius: '0.25rem', background: 'transparent', color: 'var(--accent)', cursor: 'pointer' },
    exerciseRow: (isDragging: boolean, isTouchSelected: boolean) => ({
      display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem',
      background: isDragging ? 'var(--accent)' : isTouchSelected ? 'rgba(99,102,241,0.2)' : 'var(--bg-secondary)',
      borderRadius: '0.5rem', border: isTouchSelected ? '2px solid var(--accent)' : '1px solid var(--border)',
      cursor: 'grab', opacity: isDragging ? 0.3 : 1,
      transition: 'all 0.2s ease',
    }),
    dropIndicator: {
      height: '3px',
      background: 'var(--accent)',
      borderRadius: '2px',
      margin: '4px 0',
      boxShadow: '0 0 8px var(--accent)',
      transition: 'all 0.15s ease',
    },
    addForm: { padding: '1rem', background: 'var(--bg-card)', borderRadius: '0.5rem', border: editIndex !== null ? '1px solid var(--warning)' : '1px solid var(--accent)', marginBottom: '1.5rem' },
    muscleGroupChip: (selected: boolean) => ({
      padding: '0.25rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem',
      background: selected ? 'var(--accent)' : 'var(--bg-secondary)',
      color: selected ? 'white' : 'var(--text-secondary)',
      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
      cursor: 'pointer',
    }),
  };

  if (loading) return <div style={{ ...s.page, textAlign: 'center', padding: '4rem' }}><p style={{ color: 'var(--text-secondary)' }}>Loading...</p></div>;

  return (
    <>
      <Head><title>{isEdit ? 'Edit Template' : 'New Template'} | Solo Leveling</title></Head>
      <main style={s.page}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h1 style={{ ...s.heading, marginBottom: 0 }}>{isEdit ? 'Edit Template' : 'Create New Template'}</h1>
          <button onClick={() => router.push('/catalog')} style={{ ...s.btnSecondary, padding: '0.5rem 1rem', fontSize: '0.875rem' }}>📚 Catalog</button>
        </div>
        {error && <div style={s.error}>{error}</div>}

        <div style={{ marginBottom: '1.5rem' }}>
          <label style={s.label}>Template Name</label>
          <input type="text" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="e.g., Push Day A" style={s.input} />
        </div>

        {exercises.length > 0 && (
          <div style={{ marginBottom: '1.5rem' }}>
            <h2 style={{ fontSize: '1.125rem', fontWeight: '600', marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
              Exercises ({exercises.length})
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '400', marginLeft: '0.5rem' }}>
                (drag or tap to reorder)
              </span>
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              {exercises.map((ex, idx) => {
                const isDragging = dragIndex === idx;
                const isDropTarget = dropTargetIndex === idx && dragIndex !== null && dragIndex !== idx;
                return (
                  <div key={idx}>
                    {isDropTarget && <div style={s.dropIndicator} />}
                    <div
                      draggable
                      onDragStart={() => handleDragStart(idx)}
                      onDragOver={(e) => handleDragOver(e, idx)}
                      onDrop={handleDrop}
                      onDragEnd={handleDragEnd}
                      onTouchStart={() => handleTouchStart(idx)}
                      onClick={() => { if (touchIndex !== null && touchIndex !== idx) handleTouchSwap(idx); else if (touchIndex !== null) setTouchIndex(null); }}
                      style={s.exerciseRow(isDragging, touchIndex === idx)}
                    >
                      <div style={{ flex: 1, pointerEvents: 'none' }}>
                        <div style={{ fontWeight: '500', color: isDragging ? 'white' : 'var(--text-primary)' }}>
                          <span style={{ color: isDragging ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)', marginRight: '0.5rem' }}>☰</span>
                          {isDragging ? '?' : idx + 1}. {ex.exercise_name}
                        </div>
                        {ex.muscle_groups && ex.muscle_groups.length > 0 && (
                          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                            {ex.muscle_groups.map(mg => (
                              <span key={mg} style={{ fontSize: '0.65rem', padding: '1px 4px', background: isDragging ? 'rgba(255,255,255,0.2)' : 'var(--bg-card)', borderRadius: '4px', color: isDragging ? 'white' : 'var(--text-muted)', border: `1px solid ${isDragging ? 'rgba(255,255,255,0.3)' : 'var(--border)'}` }}>{mg}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span style={{ fontSize: '0.875rem', color: isDragging ? 'rgba(255,255,255,0.8)' : 'var(--text-muted)', pointerEvents: 'none' }}>{ex.sets_count} sets × {ex.rest_seconds}s</span>
                      <div style={{ display: 'flex', gap: '0.25rem' }} onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => startEdit(idx)} style={{ ...s.btnEdit, color: isDragging ? 'white' : 'var(--accent)', borderColor: isDragging ? 'white' : 'var(--accent)' }}>✎</button>
                        <button onClick={() => removeExercise(idx)} style={{ ...s.btnDanger, color: isDragging ? 'white' : 'var(--danger)', borderColor: isDragging ? 'white' : 'var(--danger)' }}>✕</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div style={s.addForm}>
          <h3 style={{ fontSize: '1rem', fontWeight: '600', marginBottom: '0.75rem', color: editIndex !== null ? 'var(--warning)' : 'var(--accent)' }}>
            {editIndex !== null ? 'Edit Exercise' : 'Add Exercise'}
          </h3>

          {/* Quick Presets */}
          {catalogSuggestions.length > 0 && editIndex === null && (
            <div style={{ marginBottom: '1rem' }}>
              <label style={s.smallLabel}>Quick Presets</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
                {catalogSuggestions.slice(0, 12).map((preset) => (
                  <button key={preset.id} onClick={() => selectSuggestion(preset.id, preset.name, preset.type, preset.muscle_groups || [])}
                    style={{ padding: '0.35rem 0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '999px', color: 'var(--text-primary)', fontSize: '0.8rem', cursor: 'pointer' }}>
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Exercise Name */}
          <div style={{ marginBottom: '0.75rem', position: 'relative' }}>
            <label style={s.smallLabel}>Exercise Name</label>
            <input type="text" value={formExerciseName} onChange={(e) => { setFormExerciseName(e.target.value); setShowSuggestions(true); }} onFocus={() => setShowSuggestions(true)} onBlur={() => setTimeout(() => setShowSuggestions(false), 200)} placeholder="e.g., Bench Press" style={s.input} />
            {showSuggestions && filteredSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '0.375rem', boxShadow: '0 4px 12px rgba(0,0,0,0.3)', zIndex: 10, maxHeight: '200px', overflowY: 'auto' }}>
                {filteredSuggestions.map((s) => (
                  <div key={s.id} onMouseDown={() => selectSuggestion(s.id, s.name, s.type, s.muscle_groups || [])} style={{ padding: '0.5rem 0.75rem', cursor: 'pointer', borderBottom: '1px solid var(--border)', color: 'var(--text-primary)' }}>
                    {s.name} <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({s.type})</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Type */}
          <div style={{ marginBottom: '0.75rem' }}>
            <label style={s.smallLabel}>Type</label>
            <select value={formExerciseType} onChange={(e) => setFormExerciseType(e.target.value as any)} style={s.input}>
              {EXERCISE_TYPES.map((type) => (<option key={type} value={type}>{type.charAt(0).toUpperCase() + type.slice(1)}</option>))}
            </select>
          </div>

          {/* Muscle Groups */}
          <div style={{ marginBottom: '0.75rem' }}>
            <label style={s.smallLabel}>Target Muscle Groups</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {MUSCLE_GROUPS.map(mg => (
                <span key={mg} onClick={() => toggleMuscleGroup(mg)} style={s.muscleGroupChip(formMuscleGroups.includes(mg))}>{mg}</span>
              ))}
            </div>
          </div>

          {/* Sets & Rest */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div>
              <label style={s.smallLabel}>Sets</label>
              <input type="number" min="1" value={formSetsCount} onChange={(e) => setFormSetsCount(Number(e.target.value))} style={s.input} />
            </div>
            <div>
              <label style={s.smallLabel}>Rest (seconds)</label>
              <input type="number" min="0" value={formRestSeconds} onChange={(e) => setFormRestSeconds(Number(e.target.value))} style={s.input} />
            </div>
          </div>

          {/* Notes */}
          <div style={{ marginBottom: '0.75rem' }}>
            <label style={s.smallLabel}>Notes (optional)</label>
            <input type="text" value={formNotes} onChange={(e) => setFormNotes(e.target.value)} placeholder="e.g., Grip width: shoulder-width" style={s.input} />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={saveExercise} disabled={!formExerciseName.trim()} style={{ flex: 1, padding: '0.5rem', background: formExerciseName.trim() ? (editIndex !== null ? 'var(--warning)' : 'var(--accent)') : 'var(--border)', color: formExerciseName.trim() ? 'white' : 'var(--text-muted)', border: 'none', borderRadius: '0.375rem', fontSize: '1rem', cursor: formExerciseName.trim() ? 'pointer' : 'not-allowed', fontWeight: '600' }}>
              {editIndex !== null ? 'Update Exercise' : 'Add Exercise'}
            </button>
            {editIndex !== null && (
              <button onClick={resetForm} style={{ ...s.btnSecondary, flex: 0, padding: '0.5rem 1rem' }}>Cancel</button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <button onClick={() => router.push('/')} style={{ ...s.btnSecondary, flex: 1 }}>Cancel</button>
          <button onClick={handleSave} disabled={saving} style={{ ...s.btnPrimary, flex: 2, background: saving ? 'var(--text-muted)' : 'var(--accent)', cursor: saving ? 'not-allowed' : 'pointer' }}>{saving ? 'Saving...' : isEdit ? 'Update Template' : 'Create Template'}</button>
        </div>
      </main>
    </>
  );
}
