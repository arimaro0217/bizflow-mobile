// =============================================================================
// /api/transactions - 外部AI（ChatGPT Actions等）向け 取引検索・登録・更新API
// =============================================================================

import { z } from 'zod';
import { addMonths, format, isAfter, lastDayOfMonth, parseISO, setDate, startOfDay } from 'date-fns';
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
    authenticateRequest,
    getAdminDb,
    setCorsHeaders,
    type ApiRequest,
    type ApiResponse,
} from './_lib/firebaseAdmin.js';

const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const amountSchema = z
    .union([z.string(), z.number()])
    .transform((val) => String(val).replace(/,/g, '').trim());

const createTransactionSchema = z.object({
    type: z.enum(['income', 'expense']),
    amount: amountSchema,
    transactionDate: dateStringSchema.optional(),
    settlementDate: dateStringSchema.optional(),
    clientId: z.string().optional(),
    clientName: z.string().optional(),
    projectId: z.string().optional(),
    projectTitle: z.string().optional(),
    memo: z.string().optional(),
    isSettled: z.boolean().optional(),
});

const updateTransactionSchema = z.object({
    id: z.string().min(1),
    type: z.enum(['income', 'expense']).optional(),
    amount: amountSchema.optional(),
    transactionDate: dateStringSchema.optional(),
    settlementDate: dateStringSchema.optional(),
    clientId: z.string().optional(),
    clientName: z.string().optional(),
    projectId: z.string().optional(),
    projectTitle: z.string().optional(),
    memo: z.string().optional(),
    isSettled: z.boolean().optional(),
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

function calculateSettlementDate(
    txDate: Date,
    closingDay: number,
    paymentMonthOffset: number,
    paymentDay: number,
    isImmediateSettlement?: boolean
): Date {
    const base = startOfDay(txDate);
    if (isImmediateSettlement) return base;

    const endOfMonth = lastDayOfMonth(base).getDate();
    const actualClosingDay = closingDay === 99 ? endOfMonth : Math.min(closingDay, endOfMonth);
    let closingDate = setDate(base, actualClosingDay);

    if (isAfter(base, closingDate)) {
        closingDate = addMonths(closingDate, 1);
        const nextMonthEnd = lastDayOfMonth(closingDate).getDate();
        closingDate =
            closingDay === 99
                ? lastDayOfMonth(closingDate)
                : setDate(closingDate, Math.min(closingDay, nextMonthEnd));
    }

    const paymentMonth = addMonths(closingDate, paymentMonthOffset);
    if (paymentDay === 99) {
        return lastDayOfMonth(paymentMonth);
    }
    const maxDay = lastDayOfMonth(paymentMonth).getDate();
    return setDate(paymentMonth, Math.min(paymentDay, maxDay));
}

async function resolveClient(
    userRef: DocumentReference,
    clientId?: string,
    clientName?: string
): Promise<{ id?: string; data: Record<string, unknown> | null }> {
    if (clientId) {
        const cSnap = await userRef.collection('clients').doc(clientId).get();
        return cSnap.exists ? { id: cSnap.id, data: cSnap.data() || null } : { data: null };
    }
    if (clientName) {
        const qName = clientName.trim().toLowerCase();
        const cListSnap = await userRef.collection('clients').get();
        const match = cListSnap.docs.find((d) =>
            String(d.data().name || '').toLowerCase().includes(qName)
        );
        if (match) {
            return { id: match.id, data: match.data() };
        }
    }
    return { data: null };
}

async function resolveProject(
    userRef: DocumentReference,
    projectId?: string,
    projectTitle?: string
): Promise<{ id?: string; title: string | null }> {
    if (projectId) {
        const pSnap = await userRef.collection('projects').doc(projectId).get();
        return pSnap.exists
            ? { id: pSnap.id, title: String(pSnap.data()?.title || '') }
            : { title: null };
    }
    if (projectTitle) {
        const qTitle = projectTitle.trim().toLowerCase();
        const pListSnap = await userRef.collection('projects').get();
        const match = pListSnap.docs.find((d) =>
            String(d.data().title || '').toLowerCase().includes(qTitle)
        );
        if (match) {
            return { id: match.id, title: String(match.data().title || '') };
        }
    }
    return { title: null };
}

async function handleGet(req: ApiRequest, res: ApiResponse, db: Firestore, uid: string): Promise<void> {
    const userRef = db.collection('users').doc(uid);

    const projectIdFilter = getQueryParam(req, 'projectId');
    const projectTitleFilter = getQueryParam(req, 'projectTitle')?.toLowerCase();
    const clientIdFilter = getQueryParam(req, 'clientId');
    const clientNameFilter = getQueryParam(req, 'clientName')?.toLowerCase();
    const keywordFilter = getQueryParam(req, 'query')?.toLowerCase();
    const fromFilter = getQueryParam(req, 'from');
    const toFilter = getQueryParam(req, 'to');
    const rawLimit = Number(getQueryParam(req, 'limit') || '30');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 30;

    const [txSnap, clientSnap, projectSnap] = await Promise.all([
        userRef.collection('transactions').orderBy('transactionDate', 'desc').get(),
        userRef.collection('clients').get(),
        userRef.collection('projects').get(),
    ]);

    const clientMap = new Map<string, string>();
    clientSnap.docs.forEach((d) => {
        clientMap.set(d.id, String(d.data().name || ''));
    });

    const projectMap = new Map<string, string>();
    projectSnap.docs.forEach((d) => {
        projectMap.set(d.id, String(d.data().title || ''));
    });

    const results: Record<string, unknown>[] = [];
    for (const docSnap of txSnap.docs) {
        const data = docSnap.data();
        const txDate = toDate(data.transactionDate);
        const stDate = toDate(data.settlementDate) || txDate;
        const txDateStr = txDate ? format(txDate, 'yyyy-MM-dd') : null;
        const stDateStr = stDate ? format(stDate, 'yyyy-MM-dd') : null;

        const clientId = typeof data.clientId === 'string' ? data.clientId : null;
        const projectId = typeof data.projectId === 'string' ? data.projectId : null;
        const clientName = clientId ? clientMap.get(clientId) || null : null;
        const projectTitle = projectId ? projectMap.get(projectId) || null : null;
        const memo = typeof data.memo === 'string' ? data.memo : null;

        if (projectIdFilter && projectId !== projectIdFilter) continue;
        if (projectTitleFilter && !(projectTitle || '').toLowerCase().includes(projectTitleFilter)) continue;
        if (clientIdFilter && clientId !== clientIdFilter) continue;
        if (clientNameFilter && !(clientName || '').toLowerCase().includes(clientNameFilter)) continue;
        if (fromFilter && (!txDateStr || txDateStr < fromFilter)) continue;
        if (toFilter && (!txDateStr || txDateStr > toFilter)) continue;
        if (keywordFilter) {
            const haystack = [memo || '', clientName || '', projectTitle || ''].join(' ').toLowerCase();
            if (!haystack.includes(keywordFilter)) continue;
        }

        results.push({
            id: docSnap.id,
            type: data.type === 'expense' ? 'expense' : 'income',
            amount: String(data.amount ?? '0'),
            transactionDate: txDateStr,
            settlementDate: stDateStr,
            isSettled: Boolean(data.isSettled),
            clientId,
            clientName,
            projectId,
            projectTitle,
            memo,
        });

        if (results.length >= limit) break;
    }

    res.status(200).json({
        count: results.length,
        transactions: results,
    });
}

async function handlePost(req: ApiRequest, res: ApiResponse, db: Firestore, uid: string): Promise<void> {
    const parsed = createTransactionSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({
            error: 'Invalid request body.',
            details: parsed.error.flatten(),
        });
        return;
    }

    const input = parsed.data;
    const numericAmount = Number(input.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        res.status(400).json({ error: 'amount must be a positive number.' });
        return;
    }

    const userRef = db.collection('users').doc(uid);

    const txDate = input.transactionDate ? parseISO(input.transactionDate) : new Date();
    txDate.setHours(12, 0, 0, 0);

    const [clientRes, projectRes] = await Promise.all([
        resolveClient(userRef, input.clientId, input.clientName),
        resolveProject(userRef, input.projectId, input.projectTitle),
    ]);

    let stDate: Date;
    if (input.settlementDate) {
        stDate = parseISO(input.settlementDate);
    } else if (clientRes.data) {
        stDate = calculateSettlementDate(
            txDate,
            Number(clientRes.data.closingDay ?? 99),
            Number(clientRes.data.paymentMonthOffset ?? 1),
            Number(clientRes.data.paymentDay ?? 99),
            Boolean(clientRes.data.isImmediateSettlement)
        );
    } else {
        stDate = new Date(txDate);
    }
    stDate.setHours(12, 0, 0, 0);

    const docPayload: Record<string, unknown> = {
        uid,
        type: input.type,
        amount: String(numericAmount),
        taxRate: '0.1',
        transactionDate: txDate,
        settlementDate: stDate,
        isSettled: input.isSettled ?? false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
    };

    if (clientRes.id) docPayload.clientId = clientRes.id;
    if (projectRes.id) docPayload.projectId = projectRes.id;
    if (input.memo?.trim()) docPayload.memo = input.memo.trim();

    const createdRef = await userRef.collection('transactions').add(docPayload);

    res.status(201).json({
        id: createdRef.id,
        type: input.type,
        amount: String(numericAmount),
        transactionDate: format(txDate, 'yyyy-MM-dd'),
        settlementDate: format(stDate, 'yyyy-MM-dd'),
        isSettled: input.isSettled ?? false,
        clientId: clientRes.id || null,
        clientName: clientRes.data ? String(clientRes.data.name || '') : null,
        projectId: projectRes.id || null,
        projectTitle: projectRes.title,
        memo: input.memo?.trim() || null,
    });
}

async function handlePatch(req: ApiRequest, res: ApiResponse, db: Firestore, uid: string): Promise<void> {
    const parsed = updateTransactionSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({
            error: 'Invalid request body.',
            details: parsed.error.flatten(),
        });
        return;
    }

    const input = parsed.data;
    const userRef = db.collection('users').doc(uid);
    const txRef = userRef.collection('transactions').doc(input.id);
    const txSnap = await txRef.get();

    if (!txSnap.exists) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
    }

    const existing = txSnap.data() || {};
    const updatePayload: Record<string, unknown> = {
        updatedAt: FieldValue.serverTimestamp(),
    };

    if (input.type !== undefined) updatePayload.type = input.type;

    if (input.amount !== undefined) {
        const numericAmount = Number(input.amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            res.status(400).json({ error: 'amount must be a positive number.' });
            return;
        }
        updatePayload.amount = String(numericAmount);
    }

    if (input.transactionDate !== undefined) {
        const txDate = parseISO(input.transactionDate);
        txDate.setHours(12, 0, 0, 0);
        updatePayload.transactionDate = txDate;
    }

    if (input.settlementDate !== undefined) {
        const stDate = parseISO(input.settlementDate);
        stDate.setHours(12, 0, 0, 0);
        updatePayload.settlementDate = stDate;
    }

    if (input.isSettled !== undefined) updatePayload.isSettled = input.isSettled;
    if (input.memo !== undefined) updatePayload.memo = input.memo.trim();

    if (input.clientId !== undefined || input.clientName !== undefined) {
        const clientRes = await resolveClient(userRef, input.clientId, input.clientName);
        if (clientRes.id) updatePayload.clientId = clientRes.id;
    }

    if (input.projectId !== undefined || input.projectTitle !== undefined) {
        const projectRes = await resolveProject(userRef, input.projectId, input.projectTitle);
        if (projectRes.id) updatePayload.projectId = projectRes.id;
    }

    await txRef.update(updatePayload);

    const updatedTxDate = toDate(updatePayload.transactionDate ?? existing.transactionDate);
    const updatedStDate = toDate(updatePayload.settlementDate ?? existing.settlementDate);

    res.status(200).json({
        id: input.id,
        type: updatePayload.type ?? existing.type,
        amount: String(updatePayload.amount ?? existing.amount ?? '0'),
        transactionDate: updatedTxDate ? format(updatedTxDate, 'yyyy-MM-dd') : null,
        settlementDate: updatedStDate ? format(updatedStDate, 'yyyy-MM-dd') : null,
        isSettled: Boolean(updatePayload.isSettled ?? existing.isSettled),
        clientId: (updatePayload.clientId ?? existing.clientId) || null,
        projectId: (updatePayload.projectId ?? existing.projectId) || null,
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
        } else if (req.method === 'POST') {
            await handlePost(req, res, db, auth.uid);
        } else if (req.method === 'PATCH') {
            await handlePatch(req, res, db, auth.uid);
        } else {
            res.status(405).json({ error: 'Method not allowed. Use GET, POST, or PATCH.' });
        }
    } catch (error) {
        console.error('[API /transactions] error:', error);
        res.status(500).json({ error: 'Failed to process transaction request.' });
    }
}
