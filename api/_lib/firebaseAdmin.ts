// =============================================================================
// _lib/firebaseAdmin.ts - Vercel Serverless Functions 用 Firebase Admin & 認証
// =============================================================================

import { createHash, timingSafeEqual } from 'node:crypto';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface ApiRequest {
    method?: string;
    headers: Record<string, string | string[] | undefined>;
    body?: unknown;
    query?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
    setHeader: (name: string, value: string) => void;
    status: (code: number) => ApiResponse;
    json: (body: unknown) => void;
    end: (body?: string) => void;
}

export function setCorsHeaders(res: ApiResponse): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
}

export function hashApiToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

function ensureAdminApp(): void {
    if (getApps().length === 0) {
        const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        if (!rawJson) {
            throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON environment variable is not set.');
        }
        const serviceAccount = JSON.parse(rawJson) as ServiceAccount;
        initializeApp({
            credential: cert(serviceAccount),
        });
    }
}

export type AuthResult =
    | { ok: true; uid: string }
    | { ok: false; status: number; error: string };

function extractBearerToken(req: ApiRequest): string | null {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    const rawHeader = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    if (!rawHeader || !rawHeader.startsWith('Bearer ')) {
        return null;
    }
    const token = rawHeader.slice('Bearer '.length).trim();
    return token || null;
}

/**
 * Bearer トークンを検証し、対象ユーザー UID を返す
 * 1. 環境変数 GANTACT_API_TOKEN + GANTACT_USER_UID による認証（従来方式）
 * 2. アプリ内で発行されたユーザー別 API トークン（Firestore api_tokens コレクション）
 */
export async function authenticateRequest(req: ApiRequest): Promise<AuthResult> {
    const token = extractBearerToken(req);
    if (!token) {
        return { ok: false, status: 401, error: 'Missing or invalid Authorization Bearer header.' };
    }

    const expectedToken = process.env.GANTACT_API_TOKEN;
    const targetUid = process.env.GANTACT_USER_UID;
    if (expectedToken && targetUid && safeEqual(token, expectedToken)) {
        return { ok: true, uid: targetUid };
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        return {
            ok: false,
            status: 500,
            error: 'Server configuration error: FIREBASE_SERVICE_ACCOUNT_JSON is missing.',
        };
    }

    try {
        const db = getAdminDb();
        const tokenHash = hashApiToken(token);
        const tokenSnap = await db.collection('api_tokens').doc(tokenHash).get();
        if (!tokenSnap.exists) {
            return { ok: false, status: 403, error: 'Invalid API token.' };
        }
        const data = tokenSnap.data();
        if (!data || typeof data.uid !== 'string' || !data.uid) {
            return { ok: false, status: 403, error: 'Invalid API token record.' };
        }
        return { ok: true, uid: data.uid };
    } catch (error) {
        console.error('[authenticateRequest] error:', error);
        return { ok: false, status: 500, error: 'Authentication check failed.' };
    }
}

/**
 * Firebase Auth ID トークンを検証し、ログイン中のユーザー UID を返す
 */
export async function authenticateFirebaseUser(req: ApiRequest): Promise<AuthResult> {
    const idToken = extractBearerToken(req);
    if (!idToken) {
        return { ok: false, status: 401, error: 'Missing or invalid Authorization Bearer header.' };
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        return {
            ok: false,
            status: 500,
            error: 'Server configuration error: FIREBASE_SERVICE_ACCOUNT_JSON is missing.',
        };
    }

    try {
        ensureAdminApp();
        const decoded = await getAuth().verifyIdToken(idToken);
        return { ok: true, uid: decoded.uid };
    } catch (error) {
        console.error('[authenticateFirebaseUser] error:', error);
        return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token.' };
    }
}

/**
 * Firebase Admin Firestore インスタンスを取得
 */
export function getAdminDb(): Firestore {
    ensureAdminApp();
    return getFirestore();
}
