import Head from 'next/head';
import { useRouter } from 'next/router';
import { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, query, orderBy, getDocs, doc, updateDoc, deleteDoc, addDoc, Timestamp, getDoc, writeBatch } from 'firebase/firestore';
import type { ExerciseCatalog } from '../types';

const EXERCISE_TYPES = ['strength', 'timed', 'cardio'] as const;

const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps',
  'Quads', 'Hamstrings', 'Glutes', 'Calves',
  'Abs', 'Obliques', 'Forearms', 'Traps', 'Lats',
  'Cardio', 'Full Body',
];

export default function ExerciseCatalogPage() {
  const router = useRouter();
  const [exercises, setExercises] = useState<ExerciseCatalog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Toast timer
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  // Edit state
  const [editExercise, setEditExercise] = useState<ExerciseCatalog | null>(null);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<'strength' | 'timed' | 'cardio'>('strength');
  const [editMuscleGroups, setEditMuscleGroups] = useState<string[]>([]);

  // Add new state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'strength' | 'timed' | 'cardio'>('strength');
  const [newMuscleGroups, setNewMuscleGroups] = useState<string[]>([]);

  // Search and filter
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>('');
  const [filterMuscleGroup, setFilterMuscleGroup] = useState<string>('');

  const [saving, setSaving] = useState(false);

  useEffect(() => { loadCatalog(); }, []);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const catalogRef = collection(db, 'exercises_catalog');
      const catalogSnap = await getDocs(query(catalogRef, orderBy('usage_count', 'desc')));
      setExercises(catalogSnap.docs.map(d => ({ id: d.id, ...d.data() } as ExerciseCatalog)));
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load catalog'); }
    finally { setLoading(false); }
  };

  const toggleMuscleGroup = (mg: string, isEdit: boolean) => {
    if (isEdit) {
      setEditMuscleGroups(prev => prev.includes(mg) ? prev.filter(m => m !== mg) : [...prev, mg]);
    } else {
      setNewMuscleGroups(prev => prev.includes(mg) ? prev.filter(m => m !== mg) : [...prev, mg]);
    }
  };

  const startEdit = (ex: ExerciseCatalog) => {
    setEditExercise(ex);
    setEditName(ex.name);
    setEditType(ex.type);
    setEditMuscleGroups(ex.muscle_groups || []);
    setShowAddForm(false);
    setError(null);
  };

  const cancelEdit = () => {
    setEditExercise(null); setEditName(''); setEditType('strength'); setEditMuscleGroups([]);
  };

  // Check if exercise name already exists (case-insensitive, punctuation-normalized)
  const normalizeName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameExists = (name: string, excludeId?: string): boolean => {
    const normalized = normalizeName(name.trim());
    return exercises.some(ex => normalizeName(ex.name) === normalized && ex.id !== excludeId);
  };

  const handleUpdate = async () => {
    if (!editExercise || !editName.trim()) return;
    if (nameExists(editName, editExercise.id)) {
      setError(`"${editName.trim()}" already exists in catalog`);
      return;
    }
    setSaving(true); setError(null);
    try {
      const exRef = doc(db, 'exercises_catalog', editExercise.id);
      await updateDoc(exRef, {
        name: editName.trim(),
        type: editType,
        muscle_groups: editMuscleGroups,
      });
      setSuccess('Exercise updated');
      cancelEdit();
      loadCatalog();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update');
    }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}" from catalog? This won't affect existing templates.`)) return;
    try {
      await deleteDoc(doc(db, 'exercises_catalog', id));
      setSuccess('Exercise deleted');
      loadCatalog();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete'); }
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    if (nameExists(newName)) {
      setError(`"${newName.trim()}" already exists in catalog`);
      return;
    }
    setSaving(true); setError(null);
    try {
      await addDoc(collection(db, 'exercises_catalog'), {
        name: newName.trim(),
        type: newType,
        muscle_groups: newMuscleGroups,
        created_at: Timestamp.now(),
        usage_count: 0,
      });
      setSuccess('Exercise added');
      setShowAddForm(false);
      setNewName(''); setNewType('strength'); setNewMuscleGroups([]);
      loadCatalog();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add'); }
    finally { setSaving(false); }
  };

  // Filter exercises
  const filteredExercises = exercises.filter(ex => {
    const matchesSearch = !searchQuery || ex.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = !filterType || ex.type === filterType;
    const matchesMuscle = !filterMuscleGroup || (ex.muscle_groups || []).includes(filterMuscleGroup);
    return matchesSearch && matchesType && matchesMuscle;
  });

  // Get available filter options from current catalog
  const availableTypes = Array.from(new Set(exercises.map(ex => ex.type))).sort();
  const availableMuscleGroups = Array.from(
    new Set(exercises.flatMap(ex => ex.muscle_groups || []))
  ).sort();

  const s = {
    page: { maxWidth: '800px', margin: '0 auto', padding: '2rem' },
    heading: { fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1rem', color: 'var(--text-primary)' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' },
    error: { background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(239,68,68,0.2)' },
    success: { background: 'rgba(16,185,129,0.1)', color: 'var(--success)', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', border: '1px solid rgba(16,185,129,0.2)' },
    card: { padding: '1rem', background: 'var(--bg-card)', borderRadius: '0.5rem', border: '1px solid var(--border)', marginBottom: '0.5rem' },
    btn: { padding: '0.5rem 1rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: '0.375rem', cursor: 'pointer' },
    btnPrimary: { padding: '0.5rem 1rem', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: '0.375rem', cursor: 'pointer', fontWeight: '600' },
    btnDanger: { padding: '0.25rem 0.5rem', border: '1px solid var(--danger)', borderRadius: '0.25rem', background: 'transparent', color: 'var(--danger)', cursor: 'pointer' },
    btnEdit: { padding: '0.25rem 0.5rem', border: '1px solid var(--accent)', borderRadius: '0.25rem', background: 'transparent', color: 'var(--accent)', cursor: 'pointer' },
    input: { width: '100%', padding: '0.5rem 0.75rem', border: '1px solid var(--input-border)', borderRadius: '0.375rem', fontSize: '1rem', background: 'var(--input-bg)', color: 'var(--text-primary)' },
    label: { display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' },
    muscleGroupChip: (selected: boolean) => ({
      padding: '0.25rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem',
      background: selected ? 'var(--accent)' : 'var(--bg-secondary)',
      color: selected ? 'white' : 'var(--text-secondary)',
      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
      cursor: 'pointer',
    }),
    editForm: { padding: '1rem', background: 'var(--bg-card)', borderRadius: '0.5rem', border: '1px solid var(--warning)', marginBottom: '1rem' },
    filterBar: { display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' as const },
  };

  return (
    <>
      <Head><title>Exercise Catalog | Solo Leveling</title></Head>
      <main style={s.page}>
        <div style={s.header}>
          <h1 style={s.heading}>Exercise Catalog</h1>
          <button onClick={() => router.push('/')} style={s.btn}>← Home</button>
        </div>
        {error && <div style={s.error}>{error}</div>}

        {/* Search and Filters */}
        <div style={s.filterBar}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search exercises..."
            style={{ ...s.input, flex: '1 1 200px' }}
          />
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)} style={{ ...s.input, flex: '0 1 150px' }}>
            <option value="">All Types</option>
            {availableTypes.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
          </select>
          <select value={filterMuscleGroup} onChange={(e) => setFilterMuscleGroup(e.target.value)} style={{ ...s.input, flex: '0 1 150px' }}>
            <option value="">All Muscles</option>
            {availableMuscleGroups.map(mg => <option key={mg} value={mg}>{mg}</option>)}
          </select>
        </div>

        {/* Add New Button */}
        <button onClick={() => { setShowAddForm(!showAddForm); setEditExercise(null); setError(null); }} style={{ ...s.btnPrimary, marginBottom: '1rem', width: '100%' }}>
          {showAddForm ? 'Cancel' : '+ Add New Exercise'}
        </button>

        {/* Add Form */}
        {showAddForm && (
          <div style={s.editForm}>
            <h3 style={{ fontSize: '1rem', fontWeight: '600', marginBottom: '0.75rem', color: 'var(--accent)' }}>New Exercise</h3>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Name</label>
              <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g., Bench Press" style={s.input} />
            </div>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Type</label>
              <select value={newType} onChange={(e) => setNewType(e.target.value as any)} style={s.input}>
                {EXERCISE_TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Muscle Groups</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {MUSCLE_GROUPS.map(mg => <span key={mg} onClick={() => toggleMuscleGroup(mg, false)} style={s.muscleGroupChip(newMuscleGroups.includes(mg))}>{mg}</span>)}
              </div>
            </div>
            <button onClick={handleAdd} disabled={!newName.trim() || saving} style={{ ...s.btnPrimary, width: '100%', background: !newName.trim() || saving ? 'var(--text-muted)' : 'var(--accent)' }}>
              {saving ? 'Adding...' : 'Add Exercise'}
            </button>
          </div>
        )}

        {/* Edit Form */}
        {editExercise && (
          <div style={s.editForm}>
            <h3 style={{ fontSize: '1rem', fontWeight: '600', marginBottom: '0.75rem', color: 'var(--warning)' }}>Edit: {editExercise.name}</h3>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Name</label>
              <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} style={s.input} />
            </div>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Type</label>
              <select value={editType} onChange={(e) => setEditType(e.target.value as any)} style={s.input}>
                {EXERCISE_TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={s.label}>Muscle Groups</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {MUSCLE_GROUPS.map(mg => <span key={mg} onClick={() => toggleMuscleGroup(mg, true)} style={s.muscleGroupChip(editMuscleGroups.includes(mg))}>{mg}</span>)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={handleUpdate} disabled={saving} style={{ ...s.btnPrimary, flex: 1, background: saving ? 'var(--text-muted)' : 'var(--warning)' }}>
                {saving ? 'Saving...' : 'Update'}
              </button>
              <button onClick={cancelEdit} style={{ ...s.btn, flex: 0 }}>Cancel</button>
            </div>
          </div>
        )}

        {/* Exercise List */}
        {loading ? <p style={{ color: 'var(--text-secondary)' }}>Loading catalog...</p> : filteredExercises.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
            <p>{exercises.length === 0 ? 'No exercises in catalog yet.' : 'No exercises match your filters.'}</p>
            {exercises.length > 0 && <p style={{ fontSize: '0.875rem' }}>Try adjusting your search or filters.</p>}
          </div>
        ) : (
          <div>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
              Showing {filteredExercises.length} of {exercises.length} exercises
            </p>
            {filteredExercises.map((ex) => (
              <div key={ex.name} style={s.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: '600', color: 'var(--text-primary)', fontSize: '1rem' }}>{ex.name}</div>
                    <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                      Type: {ex.type} | Used in {ex.usage_count || 0} template{(ex.usage_count || 0) !== 1 ? 's' : ''}
                    </div>
                    {ex.muscle_groups && ex.muscle_groups.length > 0 && (
                      <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                        {ex.muscle_groups.map(mg => (
                          <span key={mg} style={{ fontSize: '0.65rem', padding: '1px 6px', background: 'var(--bg-secondary)', borderRadius: '999px', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>{mg}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.25rem', marginLeft: '0.5rem' }}>
                    <button onClick={() => startEdit(ex)} style={s.btnEdit}>✎</button>
                    <button onClick={() => handleDelete(ex.id, ex.name)} style={s.btnDanger}>✕</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Toast Notification (Bottom) */}
        {success && (
          <div style={{
            position: 'fixed',
            bottom: '2rem',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--success)',
            color: 'white',
            padding: '0.75rem 1.5rem',
            borderRadius: '0.5rem',
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
            fontWeight: '600',
            zIndex: 100,
            animation: 'slideUp 0.3s ease',
          }}>
            {success}
          </div>
        )}
      </main>
    </>
  );
}
