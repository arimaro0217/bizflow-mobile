// =============================================================================
// GET /api/summary - 外部AI（ChatGPT Actions等）向け 資金繰り・案件サマリー取得
// =============================================================================

import { Decimal } from 'decimal.js';
import { format, isSameMonth, startOfMonth } from 'date-fns';
import {
    authenticateRequest,
    getAdminDb,
    setCorsHeaders,
    type ApiRequest,
    type ApiResponse,
} from './_lib/firebaseAdmin.js';

function toSafeDecimal(value: unknown): Decimal {
    if (value === null || value === undefined || value === '') return new Decimal(0);
    const normalized = String(value).replace(/,/g, '').trim();
    if (!normalized) return new Decimal(0);
    try {
        const d = new Decimal(normalized);
        return d.isFinite() ? d : new Decimal(0);
    } catch {
        return new Decimal(0);
    }
}

function toDate(value: unknown): Date | null {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
        return (value as { toDate: () => Date }).toDate();
    }
    return null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }

    if (req.method !== 'GET') {
        res.status(405).json({ error: 'Method not allowed. Use GET.' });
        return;
    }

    const auth = await authenticateRequest(req);
    if ('error' in auth) {
        res.status(auth.status).json({ error: auth.error });
        return;
    }

    try {
        const db = getAdminDb();
        const userRef = db.collection('users').doc(auth.uid);

        const [txSnap, clientSnap, projectSnap] = await Promise.all([
            userRef.collection('transactions').orderBy('transactionDate', 'desc').get(),
            userRef.collection('clients').get(),
            userRef.collection('projects').get(),
        ]);

        const now = new Date();
        const monthStart = startOfMonth(now);

        let accrualIncome = new Decimal(0);
        let accrualExpense = new Decimal(0);
        let cashIn = new Decimal(0);
        let cashOut = new Decimal(0);
        let unsettledReceivable = new Decimal(0);
        let unsettledPayable = new Decimal(0);
        let unsettledReceivableCount = 0;
        let unsettledPayableCount = 0;

        const recentTransactions: Record<string, unknown>[] = [];

        txSnap.docs.forEach((docSnap, idx) => {
            const data = docSnap.data();
            const type = data.type === 'expense' ? 'expense' : 'income';
            const amt = toSafeDecimal(data.amount);
            const txDate = toDate(data.transactionDate);
            const stDate = toDate(data.settlementDate) || txDate;
            const isSettled = Boolean(data.isSettled);

            if (txDate && isSameMonth(txDate, monthStart)) {
                if (type === 'income') accrualIncome = accrualIncome.plus(amt);
                else accrualExpense = accrualExpense.plus(amt);
            }

            if (stDate && isSameMonth(stDate, monthStart)) {
                if (type === 'income') cashIn = cashIn.plus(amt);
                else cashOut = cashOut.plus(amt);
            }

            if (!isSettled) {
                if (type === 'income') {
                    unsettledReceivable = unsettledReceivable.plus(amt);
                    unsettledReceivableCount++;
                } else {
                    unsettledPayable = unsettledPayable.plus(amt);
                    unsettledPayableCount++;
                }
            }

            if (idx < 10) {
                recentTransactions.push({
                    id: docSnap.id,
                    type,
                    amount: amt.toString(),
                    transactionDate: txDate ? format(txDate, 'yyyy-MM-dd') : null,
                    settlementDate: stDate ? format(stDate, 'yyyy-MM-dd') : null,
                    isSettled,
                    clientId: data.clientId || null,
                    projectId: data.projectId || null,
                    memo: data.memo || null,
                });
            }
        });

        const clients = clientSnap.docs.map((d) => {
            const c = d.data();
            return {
                id: d.id,
                name: c.name,
                clientType: c.clientType || 'customer',
                isImmediateSettlement: Boolean(c.isImmediateSettlement),
            };
        });

        const projects = projectSnap.docs.map((d) => {
            const p = d.data();
            return {
                id: d.id,
                title: p.title,
                status: p.status,
                estimatedAmount: p.estimatedAmount,
                clientId: p.clientId,
            };
        });

        res.status(200).json({
            asOf: format(now, 'yyyy-MM-dd'),
            currentMonth: format(now, 'yyyy-MM'),
            monthlySummary: {
                accrualIncome: accrualIncome.toString(),
                accrualExpense: accrualExpense.toString(),
                accrualProfit: accrualIncome.minus(accrualExpense).toString(),
                cashIn: cashIn.toString(),
                cashOut: cashOut.toString(),
                cashLandingNet: cashIn.minus(cashOut).toString(),
            },
            unsettled: {
                receivableAmount: unsettledReceivable.toString(),
                receivableCount: unsettledReceivableCount,
                payableAmount: unsettledPayable.toString(),
                payableCount: unsettledPayableCount,
            },
            clients,
            activeProjects: projects.filter((p) => p.status !== 'completed'),
            recentTransactions,
        });
    } catch (error) {
        console.error('[API /summary] error:', error);
        res.status(500).json({ error: 'Failed to fetch summary.' });
    }
}
