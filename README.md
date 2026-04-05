# Solo Leveling

A progressive overload workout tracker built with **Next.js** and **Firebase Firestore**. Track workouts by template, log sets with weights/reps/times, visualize volume growth, and export your data.

---

## Features (Planned)

- **Template-based workouts** — create reusable exercise templates (Push Day, Leg Day, etc.)
- **Active workout sessions** — guided set-by-set logging with rest timers
- **Progressive overload tracking** — see previous session's values for each exercise (scoped to same template)
- **Calendar history** — visual calendar of past workouts with completion status
- **Volume analytics** — line charts showing strength progress per exercise over time
- **CSV export** — export workout data by date range
- **Realtime sync** — Firestore keeps data consistent across devices
- **Single-user, no auth** — simple, private, no overhead

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | Next.js 14 (Pages Router), TypeScript, React 18 |
| **Database** | Firebase Firestore (NoSQL) |
| **Charts** | Recharts |
| **Date utils** | date-fns |
| **Styling** | Tailwind CSS |
| **Hosting** | Vercel |

---

## Firestore Data Model

```
templates/{templateId}
  Fields: name, created_at, order
  exercises/{exerciseId}
    Fields: exercise_name, exercise_type, sets_count, rest_seconds, order, notes

workouts/{workoutId}
  Fields: template_id, template_name, started_at, completed_at, status, total_duration_seconds, total_volume
  exercises/{exerciseId}
    Fields: exercise_name, exercise_type, order
    sets/{setId}
      Fields: set_number, weight, reps, time_seconds, completed_at, rest_taken_seconds

exercises_catalog/{exerciseName}
  Fields: name, type, created_at, usage_count
```

---

## Project Structure

```
workout-tracker/
├── lib/
│   └── firebase.ts          # Firestore client init
├── pages/
│   ├── _app.tsx             # App wrapper
│   ├── index.tsx            # Template selection (home)
│   ├── workout.tsx          # Active workout session
│   ├── history.tsx          # Calendar + analytics + CSV export
│   └── templates/
│       └── new.tsx          # Template builder (create/edit)
├── types/
│   └── index.ts             # TypeScript types
├── .env.local               # Firebase config (gitignored)
├── package.json
├── tsconfig.json
└── tailwind.config.ts
```

---

## Setup

### 1. Clone and Install

```bash
cd workout-tracker
npm install
```

### 2. Firebase Configuration

1. Create a Firebase project at [console.firebase.google.com](https://console.firebase.google.com)
2. Enable **Cloud Firestore**
3. Create a **Web App** in Project Settings
4. Copy the config values

### 3. Environment Variables

Create `.env.local`:

```env
NEXT_PUBLIC_FIREBASE_API_KEY=your_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
NEXT_PUBLIC_FIREBASE_APP_ID=your_app_id
```

### 4. Firestore Security Rules

In Firebase Console → Firestore → **Rules**:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /templates/{templateId} {
      allow read, write: if true;
      match /exercises/{exerciseId} {
        allow read, write: if true;
      }
    }
    match /workouts/{workoutId} {
      allow read, write: if true;
      match /exercises/{exerciseId} {
        allow read, write: if true;
        match /sets/{setId} {
          allow read, write: if true;
        }
      }
    }
    match /exercises_catalog/{exerciseName} {
      allow read, write: if true;
    }
  }
}
```

### 5. Run Locally

```bash
npm run dev   # http://localhost:3000
```

### 6. Deploy to Vercel

1. Push to GitHub
2. Import in [Vercel](https://vercel.com)
3. Add environment variables
4. Auto-deploys on every push

---

## App Flow

### 1. Create Template (`/templates/new`)
- Name the template (e.g., "Push Day A")
- Add exercises with sets count, rest timer, type (strength/timed/cardio)
- Save → template stored in Firestore

### 2. Start Workout (`/` → select template)
- Pick a template from the list
- Creates a new workout document with `status: "in_progress"`
- Redirects to `/workout?workoutId=...`

### 3. Active Session (`/workout`)
- Global elapsed timer displayed
- Shows current exercise & set number
- Displays **previous session's values** (same exercise, same template)
- Enter weight/reps (or time for timed exercises)
- Click "Complete Set" → starts rest countdown
- Rest ends → notification, click to advance
- Last set → "Finish Workout" → status: "completed"

### 4. History (`/history`)
- Calendar view with workout dots
- Click a day to see workout details
- Analytics: select exercise → volume-over-time graph
- CSV export: pick date range → download

---

## License

MIT
