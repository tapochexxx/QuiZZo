// =========================================================
// Firebase leaderboard integration
// =========================================================
// 1. Create a free project at https://console.firebase.google.com
// 2. Enable "Firestore Database" (start in test mode, or use the
//    security rules suggested in README.md).
// 3. Project settings -> your apps -> Web app -> copy the config
//    object and paste it below, replacing firebaseConfig.
// 4. That's it — no build step needed, this file talks to Firebase
//    straight from the browser via the CDN modules below.
//
// Until you fill in a real config, the site automatically falls
// back to a local-only leaderboard (stored in this browser only),
// so everything keeps working out of the box.
// =========================================================

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const isConfigured = !Object.values(firebaseConfig).some(
  (v) => typeof v === "string" && v.startsWith("YOUR_")
);

let firestore = null;
let firestoreApi = null;

async function initFirebase() {
  if (!isConfigured || firestore) return firestore;
  try {
    const [{ initializeApp }, fsApi] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js")
    ]);
    const app = initializeApp(firebaseConfig);
    firestoreApi = fsApi;
    firestore = fsApi.getFirestore(app);
    return firestore;
  } catch (err) {
    console.warn("Firebase недоступен, использую локальный рейтинг.", err);
    return null;
  }
}

function localKey(quizId) {
  return `quizforge:leaderboard:${quizId}`;
}

function readLocalLeaderboard(quizId) {
  try {
    return JSON.parse(localStorage.getItem(localKey(quizId)) || "[]");
  } catch {
    return [];
  }
}

function writeLocalEntry(quizId, entry) {
  const list = readLocalLeaderboard(quizId);
  list.push(entry);
  list.sort((a, b) => b.score - a.score || a.timeUsed - b.timeUsed);
  localStorage.setItem(localKey(quizId), JSON.stringify(list.slice(0, 50)));
}

/**
 * Submit a score. entry = { name, score, total, timeUsed }
 * Returns { mode: "cloud" | "local" }
 */
export async function submitScore(quizId, entry) {
  const payload = { ...entry, createdAt: Date.now() };
  const db = await initFirebase();

  if (db && firestoreApi) {
    try {
      const { collection, addDoc } = firestoreApi;
      await addDoc(collection(db, "leaderboards", quizId, "entries"), payload);
      return { mode: "cloud" };
    } catch (err) {
      console.warn("Не удалось записать в Firestore, сохраняю локально.", err);
    }
  }

  writeLocalEntry(quizId, payload);
  return { mode: "local" };
}

/**
 * Fetch top N leaderboard entries for a quiz.
 * Returns { mode: "cloud" | "local", entries: [...] }
 */
export async function getLeaderboard(quizId, max = 10) {
  const db = await initFirebase();

  if (db && firestoreApi) {
    try {
      const { collection, query, orderBy, limit, getDocs } = firestoreApi;
      const q = query(
        collection(db, "leaderboards", quizId, "entries"),
        orderBy("score", "desc"),
        orderBy("timeUsed", "asc"),
        limit(max)
      );
      const snap = await getDocs(q);
      return { mode: "cloud", entries: snap.docs.map((d) => d.data()) };
    } catch (err) {
      console.warn("Не удалось прочитать Firestore, показываю локальный рейтинг.", err);
    }
  }

  return { mode: "local", entries: readLocalLeaderboard(quizId).slice(0, max) };
}

export const firebaseIsConfigured = isConfigured;
