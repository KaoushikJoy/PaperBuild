import { getApps, initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, type Auth, type User } from 'firebase/auth';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ?? '',
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ?? '',
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ?? '',
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ?? '',
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ?? '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ?? '',
  measurementId: (import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined)?.trim() || undefined,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let auth: Auth | null = null;
if (isFirebaseConfigured) {
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
}

export function initAuth(
  onAuthSuccess?: (user: User) => void,
  onAuthFailure?: () => void
): () => void {
  if (!auth) {
    queueMicrotask(() => onAuthFailure?.());
    return () => undefined;
  }
  return onAuthStateChanged(auth, (user) => {
    if (user) onAuthSuccess?.(user);
    else onAuthFailure?.();
  });
}

export async function getFirebaseIdToken(): Promise<string | null> {
  if (!auth) return null;
  try {
    return auth.currentUser ? await auth.currentUser.getIdToken() : null;
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  try {
    sessionStorage.removeItem('paperbuild_drive_credential');
  } catch {
    // Legacy credential cleanup is best-effort.
  }
  if (auth) await auth.signOut();
}
