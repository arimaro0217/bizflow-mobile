// =============================================================================
// CalendarContainer - 案件管理カレンダー / 資金繰りカレンダーの統合コンテナ
// =============================================================================

import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Briefcase, Wallet, TrendingUp, TrendingDown, PieChart, CalendarClock } from 'lucide-react';
import { startOfMonth, isSameMonth, format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { ViewToggle } from '../../components/ui/ViewToggle';
import { SmartCalendar } from '../calendar/components/SmartCalendar';
import { Calendar } from '../calendar/Calendar';
import type { Project, Transaction, Client } from '../../types';
import { useAppStore, type ViewMode } from '../../stores/appStore';
import { getDisplayDate } from '../../lib/transactionHelpers';
import { toSafeDecimal, formatCurrency } from '../../utils/currencyMath';
import { cn } from '../../lib/utils';
import Decimal from 'decimal.js';

interface CalendarContainerProps {
    projects: Project[];
    transactions: Transaction[];
    clients: Client[];
    /** カレンダー表示用の軽量データ */
    calendarTransactions?: { date: Date; type: 'income' | 'expense'; amount?: number }[];
    onDateClick?: (date: Date) => void;
    onDateDoubleClick?: (date: Date) => void;
    onProjectClick?: (project: Project) => void;
    onProjectCopy?: (project: Project) => void;
    onTransactionClick?: (transaction: Transaction) => void;
    onTransactionDelete?: (transaction: Transaction) => void;
    onBatchSettle?: (transactions: Transaction[], nextSettled: boolean) => void;
    onOpenReport?: () => void;
    /** 日付詳細ポップアップの管理用 */
    openDetailSheet?: boolean;
    detailDate?: Date | null;
    detailTransactions?: Transaction[];
    onDetailOpenChange?: (open: boolean) => void;
}

export function CalendarContainer({
    projects,
    transactions,
    clients,
    calendarTransactions,
    onDateClick,
    onDateDoubleClick,
    onProjectClick,
    onProjectCopy,
    onTransactionClick,
    onTransactionDelete,
    onBatchSettle,
    onOpenReport,
    openDetailSheet = false,
    detailDate = null,
    detailTransactions = [],
    onDetailOpenChange,
}: CalendarContainerProps) {
    const { viewMode, setViewMode, currentMonth } = useAppStore();

    // 今月の会計サマリー計算（月でフィルタリング）
    const summary = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);

        const totals = transactions.reduce(
            (acc, tx) => {
                const txDate = getDisplayDate(tx, viewMode);
                if (!txDate || !isSameMonth(txDate, monthStart)) {
                    return acc;
                }

                const amount = toSafeDecimal(tx.amount);
                if (tx.type === 'income') {
                    acc.income = acc.income.plus(amount);
                } else {
                    acc.expense = acc.expense.plus(amount);
                }
                return acc;
            },
            { income: new Decimal(0), expense: new Decimal(0) }
        );

        // キャッシュベースでの今月着地予測（入金予定 - 支払予定）と確定済み額
        const cashTotals = transactions.reduce(
            (acc, tx) => {
                const cashDate = tx.settlementDate || tx.transactionDate;
                if (!cashDate || !isSameMonth(cashDate, monthStart)) {
                    return acc;
                }
                const amount = toSafeDecimal(tx.amount);
                if (tx.type === 'income') {
                    acc.net = acc.net.plus(amount);
                    if (tx.isSettled) acc.settledNet = acc.settledNet.plus(amount);
                } else {
                    acc.net = acc.net.minus(amount);
                    if (tx.isSettled) acc.settledNet = acc.settledNet.minus(amount);
                }
                return acc;
            },
            { net: new Decimal(0), settledNet: new Decimal(0) }
        );

        const net = totals.income.minus(totals.expense);
        const totalVolume = totals.income.plus(totals.expense);
        const incomeRatio = totalVolume.isZero()
            ? 50
            : totals.income.dividedBy(totalVolume).times(100).toNumber();

        return {
            income: totals.income.toString(),
            expense: totals.expense.toString(),
            net: net.toString(),
            isDeficit: net.isNegative(),
            incomeRatio,
            cashLandingNet: cashTotals.net.toString(),
            cashLandingDeficit: cashTotals.net.isNegative(),
            settledNet: cashTotals.settledNet.toString(),
            settledDeficit: cashTotals.settledNet.isNegative(),
        };
    }, [transactions, currentMonth, viewMode]);

    // 案件モード用の今月サマリー計算
    const projectSummary = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        const activeProjects = projects.filter((p) => p.status === 'confirmed');
        const dueThisMonth = projects.filter((p) => p.endDate && isSameMonth(p.endDate, monthStart));
        const activeAmount = activeProjects.reduce(
            (acc, p) => acc.plus(toSafeDecimal(p.estimatedAmount)),
            new Decimal(0)
        );

        return {
            activeCount: activeProjects.length,
            dueThisMonthCount: dueThisMonth.length,
            activeAmount: activeAmount.toString(),
        };
    }, [projects, currentMonth]);

    const viewOptions = [
        { label: '入金', value: 'cash', icon: <Wallet className="w-4 h-4" /> },
        { label: '発生', value: 'accrual', icon: <TrendingUp className="w-4 h-4" /> },
        { label: '案件', value: 'project', icon: <Briefcase className="w-4 h-4" /> },
    ];

    return (
        <div className="space-y-3.5">
            {/* 表示切替スイッチ */}
            <ViewToggle
                options={viewOptions}
                value={viewMode}
                onChange={(v) => setViewMode(v as ViewMode)}
                className="w-full"
            />

            {/* インタラクティブ・サマリーカード */}
            {viewMode !== 'project' ? (
                <button
                    type="button"
                    onClick={onOpenReport}
                    className="w-full text-left bg-surface/85 hover:bg-surface-light/80 backdrop-blur-md rounded-2xl p-4 border border-white/[0.07] shadow-lg shadow-black/20 transition-all group"
                >
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-medium text-gray-400">
                            {format(currentMonth, 'yyyy年M月', { locale: ja })}の{viewMode === 'cash' ? '入出金' : '発生'}サマリー
                        </span>
                        <span className="text-[11px] text-primary-400 flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                            <PieChart className="w-3 h-3" />
                            詳細レポート ›
                        </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                        <div>
                            <div className="flex items-center gap-1 text-income mb-0.5">
                                <TrendingUp className="w-3.5 h-3.5" />
                                <span className="text-[11px] font-medium">
                                    {viewMode === 'cash' ? '入金予定' : '売上'}
                                </span>
                            </div>
                            <p className="text-sm sm:text-base font-bold text-white tabular-nums truncate">
                                {formatCurrency(summary.income)}
                            </p>
                        </div>

                        <div>
                            <div className="flex items-center gap-1 text-expense mb-0.5">
                                <TrendingDown className="w-3.5 h-3.5" />
                                <span className="text-[11px] font-medium">
                                    {viewMode === 'cash' ? '支払予定' : '支出'}
                                </span>
                            </div>
                            <p className="text-sm sm:text-base font-bold text-white tabular-nums truncate">
                                {formatCurrency(summary.expense)}
                            </p>
                        </div>

                        <div className="text-right">
                            <div className="flex items-center justify-end gap-1 text-gray-400 mb-0.5">
                                <span className="text-[11px] font-medium">収支差額</span>
                            </div>
                            <p
                                className={cn(
                                    'text-sm sm:text-base font-bold tabular-nums truncate',
                                    summary.isDeficit ? 'text-amber-300' : 'text-primary-400'
                                )}
                            >
                                {formatCurrency(summary.net, { showSign: true })}
                            </p>
                        </div>
                    </div>

                    {/* 収支バランスバー（信頼のブルー × 成長のエメラルド） */}
                    <div className="mt-2.5 h-1.5 w-full bg-rose-400/25 rounded-full overflow-hidden flex">
                        <div
                            className="h-full bg-gradient-to-r from-income to-primary-400 transition-all duration-500 rounded-full"
                            style={{ width: `${Math.min(100, Math.max(0, summary.incomeRatio))}%` }}
                        />
                    </div>

                    {/* 0.5秒判断: 今月の手残り着地予測（新カードを増やさず1行で表示） */}
                    <div className="mt-2 pt-2 border-t border-white/[0.05] flex items-center justify-between text-[11px]">
                        <span className="text-gray-400">
                            {viewMode === 'cash' ? 'うち確定済キャッシュ' : '今月の手残り予測（入出金）'}
                        </span>
                        <span
                            className={cn(
                                'font-semibold tabular-nums',
                                viewMode === 'cash'
                                    ? summary.settledDeficit ? 'text-amber-300' : 'text-primary-300'
                                    : summary.cashLandingDeficit ? 'text-amber-300' : 'text-primary-300'
                            )}
                        >
                            {viewMode === 'cash'
                                ? formatCurrency(summary.settledNet, { showSign: true })
                                : formatCurrency(summary.cashLandingNet, { showSign: true })}
                        </span>
                    </div>
                </button>
            ) : (
                <div className="grid grid-cols-3 gap-2.5">
                    <div className="bg-surface/85 backdrop-blur-md rounded-2xl p-3.5 border border-white/[0.07] shadow-lg shadow-black/20">
                        <div className="flex items-center gap-1.5 text-primary-400 mb-0.5">
                            <Briefcase className="w-3.5 h-3.5" />
                            <span className="text-[11px] font-medium">進行中</span>
                        </div>
                        <p className="text-base font-bold text-white tabular-nums">
                            {projectSummary.activeCount}
                            <span className="text-xs font-normal text-gray-400 ml-0.5">件</span>
                        </p>
                    </div>
                    <div className="bg-surface/85 backdrop-blur-md rounded-2xl p-3.5 border border-white/[0.07] shadow-lg shadow-black/20">
                        <div className="flex items-center gap-1.5 text-income mb-0.5">
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span className="text-[11px] font-medium">進行中売上</span>
                        </div>
                        <p className="text-base font-bold text-white tabular-nums truncate">
                            {formatCurrency(projectSummary.activeAmount, { compact: true })}
                        </p>
                    </div>
                    <div className="bg-surface/85 backdrop-blur-md rounded-2xl p-3.5 border border-white/[0.07] shadow-lg shadow-black/20">
                        <div className="flex items-center gap-1.5 text-orange-400 mb-0.5">
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span className="text-[11px] font-medium">今月納期</span>
                        </div>
                        <p className="text-base font-bold text-white tabular-nums">
                            {projectSummary.dueThisMonthCount}
                            <span className="text-xs font-normal text-gray-400 ml-0.5">件</span>
                        </p>
                    </div>
                </div>
            )}

            {/* コンテンツエリア: モード切り替え */}
            <AnimatePresence mode="wait">
                {viewMode === 'project' ? (
                    <motion.div
                        key="project"
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        transition={{ duration: 0.2 }}
                    >
                        <SmartCalendar
                            projects={projects}
                            transactions={transactions}
                            clients={clients}
                            onDateClick={onDateClick}
                            onDateDoubleClick={onDateDoubleClick}
                            onProjectClick={onProjectClick}
                            onProjectCopy={onProjectCopy}
                            onTransactionClick={onTransactionClick}
                            onTransactionDelete={onTransactionDelete}
                            onBatchSettle={onBatchSettle}
                            openDetailSheet={openDetailSheet}
                            detailDate={detailDate}
                            detailTransactions={detailTransactions}
                            onDetailOpenChange={onDetailOpenChange}
                        />
                    </motion.div>
                ) : (
                    <motion.div
                        key="cashflow"
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 20 }}
                        transition={{ duration: 0.2 }}
                    >
                        <Calendar
                            transactions={calendarTransactions}
                            fullTransactions={transactions}
                            clients={clients}
                            onTransactionClick={onTransactionClick}
                            onDateClick={onDateClick}
                            onDateDoubleClick={onDateDoubleClick}
                            onTransactionDelete={onTransactionDelete}
                            onBatchSettle={onBatchSettle}
                            openDetailSheet={openDetailSheet}
                            detailDate={detailDate}
                            detailTransactions={detailTransactions}
                            onDetailOpenChange={onDetailOpenChange}
                        />
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

export default CalendarContainer;
