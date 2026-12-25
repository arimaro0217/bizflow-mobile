// =============================================================================
// _lib/firebaseAdmin.ts - Vercel Serverless Functions 用 Firebase Admin & 認証
// =============================================================================

import { timingSafeEqual } from 'node:crypto';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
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
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
}

export type AuthResult =
    | { ok: true; uid: string }
    | { ok: false; status: number; error: string };

/**
 * Bearer トークンを検証し、対象ユーザー UID を返す
 */
export function authenticateRequest(req: ApiRequest): AuthResult {
    const expectedToken = process.env.GANTACT_API_TOKEN;
    const targetUid = process.env.GANTACT_USER_UID;

    if (!expectedToken || !targetUid) {
        return {
            ok: false,
            status: 500,
            error: 'Server configuration error: GANTACT_API_TOKEN or GANTACT_USER_UID is missing.',
        };
    }

    const authHeader = req.headers.authorization || req.headers.Authorization;
    const rawHeader = Array.isArray(authHeader) ? authHeader[0] : authHeader;

    if (!rawHeader || !rawHeader.startsWith('Bearer ')) {
        return { ok: false, status: 401, error: 'Missing or invalid Authorization Bearer header.' };
    }

    const token = rawHeader.slice('Bearer '.length).trim();
    if (!token || !safeEqual(token, expectedToken)) {
        return { ok: false, status: 403, error: 'Invalid API token.' };
    }

    return { ok: true, uid: targetUid };
}

/**
 * Firebase Admin Firestore インスタンスを取得
 */
export function getAdminDb(): Firestore {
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
    return getFirestore();
}
