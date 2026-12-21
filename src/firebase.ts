import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// authDomain bawaan tetap domain Firebase lama. Setelah proxy /__/auth/*
// ter-deploy DAN redirect URI https://miratrade.biz.id/__/auth/handler
// ditambahkan di Google Cloud Console, set env build
// VITE_FIREBASE_AUTH_DOMAIN=miratrade.biz.id lalu deploy ulang agar layar
// login Google menampilkan domain MiraTrade. Rollback: hapus env itu.
const authDomainOverride = (
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || ''
).trim();
const app = initializeApp(
  authDomainOverride
    ? { ...firebaseConfig, authDomain: authDomainOverride }
    : firebaseConfig
);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  // Jangan pernah menampilkan JSON mentah berisi uid/email/path akun ke
  // pengguna. Log hanya kode + jenis operasi (tanpa identitas), pesan yang
  // dilempar bahasa manusia.
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);
  console.error('Firestore Error:', { code: code || 'unknown', operationType });
  void path;
  if (code === 'permission-denied' || /insufficient permissions/i.test(rawMessage)) {
    throw new Error(
      'Data belum bisa disimpan ke cloud karena izin Firestore belum mengizinkan penyimpanan ini. ' +
        'Admin perlu men-deploy firestore.rules terbaru, lalu coba lagi.'
    );
  }
  if (code === 'unavailable' || /offline|network/i.test(rawMessage)) {
    throw new Error(
      'Penyimpanan cloud sedang tidak terjangkau (jaringan). Coba lagi sebentar lagi.'
    );
  }
  throw new Error('Penyimpanan cloud gagal. Coba lagi sebentar lagi.');
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
