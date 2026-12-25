// =============================================================================
// /api/projects - 外部AI（ChatGPT Actions等）向け 案件検索・更新API
// =============================================================================

import { z } from 'zod';
import { format } from 'date-fns';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
    authenticateRequest,
    getAdminDb,
    setCorsHeaders,
    type ApiRequest,
    type ApiResponse,
} from './_lib/firebaseAdmin.js';

const updateProjectSchema = z.object({
    id: z.string().min(1),
    title: z.string().min(1).optional(),
    estimatedAmount: z
        .union([z.string(), z.number()])
        .transform((val) => String(val).replace(/,/g, '').trim())
        .optional(),
    status: z.enum(['draft', 'confirmed', 'completed']).optional(),
    memo: z.string().optional(),
});

function toDate(value: unknown): Date | null {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (
        typeof value === 'object' &&
        value !== null &&
        'toDate' in value &&
        typeof (value as { toDate: () => Date }).toDate === 'function'
    ) {
        return (value as { toDate: () => Date }).toDate();
    }
    return null;
}

function getQueryParam(req: ApiRequest, key: string): string | undefined {
    const raw = req.query?.[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}

async function handleGet(req: ApiRequest, res: ApiResponse, db: Firestore, uid: string): Promise<void> {
    const userRef = db.collection('users').doc(uid);

    const titleFilter = getQueryParam(req, 'title')?.toLowerCase();
    const clientNameFilter = getQueryParam(req, 'clientName')?.toLowerCase();
    const statusFilter = getQueryParam(req, 'status');
    const rawLimit = Number(getQueryParam(req, 'limit') || '30');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 30;

    const [projectSnap, clientSnap] = await Promise.all([
        userRef.collection('projects').get(),
        userRef.collection('clients').get(),
    ]);

    const clientMap = new Map<string, string>();
    clientSnap.docs.forEach((d) => {
        clientMap.set(d.id, String(d.data().name || ''));
    });

    const results: Record<string, unknown>[] = [];
    for (const docSnap of projectSnap.docs) {
        const data = docSnap.data();
        const title = String(data.title || '');
        const clientId = typeof data.clientId === 'string' ? data.clientId : null;
        const clientName = clientId ? clientMap.get(clientId) || null : null;
        const status = typeof data.status === 'string' ? data.status : 'confirmed';

        if (titleFilter && !title.toLowerCase().includes(titleFilter)) continue;
        if (clientNameFilter && !(clientName || '').toLowerCase().includes(clientNameFilter)) continue;
        if (statusFilter && status !== statusFilter) continue;

        const startDate = toDate(data.startDate);
        const endDate = toDate(data.endDate);

        results.push({
            id: docSnap.id,
            title,
            status,
            estimatedAmount: String(data.estimatedAmount ?? '0'),
            clientId,
            clientName,
            startDate: startDate ? format(startDate, 'yyyy-MM-dd') : null,
            endDate: endDate ? format(endDate, 'yyyy-MM-dd') : null,
            memo: typeof data.memo === 'string' ? data.memo : null,
        });

        if (results.length >= limit) break;
    }

    res.status(200).json({
        count: results.length,
        projects: results,
    });
}

async function handlePatch(req: ApiRequest, res: ApiResponse, db: Firestore, uid: string): Promise<void> {
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({
            error: 'Invalid request body.',
            details: parsed.error.flatten(),
        });
        return;
    }

    const input = parsed.data;
    const projectRef = db.collection('users').doc(uid).collection('projects').doc(input.id);
    const projectSnap = await projectRef.get();

    if (!projectSnap.exists) {
        res.status(404).json({ error: 'Project not found.' });
        return;
    }

    const existing = projectSnap.data() || {};
    const updatePayload: Record<string, unknown> = {
        updatedAt: FieldValue.serverTimestamp(),
    };

    if (input.title !== undefined) updatePayload.title = input.title.trim();
    if (input.status !== undefined) updatePayload.status = input.status;
    if (input.memo !== undefined) updatePayload.memo = input.memo.trim();
    if (input.estimatedAmount !== undefined) {
        const numericAmount = Number(input.estimatedAmount);
        if (!Number.isFinite(numericAmount) || numericAmount < 0) {
            res.status(400).json({ error: 'estimatedAmount must be a non-negative number.' });
            return;
        }
        updatePayload.estimatedAmount = String(numericAmount);
    }

    await projectRef.update(updatePayload);

    res.status(200).json({
        id: input.id,
        title: updatePayload.title ?? existing.title,
        status: updatePayload.status ?? existing.status,
        estimatedAmount: String(updatePayload.estimatedAmount ?? existing.estimatedAmount ?? '0'),
        clientId: existing.clientId || null,
        memo: (updatePayload.memo ?? existing.memo) || null,
    });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }

    const auth = await authenticateRequest(req);
    if ('error' in auth) {
        res.status(auth.status).json({ error: auth.error });
        return;
    }

    try {
        const db = getAdminDb();
        if (req.method === 'GET') {
            await handleGet(req, res, db, auth.uid);
        } else if (req.method === 'PATCH') {
            await handlePatch(req, res, db, auth.uid);
        } else {
            res.status(405).json({ error: 'Method not allowed. Use GET or PATCH.' });
        }
    } catch (error) {
        console.error('[API /projects] error:', error);
        res.status(500).json({ error: 'Failed to process project request.' });
    }
}
