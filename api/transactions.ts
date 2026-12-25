// =============================================================================
// POST /api/transactions - 外部AI（ChatGPT Actions等）向け 取引登録API
// =============================================================================

import { z } from 'zod';
import { addMonths, format, isAfter, lastDayOfMonth, parseISO, setDate, startOfDay } from 'date-fns';
import { FieldValue } from 'firebase-admin/firestore';
import {
    authenticateRequest,
    getAdminDb,
    setCorsHeaders,
    type ApiRequest,
    type ApiResponse,
} from './_lib/firebaseAdmin.js';

const createTransactionSchema = z.object({
    type: z.enum(['income', 'expense']),
    amount: z.union([z.string(), z.number()]).transform((val) => String(val).replace(/,/g, '').trim()),
    transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    settlementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    clientId: z.string().optional(),
    clientName: z.string().optional(),
    projectId: z.string().optional(),
    projectTitle: z.string().optional(),
    memo: z.string().optional(),
    isSettled: z.boolean().optional(),
});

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
        closingDate = closingDay === 99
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

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }

    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed. Use POST.' });
        return;
    }

    const auth = authenticateRequest(req);
    if ('error' in auth) {
        res.status(auth.status).json({ error: auth.error });
        return;
    }

    try {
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

        const db = getAdminDb();
        const userRef = db.collection('users').doc(auth.uid);

        // 発生日（未指定時は当日正午）
        const txDate = input.transactionDate ? parseISO(input.transactionDate) : new Date();
        txDate.setHours(12, 0, 0, 0);

        // 取引先解決（clientId 優先、なければ clientName で部分一致検索）
        let resolvedClientId: string | undefined = input.clientId;
        let matchedClientData: Record<string, unknown> | null = null;

        if (resolvedClientId) {
            const cSnap = await userRef.collection('clients').doc(resolvedClientId).get();
            if (cSnap.exists) {
                matchedClientData = cSnap.data() || null;
            } else {
                resolvedClientId = undefined;
            }
        } else if (input.clientName) {
            const qName = input.clientName.trim().toLowerCase();
            const cListSnap = await userRef.collection('clients').get();
            const match = cListSnap.docs.find((d) =>
                String(d.data().name || '').toLowerCase().includes(qName)
            );
            if (match) {
                resolvedClientId = match.id;
                matchedClientData = match.data();
            }
        }

        // 案件解決（projectId 優先、なければ projectTitle で部分一致検索）
        let resolvedProjectId: string | undefined = input.projectId;
        let matchedProjectTitle: string | null = null;

        if (resolvedProjectId) {
            const pSnap = await userRef.collection('projects').doc(resolvedProjectId).get();
            if (pSnap.exists) {
                matchedProjectTitle = String(pSnap.data()?.title || '');
            } else {
                resolvedProjectId = undefined;
            }
        } else if (input.projectTitle) {
            const qTitle = input.projectTitle.trim().toLowerCase();
            const pListSnap = await userRef.collection('projects').get();
            const match = pListSnap.docs.find((d) =>
                String(d.data().title || '').toLowerCase().includes(qTitle)
            );
            if (match) {
                resolvedProjectId = match.id;
                matchedProjectTitle = String(match.data().title || '');
            }
        }

        // 決済予定日の決定
        let stDate: Date;
        if (input.settlementDate) {
            stDate = parseISO(input.settlementDate);
        } else if (matchedClientData) {
            stDate = calculateSettlementDate(
                txDate,
                Number(matchedClientData.closingDay ?? 99),
                Number(matchedClientData.paymentMonthOffset ?? 1),
                Number(matchedClientData.paymentDay ?? 99),
                Boolean(matchedClientData.isImmediateSettlement)
            );
        } else {
            stDate = new Date(txDate);
        }
        stDate.setHours(12, 0, 0, 0);

        const docPayload: Record<string, unknown> = {
            uid: auth.uid,
            type: input.type,
            amount: String(numericAmount),
            taxRate: '0.1',
            transactionDate: txDate,
            settlementDate: stDate,
            isSettled: input.isSettled ?? false,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
        };

        if (resolvedClientId) docPayload.clientId = resolvedClientId;
        if (resolvedProjectId) docPayload.projectId = resolvedProjectId;
        if (input.memo?.trim()) docPayload.memo = input.memo.trim();

        const createdRef = await userRef.collection('transactions').add(docPayload);

        res.status(201).json({
            id: createdRef.id,
            type: input.type,
            amount: String(numericAmount),
            transactionDate: format(txDate, 'yyyy-MM-dd'),
            settlementDate: format(stDate, 'yyyy-MM-dd'),
            isSettled: input.isSettled ?? false,
            clientId: resolvedClientId || null,
            clientName: matchedClientData ? String(matchedClientData.name || '') : null,
            projectId: resolvedProjectId || null,
            projectTitle: matchedProjectTitle,
            memo: input.memo?.trim() || null,
        });
    } catch (error) {
        console.error('[API /transactions] error:', error);
        res.status(500).json({ error: 'Failed to create transaction.' });
    }
}
