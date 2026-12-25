// =============================================================================
// useReportAnalytics - レポート画面用の高精度集計エンジン
// =============================================================================

import { useMemo } from 'react';
import Decimal from 'decimal.js';
import {
    startOfMonth,
    endOfMonth,
    subMonths,
    startOfYear,
    endOfYear,
    addDays,
    format,
    isWithinInterval,
    isAfter,
    isBefore,
    startOfDay,
    endOfDay,
} from 'date-fns';
import { ja } from 'date-fns/locale';
import type { Client, Project, Transaction } from '../../types';
import { toSafeDecimal, calculateProfitMargin } from '../../utils/currencyMath';

export type ReportPeriod = 'month' | '3months' | '6months' | 'year' | 'all';
export type ReportBasis = 'accrual' | 'cash';

export interface PeriodSummary {
    income: string;
    expense: string;
    profit: string;
    profitMargin: number;
    incomeCount: number;
    expenseCount: number;
    incomeChangePct: number | null;
    expenseChangePct: number | null;
    profitChangePct: number | null;
}

export interface MonthlyTrendItem {
    key: string;       // yyyy-MM
    label: string;     // M月
    fullLabel: string; // yyyy年M月
    income: number;
    expense: number;
    profit: number;
    count: number;
}

export interface ClientBreakdownItem {
    id: string;
    name: string;
    amount: number;
    amountStr: string;
    count: number;
    sharePct: number;
}

export interface ProjectPLItem {
    project: Project;
    clientName: string;
    income: string;
    expense: string;
    grossProfit: string;
    profitMargin: number;
    isDeficit: boolean;
    txCount: number;
}

export interface UnsettledSummary {
    receivableAmount: string;
    receivableCount: number;
    payableAmount: string;
    payableCount: number;
    next30DaysIn: string;
    next30DaysOut: string;
    next30DaysNet: string;
}

export interface ReportAnalyticsResult {
    periodLabel: string;
    rangeStart: Date | null;
    rangeEnd: Date | null;
    filteredTransactions: Transaction[];
    summary: PeriodSummary;
    monthlyTrend: MonthlyTrendItem[];
    customerBreakdown: ClientBreakdownItem[];
    vendorBreakdown: ClientBreakdownItem[];
    projectPLList: ProjectPLItem[];
    unsettled: UnsettledSummary;
}

function getTargetDate(tx: Transaction, basis: ReportBasis): Date | null {
    if (basis === 'accrual') {
        return tx.transactionDate;
    }
    return tx.settlementDate || tx.transactionDate;
}

function calcChangePct(current: Decimal, previous: Decimal): number | null {
    if (previous.isZero()) {
        return null;
    }
    return current
        .minus(previous)
        .dividedBy(previous.abs())
        .times(100)
        .toDecimalPlaces(1)
        .toNumber();
}

export function useReportAnalytics({
    transactions,
    clients,
    projects,
    period,
    anchorMonth,
    basis,
    includeEstimates,
}: {
    transactions: Transaction[];
    clients: Client[];
    projects: Project[];
    period: ReportPeriod;
    anchorMonth: Date;
    basis: ReportBasis;
    includeEstimates: boolean;
}): ReportAnalyticsResult {
    return useMemo(() => {
        const clientMap = new Map<string, Client>(clients.map((c) => [c.id, c]));

        // 見込み取引のフィルタ
        const baseTransactions = includeEstimates
            ? transactions
            : transactions.filter((t) => !t.isEstimate && !t.id.startsWith('project-virtual-'));

        // 対象期間と前期の算出
        let rangeStart: Date | null = null;
        let rangeEnd: Date | null = null;
        let prevStart: Date | null = null;
        let prevEnd: Date | null = null;
        let periodLabel = '全期間';

        if (period === 'month') {
            rangeStart = startOfMonth(anchorMonth);
            rangeEnd = endOfMonth(anchorMonth);
            const prevMonth = subMonths(anchorMonth, 1);
            prevStart = startOfMonth(prevMonth);
            prevEnd = endOfMonth(prevMonth);
            periodLabel = format(anchorMonth, 'yyyy年M月', { locale: ja });
        } else if (period === '3months') {
            rangeStart = startOfMonth(subMonths(anchorMonth, 2));
            rangeEnd = endOfMonth(anchorMonth);
            prevStart = startOfMonth(subMonths(anchorMonth, 5));
            prevEnd = endOfMonth(subMonths(anchorMonth, 3));
            periodLabel = `${format(rangeStart, 'yyyy/M月')} 〜 ${format(rangeEnd, 'M月')}`;
        } else if (period === '6months') {
            rangeStart = startOfMonth(subMonths(anchorMonth, 5));
            rangeEnd = endOfMonth(anchorMonth);
            prevStart = startOfMonth(subMonths(anchorMonth, 11));
            prevEnd = endOfMonth(subMonths(anchorMonth, 6));
            periodLabel = `${format(rangeStart, 'yyyy/M月')} 〜 ${format(rangeEnd, 'M月')}`;
        } else if (period === 'year') {
            rangeStart = startOfYear(anchorMonth);
            rangeEnd = endOfYear(anchorMonth);
            const prevYear = subMonths(anchorMonth, 12);
            prevStart = startOfYear(prevYear);
            prevEnd = endOfYear(prevYear);
            periodLabel = format(anchorMonth, 'yyyy年', { locale: ja });
        }

        // 期間内トランザクション抽出
        const filteredTransactions = baseTransactions.filter((tx) => {
            const d = getTargetDate(tx, basis);
            if (!d) return false;
            if (!rangeStart || !rangeEnd) return true;
            return isWithinInterval(d, { start: rangeStart, end: rangeEnd });
        });

        // 前期トランザクション抽出
        const prevTransactions =
            prevStart && prevEnd
                ? baseTransactions.filter((tx) => {
                      const d = getTargetDate(tx, basis);
                      if (!d) return false;
                      return isWithinInterval(d, { start: prevStart, end: prevEnd });
                  })
                : [];

        // 当期・前期集計
        let curIncome = new Decimal(0);
        let curExpense = new Decimal(0);
        let incomeCount = 0;
        let expenseCount = 0;

        for (const tx of filteredTransactions) {
            const amt = toSafeDecimal(tx.amount);
            if (tx.type === 'income') {
                curIncome = curIncome.plus(amt);
                incomeCount++;
            } else {
                curExpense = curExpense.plus(amt);
                expenseCount++;
            }
        }

        let prevIncome = new Decimal(0);
        let prevExpense = new Decimal(0);
        for (const tx of prevTransactions) {
            const amt = toSafeDecimal(tx.amount);
            if (tx.type === 'income') {
                prevIncome = prevIncome.plus(amt);
            } else {
                prevExpense = prevExpense.plus(amt);
            }
        }

        const curProfit = curIncome.minus(curExpense);
        const prevProfit = prevIncome.minus(prevExpense);

        const summary: PeriodSummary = {
            income: curIncome.toString(),
            expense: curExpense.toString(),
            profit: curProfit.toString(),
            profitMargin: calculateProfitMargin(curProfit.toString(), curIncome.toString()),
            incomeCount,
            expenseCount,
            incomeChangePct: prevStart ? calcChangePct(curIncome, prevIncome) : null,
            expenseChangePct: prevStart ? calcChangePct(curExpense, prevExpense) : null,
            profitChangePct: prevStart ? calcChangePct(curProfit, prevProfit) : null,
        };

        // 月次推移（選択期間の月リスト、または単月時は直近6ヶ月）
        const trendMonthsCount =
            period === 'year' ? 12 : period === '3months' ? 3 : 6;
        const trendBaseEnd = period === 'year' ? endOfYear(anchorMonth) : endOfMonth(anchorMonth);
        const trendMonths: Date[] = [];
        for (let i = trendMonthsCount - 1; i >= 0; i--) {
            trendMonths.push(startOfMonth(subMonths(trendBaseEnd, i)));
        }

        const trendMap = new Map<string, { income: Decimal; expense: Decimal; count: number; date: Date }>();
        for (const m of trendMonths) {
            trendMap.set(format(m, 'yyyy-MM'), {
                income: new Decimal(0),
                expense: new Decimal(0),
                count: 0,
                date: m,
            });
        }

        for (const tx of baseTransactions) {
            const d = getTargetDate(tx, basis);
            if (!d) continue;
            const key = format(d, 'yyyy-MM');
            const entry = trendMap.get(key);
            if (!entry) continue;
            const amt = toSafeDecimal(tx.amount);
            if (tx.type === 'income') {
                entry.income = entry.income.plus(amt);
            } else {
                entry.expense = entry.expense.plus(amt);
            }
            entry.count++;
        }

        const monthlyTrend: MonthlyTrendItem[] = Array.from(trendMap.entries()).map(([key, val]) => ({
            key,
            label: format(val.date, 'M月', { locale: ja }),
            fullLabel: format(val.date, 'yyyy年M月', { locale: ja }),
            income: val.income.toNumber(),
            expense: val.expense.toNumber(),
            profit: val.income.minus(val.expense).toNumber(),
            count: val.count,
        }));

        // 取引先・支払先別内訳
        const buildBreakdown = (type: 'income' | 'expense', total: Decimal): ClientBreakdownItem[] => {
            const map = new Map<string, { name: string; amount: Decimal; count: number }>();
            for (const tx of filteredTransactions) {
                if (tx.type !== type) continue;
                const key = tx.clientId || '__none__';
                const name = tx.clientId
                    ? clientMap.get(tx.clientId)?.name || '削除された取引先'
                    : type === 'income'
                        ? '取引先未設定'
                        : '支払先未設定';
                const prev = map.get(key) || { name, amount: new Decimal(0), count: 0 };
                prev.amount = prev.amount.plus(toSafeDecimal(tx.amount));
                prev.count += 1;
                map.set(key, prev);
            }

            return Array.from(map.entries())
                .map(([id, item]) => ({
                    id,
                    name: item.name,
                    amount: item.amount.toNumber(),
                    amountStr: item.amount.toString(),
                    count: item.count,
                    sharePct: total.isZero()
                        ? 0
                        : item.amount.dividedBy(total).times(100).toDecimalPlaces(1).toNumber(),
                }))
                .sort((a, b) => b.amount - a.amount);
        };

        const customerBreakdown = buildBreakdown('income', curIncome);
        const vendorBreakdown = buildBreakdown('expense', curExpense);

        // 案件別PLランキング（全期間または関連取引がある案件）
        const projectTxMap = new Map<string, Transaction[]>();
        for (const tx of baseTransactions) {
            if (!tx.projectId) continue;
            const list = projectTxMap.get(tx.projectId) || [];
            list.push(tx);
            projectTxMap.set(tx.projectId, list);
        }

        const projectPLList: ProjectPLItem[] = projects
            .map((project) => {
                const pTxs = projectTxMap.get(project.id) || [];
                let pIncome = new Decimal(0);
                let pExpense = new Decimal(0);
                for (const tx of pTxs) {
                    const amt = toSafeDecimal(tx.amount);
                    if (tx.type === 'income') {
                        pIncome = pIncome.plus(amt);
                    } else {
                        pExpense = pExpense.plus(amt);
                    }
                }
                // まだ実取引がない案件は見込み額を売上として表示
                if (pTxs.length === 0 && includeEstimates) {
                    pIncome = toSafeDecimal(project.estimatedAmount);
                }
                const grossProfit = pIncome.minus(pExpense);
                return {
                    project,
                    clientName: clientMap.get(project.clientId)?.name || '取引先未設定',
                    income: pIncome.toString(),
                    expense: pExpense.toString(),
                    grossProfit: grossProfit.toString(),
                    profitMargin: calculateProfitMargin(grossProfit.toString(), pIncome.toString()),
                    isDeficit: grossProfit.isNegative(),
                    txCount: pTxs.length,
                };
            })
            .filter((item) => !toSafeDecimal(item.income).isZero() || !toSafeDecimal(item.expense).isZero())
            .sort((a, b) => toSafeDecimal(b.grossProfit).minus(toSafeDecimal(a.grossProfit)).toNumber());

        // 未決済・今後30日の資金繰り予測
        const todayStart = startOfDay(new Date());
        const next30End = endOfDay(addDays(todayStart, 30));

        let receivableAmount = new Decimal(0);
        let receivableCount = 0;
        let payableAmount = new Decimal(0);
        let payableCount = 0;
        let next30DaysIn = new Decimal(0);
        let next30DaysOut = new Decimal(0);

        for (const tx of baseTransactions) {
            if (tx.isSettled) continue;
            const amt = toSafeDecimal(tx.amount);
            if (tx.type === 'income') {
                receivableAmount = receivableAmount.plus(amt);
                receivableCount++;
            } else {
                payableAmount = payableAmount.plus(amt);
                payableCount++;
            }

            const settleDate = tx.settlementDate || tx.transactionDate;
            if (settleDate && !isBefore(settleDate, todayStart) && !isAfter(settleDate, next30End)) {
                if (tx.type === 'income') {
                    next30DaysIn = next30DaysIn.plus(amt);
                } else {
                    next30DaysOut = next30DaysOut.plus(amt);
                }
            }
        }

        const unsettled: UnsettledSummary = {
            receivableAmount: receivableAmount.toString(),
            receivableCount,
            payableAmount: payableAmount.toString(),
            payableCount,
            next30DaysIn: next30DaysIn.toString(),
            next30DaysOut: next30DaysOut.toString(),
            next30DaysNet: next30DaysIn.minus(next30DaysOut).toString(),
        };

        return {
            periodLabel,
            rangeStart,
            rangeEnd,
            filteredTransactions,
            summary,
            monthlyTrend,
            customerBreakdown,
            vendorBreakdown,
            projectPLList,
            unsettled,
        };
    }, [transactions, clients, projects, period, anchorMonth, basis, includeEstimates]);
}
