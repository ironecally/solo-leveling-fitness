import type { NextApiRequest, NextApiResponse } from 'next';
import admin from 'firebase-admin';

// Initialize Firebase Admin
function getAdminDb() {
  if (!admin.apps.length) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      try {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
      } catch (e) {
        admin.initializeApp({ credential: admin.credential.applicationDefault() });
      }
    } else {
      admin.initializeApp({ credential: admin.credential.applicationDefault() });
    }
  }
  return admin.firestore();
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getAdminDb();
  const collection = db.collection('exercises_catalog');

  try {
    // GET - List all exercises
    if (req.method === 'GET') {
      const snapshot = await collection.orderBy('usage_count', 'desc').get();
      const exercises = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      return res.status(200).json({ success: true, data: exercises });
    }

    // POST - Create new exercise
    if (req.method === 'POST') {
      const { name, type, muscle_groups } = req.body;
      if (!name || !type) {
        return res.status(400).json({ success: false, error: 'Name and type are required' });
      }
      // Normalize name for duplicate check: lowercase, remove punctuation/spaces
      const normalize = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normalizedName = normalize(name);
      
      // Check all exercises for normalized name match
      const allExercises = await collection.get();
      const duplicate = allExercises.docs.find(doc => 
        normalize(doc.data().name || '') === normalizedName
      );
      if (duplicate) {
        return res.status(409).json({ success: false, error: `Exercise "${duplicate.data().name}" already exists (similar to "${name}")` });
      }
      const docRef = await collection.add({
        name,
        type,
        muscle_groups: muscle_groups || [],
        created_at: admin.firestore.FieldValue.serverTimestamp(),
        usage_count: 0,
      });
      return res.status(201).json({ success: true, id: docRef.id });
    }

    // PUT - Update exercise by ID
    if (req.method === 'PUT') {
      const { id, name, type, muscle_groups } = req.body;
      if (!id) {
        return res.status(400).json({ success: false, error: 'ID is required' });
      }
      const docRef = collection.doc(id);
      const docSnap = await docRef.get();
      if (!docSnap.exists) {
        return res.status(404).json({ success: false, error: 'Exercise not found' });
      }
      await docRef.update({
        ...(name && { name }),
        ...(type && { type }),
        ...(muscle_groups !== undefined && { muscle_groups }),
      });
      return res.status(200).json({ success: true });
    }

    // DELETE - Delete exercise by ID
    if (req.method === 'DELETE') {
      const { id } = req.body;
      if (!id) {
        return res.status(400).json({ success: false, error: 'ID is required' });
      }
      const docRef = collection.doc(id);
      const docSnap = await docRef.get();
      if (!docSnap.exists) {
        return res.status(404).json({ success: false, error: 'Exercise not found' });
      }
      await docRef.delete();
      return res.status(200).json({ success: true });
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('Catalog API error:', err);
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : 'Internal error' });
  }
}
