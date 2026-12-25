// =============================================================================
// cashflowForecast - 60日資金ショート予知レーダー & 完了未入金ガード
// =============================================================================

import Decimal from 'decimal.js';
import { addDays, endOfDay, format, isAfter, isBefore, parseISO, startOfDay } from 'date-fns';
import { ja } from 'date-fns/locale';
import { toSafeDecimal } from './currencyMath';
import type { Project, Transaction } from '../types';

export interface CashCalibration {
    /** 基準日時点の実残高 */
    amount: string;
    /** 基準日 (yyyy-MM-dd) */
    asOfDate: string;
}

export interface CashflowDangerInfo {
    /** 最初に基準残高を下回る（マイナスになる）危険日 */
    firstDangerDate: Date;
    /** 危険日時点の予測残高 */
    projectedBalanceAtDanger: string;
    /** 60日以内で最も資金が凹む日 */
    lowestDate: Date;
    /** 60日以内の最低予測残高 */
    lowestBalance: string;
    /** 危険日当日の主な支出予定（上位3件） */
    topOutflowsOnDangerDay: { id: string; title: string; amount: string }[];
}

export interface CompletedUnpaidItem {
    project: Project;
    /** 紐づく未入金トランザクション（存在する場合） */
    unpaidTransaction: Transaction | null;
    amount: string;
}

const BASE_CASH_STORAGE_KEY_V1 = 'gantact_base_cash_v1';
const CASH_CALIBRATION_KEY = 'gantact_cash_calibration_v2';
const MONTHLY_PROFIT_GOAL_KEY = 'gantact_monthly_profit_goal_v1';

export function getSavedCashCalibration(): CashCalibration {
    try {
        const raw = localStorage.getItem(CASH_CALIBRATION_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<CashCalibration>;
            return {
                amount: parsed.amount || '',
                asOfDate: parsed.asOfDate || format(new Date(), 'yyyy-MM-dd'),
            };
        }
        // 旧形式からの後方互換マイグレーション
        const legacy = localStorage.getItem(BASE_CASH_STORAGE_KEY_V1);
        if (legacy) {
            return {
                amount: legacy,
                asOfDate: format(new Date(), 'yyyy-MM-dd'),
            };
        }
    } catch {
        // ignore
    }
    return { amount: '', asOfDate: format(new Date(), 'yyyy-MM-dd') };
}

export function saveCashCalibration(calibration: CashCalibration): void {
    try {
        const trimmed = calibration.amount.trim();
        if (!trimmed) {
            localStorage.removeItem(CASH_CALIBRATION_KEY);
            localStorage.removeItem(BASE_CASH_STORAGE_KEY_V1);
        } else {
            localStorage.setItem(
                CASH_CALIBRATION_KEY,
                JSON.stringify({
                    amount: trimmed,
                    asOfDate: calibration.asOfDate || format(new Date(), 'yyyy-MM-dd'),
                })
            );
        }
    } catch {
        // ignore
    }
}

export function getSavedMonthlyGoal(): string {
    try {
        return localStorage.getItem(MONTHLY_PROFIT_GOAL_KEY) || '';
    } catch {
        return '';
    }
}

export function saveMonthlyGoal(goal: string): void {
    try {
        const trimmed = goal.trim();
        if (!trimmed) {
            localStorage.removeItem(MONTHLY_PROFIT_GOAL_KEY);
        } else {
            localStorage.setItem(MONTHLY_PROFIT_GOAL_KEY, trimmed);
        }
    } catch {
        // ignore
    }
}

/**
 * 向こう60日間の日別入出金シミュレーションを行い、資金ショートの危険日のみを返す
 * - 基準日（asOfDate）と残高が設定されている場合、基準日より前の未決済・入力漏れは
 *   「基準残高に含まれたもの」としてリセットし、基準日以降の予定のみを積み上げる。
 */
export function analyzeCashflowDanger(
    transactions: Transaction[],
    calibration?: CashCalibration,
    horizonDays: number = 60
): CashflowDangerInfo | null {
    const today = startOfDay(new Date());
    const horizonEnd = endOfDay(addDays(today, horizonDays));

    const hasCalibration = Boolean(calibration?.amount && calibration.amount.trim() !== '');
    const anchorDate = hasCalibration && calibration?.asOfDate
        ? startOfDay(parseISO(calibration.asOfDate))
        : today;
    const validAnchor = isNaN(anchorDate.getTime()) ? today : anchorDate;

    const dailyMap = new Map<
        string,
        {
            date: Date;
            net: Decimal;
            outflows: { id: string; title: string; amount: Decimal }[];
        }
    >();

    for (const tx of transactions) {
        if (tx.isSettled) continue;
        const target = tx.settlementDate || tx.transactionDate;
        if (!target) continue;

        const targetDay = startOfDay(target);
        if (isAfter(targetDay, horizonEnd)) continue;

        // 基準残高が設定されている場合、基準日より前の予定・消し忘れはリセット扱い（除外）
        if (hasCalibration && isBefore(targetDay, validAnchor)) {
            continue;
        }

        const effectiveDay = isBefore(targetDay, today) ? today : targetDay;
        const key = format(effectiveDay, 'yyyy-MM-dd');
        const entry = dailyMap.get(key) || {
            date: effectiveDay,
            net: new Decimal(0),
            outflows: [],
        };

        const amt = toSafeDecimal(tx.amount);
        if (tx.type === 'income') {
            entry.net = entry.net.plus(amt);
        } else {
            entry.net = entry.net.minus(amt);
            entry.outflows.push({
                id: tx.id,
                title: tx.memo?.split('\n')[0] || '支払予定',
                amount: amt,
            });
        }

        dailyMap.set(key, entry);
    }

    if (dailyMap.size === 0) return null;

    const sortedDays = Array.from(dailyMap.values()).sort(
        (a, b) => a.date.getTime() - b.date.getTime()
    );

    let runningBalance = toSafeDecimal(calibration?.amount || '0');
    let firstDangerDay: (typeof sortedDays)[number] | null = null;
    let firstDangerBalance = new Decimal(0);
    let lowestDay: (typeof sortedDays)[number] | null = null;
    let lowestBalance = runningBalance;

    for (const dayEntry of sortedDays) {
        runningBalance = runningBalance.plus(dayEntry.net);

        if (runningBalance.isNegative() && !firstDangerDay) {
            firstDangerDay = dayEntry;
            firstDangerBalance = runningBalance;
        }

        if (runningBalance.lessThan(lowestBalance)) {
            lowestBalance = runningBalance;
            lowestDay = dayEntry;
        }
    }

    if (!firstDangerDay || !lowestDay) {
        return null;
    }

    const topOutflows = [...firstDangerDay.outflows]
        .sort((a, b) => b.amount.minus(a.amount).toNumber())
        .slice(0, 3)
        .map((o) => ({
            id: o.id,
            title: o.title,
            amount: o.amount.toString(),
        }));

    return {
        firstDangerDate: firstDangerDay.date,
        projectedBalanceAtDanger: firstDangerBalance.toString(),
        lowestDate: lowestDay.date,
        lowestBalance: lowestBalance.toString(),
        topOutflowsOnDangerDay: topOutflows,
    };
}

/**
 * 完了（completed）ステータスなのに未入金の案件を検知する（請求・入金忘れゼロガード）
 */
export function findCompletedUnpaidProjects(
    projects: Project[],
    transactions: Transaction[],
    recentDaysLimit: number = 90
): CompletedUnpaidItem[] {
    const result: CompletedUnpaidItem[] = [];
    const cutoff = startOfDay(addDays(new Date(), -recentDaysLimit));

    for (const project of projects) {
        if (project.status !== 'completed') continue;
        // 古すぎる過去案件はアラート対象外にしてノイズを防止
        if (project.endDate && isBefore(startOfDay(project.endDate), cutoff)) continue;

        const incomeTxs = transactions.filter(
            (t) =>
                t.projectId === project.id &&
                t.type === 'income' &&
                !t.id.startsWith('project-virtual-')
        );

        if (incomeTxs.length === 0) {
            if (toSafeDecimal(project.estimatedAmount).isPositive()) {
                result.push({
                    project,
                    unpaidTransaction: null,
                    amount: project.estimatedAmount,
                });
            }
            continue;
        }

        const unpaid = incomeTxs.find((t) => !t.isSettled);
        if (unpaid) {
            result.push({
                project,
                unpaidTransaction: unpaid,
                amount: unpaid.amount,
            });
        }
    }

    return result;
}

export function formatDangerDateLabel(date: Date): string {
    return format(date, 'M月d日 (E)', { locale: ja });
}
