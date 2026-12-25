// =============================================================================
// /api/ai-token - ログインユーザー向けの ChatGPT 連携 API キー管理
// =============================================================================

import { randomBytes } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import {
    authenticateFirebaseUser,
    getAdminDb,
    hashApiToken,
    setCorsHeaders,
    type ApiRequest,
    type ApiResponse,
} from './_lib/firebaseAdmin.js';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }

    const auth = await authenticateFirebaseUser(req);
    if ('error' in auth) {
        res.status(auth.status).json({ error: auth.error });
        return;
    }

    const db = getAdminDb();
    const metaRef = db.collection('users').doc(auth.uid).collection('integrations').doc('chatgpt');

    try {
        if (req.method === 'GET') {
            const metaSnap = await metaRef.get();
            if (!metaSnap.exists) {
                res.status(200).json({ hasToken: false, tokenPrefix: null, updatedAt: null });
                return;
            }
            const data = metaSnap.data();
            const updatedAt =
                data?.updatedAt && typeof data.updatedAt.toDate === 'function'
                    ? data.updatedAt.toDate().toISOString()
                    : null;
            res.status(200).json({
                hasToken: Boolean(data?.tokenHash),
                tokenPrefix: typeof data?.tokenPrefix === 'string' ? data.tokenPrefix : null,
                updatedAt,
            });
            return;
        }

        if (req.method === 'POST') {
            const existingSnap = await metaRef.get();
            const oldHash = existingSnap.exists ? existingSnap.data()?.tokenHash : null;

            const newToken = `gnt_${randomBytes(24).toString('hex')}`;
            const newHash = hashApiToken(newToken);
            const tokenPrefix = newToken.slice(0, 12);

            const batch = db.batch();
            if (typeof oldHash === 'string' && oldHash) {
                batch.delete(db.collection('api_tokens').doc(oldHash));
            }
            batch.set(db.collection('api_tokens').doc(newHash), {
                uid: auth.uid,
                createdAt: FieldValue.serverTimestamp(),
            });
            batch.set(metaRef, {
                tokenHash: newHash,
                tokenPrefix,
                updatedAt: FieldValue.serverTimestamp(),
            });
            await batch.commit();

            res.status(201).json({
                token: newToken,
                tokenPrefix,
                updatedAt: new Date().toISOString(),
            });
            return;
        }

        if (req.method === 'DELETE') {
            const existingSnap = await metaRef.get();
            const oldHash = existingSnap.exists ? existingSnap.data()?.tokenHash : null;

            const batch = db.batch();
            if (typeof oldHash === 'string' && oldHash) {
                batch.delete(db.collection('api_tokens').doc(oldHash));
            }
            batch.delete(metaRef);
            await batch.commit();

            res.status(200).json({ hasToken: false });
            return;
        }

        res.status(405).json({ error: 'Method not allowed. Use GET, POST, or DELETE.' });
    } catch (error) {
        console.error('[API /ai-token] error:', error);
        res.status(500).json({ error: 'Failed to manage AI token.' });
    }
}
