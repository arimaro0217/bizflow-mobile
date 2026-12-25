// =============================================================================
// ReportPage - 収支・資金繰りレポート画面
// =============================================================================

import { useMemo, useState } from 'react';
import {
    ArrowLeft,
    ChevronLeft,
    ChevronRight,
    Download,
    PieChart,
    TrendingUp,
    TrendingDown,
    Wallet,
    AlertCircle,
    Building2,
    FolderKanban,
    ArrowUpRight,
    ArrowDownRight,
    Sparkles,
    CheckCircle2,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { addMonths, subMonths, addYears, subYears, format } from 'date-fns';
import { toast } from 'sonner';
import { AppLayout } from '../components/layout/AppLayout';
import { cn } from '../lib/utils';
import { formatCurrency, toSafeDecimal } from '../utils/currencyMath';
import {
    analyzeCashflowDanger,
    formatDangerDateLabel,
    type CashCalibration,
} from '../utils/cashflowForecast';
import {
    useReportAnalytics,
    type ReportPeriod,
    type ReportBasis,
    type MonthlyTrendItem,
    type ClientBreakdownItem,
} from '../features/report/useReportAnalytics';
import type { Client, Project, Transaction } from '../types';

interface ReportPageProps {
    onBack: () => void;
    transactions: Transaction[];
    clients: Client[];
    projects: Project[];
    cashCalibration?: CashCalibration;
    onUpdateCalibration?: (calibration: CashCalibration) => void;
    monthlyGoal?: string;
    onUpdateMonthlyGoal?: (goal: string) => void;
    onSelectProject?: (project: Project) => void;
    onSelectTransaction?: (transaction: Transaction) => void;
    onSettleTransaction?: (transaction: Transaction) => void;
}

type BreakdownTab = 'customer' | 'vendor' | 'project';

const PERIOD_OPTIONS: { id: ReportPeriod; label: string }[] = [
    { id: 'month', label: '単月' },
    { id: '3months', label: '3ヶ月' },
    { id: '6months', label: '6ヶ月' },
    { id: 'year', label: '年間' },
    { id: 'all', label: '全期間' },
];

export default function ReportPage({
    onBack,
    transactions,
    clients,
    projects,
    cashCalibration,
    onUpdateCalibration,
    monthlyGoal = '',
    onUpdateMonthlyGoal,
    onSelectProject,
    onSelectTransaction,
    onSettleTransaction,
}: ReportPageProps) {
    const [period, setPeriod] = useState<ReportPeriod>('month');
    const [anchorMonth, setAnchorMonth] = useState<Date>(() => new Date());
    const [basis, setBasis] = useState<ReportBasis>('accrual');
    const [includeEstimates, setIncludeEstimates] = useState<boolean>(true);
    const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('customer');
    const [selectedTrendKey, setSelectedTrendKey] = useState<string | null>(null);
    const [showUnsettledList, setShowUnsettledList] = useState<boolean>(false);
    const [baseCashInput, setBaseCashInput] = useState<string>(cashCalibration?.amount || '');
    const [asOfDateInput, setAsOfDateInput] = useState<string>(
        cashCalibration?.asOfDate || format(new Date(), 'yyyy-MM-dd')
    );
    const [goalInput, setGoalInput] = useState<string>(monthlyGoal);
    const [showGoalEditor, setShowGoalEditor] = useState<boolean>(false);

    const cashflowDanger = useMemo(
        () => analyzeCashflowDanger(transactions, cashCalibration, 60),
        [transactions, cashCalibration]
    );

    const analytics = useReportAnalytics({
        transactions,
        clients,
        projects,
        period,
        anchorMonth,
        basis,
        includeEstimates,
    });

    const handleStepAnchor = (dir: -1 | 1) => {
        if (period === 'year') {
            setAnchorMonth((prev) => (dir > 0 ? addYears(prev, 1) : subYears(prev, 1)));
        } else {
            setAnchorMonth((prev) => (dir > 0 ? addMonths(prev, 1) : subMonths(prev, 1)));
        }
        setSelectedTrendKey(null);
    };

    const handleExportCSV = () => {
        if (analytics.filteredTransactions.length === 0) {
            toast.error('出力対象の取引がありません');
            return;
        }
        const clientMap = new Map(clients.map((c) => [c.id, c.name]));
        const projectMap = new Map(projects.map((p) => [p.id, p.title]));

        const headers = ['種別', '発生日', '入出金予定日', '決済状態', '金額', '取引先・支払先', '関連案件', 'メモ'];
        const rows = analytics.filteredTransactions.map((tx) => {
            const typeLabel = tx.type === 'income' ? '収入' : '支出';
            const txDate = tx.transactionDate ? format(tx.transactionDate, 'yyyy-MM-dd') : '';
            const stDate = tx.settlementDate ? format(tx.settlementDate, 'yyyy-MM-dd') : '';
            const settled = tx.isSettled ? '決済済' : '未決済';
            const clientName = tx.clientId ? clientMap.get(tx.clientId) || '' : '';
            const projectName = tx.projectId ? projectMap.get(tx.projectId) || '' : '';
            const memo = (tx.memo || '').replace(/\r?\n/g, ' ');
            return [typeLabel, txDate, stDate, settled, tx.amount, clientName, projectName, memo]
                .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
                .join(',');
        });

        const bom = '\uFEFF';
        const csvContent = bom + [headers.join(','), ...rows].join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `gantact-report-${format(new Date(), 'yyyyMMdd-HHmm')}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast.success(`${analytics.filteredTransactions.length}件をCSV出力しました`);
    };

    const selectedTrendItem: MonthlyTrendItem | null =
        analytics.monthlyTrend.find((m) => m.key === selectedTrendKey) ||
        analytics.monthlyTrend[analytics.monthlyTrend.length - 1] ||
        null;

    const maxTrendValue = Math.max(
        1,
        ...analytics.monthlyTrend.flatMap((m) => [m.income, m.expense])
    );

    const headerContent = (
        <div className="flex items-center justify-between h-16 px-4 w-full max-w-5xl mx-auto">
            <div className="flex items-center">
                <button
                    onClick={onBack}
                    className="p-2 -ml-2 rounded-full hover:bg-surface-light transition-colors mr-2"
                    aria-label="戻る"
                >
                    <ArrowLeft className="w-6 h-6 text-gray-400" />
                </button>
                <h1 className="text-xl font-bold text-white flex items-center gap-2">
                    <PieChart className="w-5 h-5 text-blue-400" />
                    レポート
                </h1>
            </div>

            <button
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-light hover:bg-surface text-xs font-medium text-gray-200 transition-colors border border-white/5"
            >
                <Download className="w-4 h-4 text-primary-400" />
                CSV出力
            </button>
        </div>
    );

    const isDeficit = toSafeDecimal(analytics.summary.profit).isNegative();

    return (
        <AppLayout header={headerContent}>
            <div className="max-w-5xl mx-auto px-4 pb-24 space-y-5">
                {/* 1. 期間・集計条件コントロール */}
                <div className="bg-surface rounded-2xl p-4 border border-white/5 space-y-3">
                    {/* 期間ピル */}
                    <div className="grid grid-cols-5 gap-1.5 bg-surface-dark p-1 rounded-xl">
                        {PERIOD_OPTIONS.map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                    setPeriod(opt.id);
                                    setSelectedTrendKey(null);
                                }}
                                className={cn(
                                    'py-2 rounded-lg text-xs font-medium transition-colors',
                                    period === opt.id
                                        ? 'bg-primary-600 text-white shadow-sm'
                                        : 'text-gray-400 hover:text-white'
                                )}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {/* 対象期間ナビゲーション＆基準切替 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2">
                            {period !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleStepAnchor(-1)}
                                    className="p-1.5 rounded-lg bg-surface-light hover:bg-white/10 text-gray-300 transition-colors"
                                    aria-label="前の期間"
                                >
                                    <ChevronLeft className="w-4 h-4" />
                                </button>
                            )}
                            <span className="text-sm font-semibold text-white min-w-[110px] text-center">
                                {analytics.periodLabel}
                            </span>
                            {period !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleStepAnchor(1)}
                                    className="p-1.5 rounded-lg bg-surface-light hover:bg-white/10 text-gray-300 transition-colors"
                                    aria-label="次の期間"
                                >
                                    <ChevronRight className="w-4 h-4" />
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            {/* 基準切替 */}
                            <div className="flex bg-surface-dark p-0.5 rounded-lg border border-white/5">
                                <button
                                    type="button"
                                    onClick={() => setBasis('accrual')}
                                    className={cn(
                                        'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                                        basis === 'accrual'
                                            ? 'bg-primary-600 text-white'
                                            : 'text-gray-400 hover:text-white'
                                    )}
                                >
                                    発生ベース
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setBasis('cash')}
                                    className={cn(
                                        'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                                        basis === 'cash'
                                            ? 'bg-primary-600 text-white'
                                            : 'text-gray-400 hover:text-white'
                                    )}
                                >
                                    入出金ベース
                                </button>
                            </div>

                            {/* 見込み含むトグル */}
                            <button
                                type="button"
                                onClick={() => setIncludeEstimates((v) => !v)}
                                className={cn(
                                    'flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                                    includeEstimates
                                        ? 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                                        : 'bg-surface-dark border-white/5 text-gray-500'
                                )}
                            >
                                <Sparkles className="w-3.5 h-3.5" />
                                見込み含む
                            </button>
                        </div>
                    </div>
                </div>

                {/* 2. ヒーローKPIカード（純利益・売上・支出） */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* 純利益（メイン） */}
                    <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={cn(
                            'rounded-2xl p-5 border',
                            isDeficit
                                ? 'bg-expense/10 border-expense/20'
                                : 'bg-gradient-to-br from-primary-600/20 to-surface border-primary-500/20'
                        )}
                    >
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-gray-300">純利益（収支差額）</span>
                            <div className="flex items-center gap-2">
                                {onUpdateMonthlyGoal && (
                                    <button
                                        type="button"
                                        onClick={() => setShowGoalEditor((v) => !v)}
                                        className="text-[11px] text-primary-300 hover:text-primary-200 underline-offset-2 hover:underline"
                                    >
                                        {monthlyGoal ? `目標 ${formatCurrency(monthlyGoal, { compact: true })}` : '目標設定'}
                                    </button>
                                )}
                                <ChangeBadge pct={analytics.summary.profitChangePct} />
                            </div>
                        </div>
                        {showGoalEditor && onUpdateMonthlyGoal && (
                            <div className="mb-2.5 flex items-center gap-1.5">
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={goalInput}
                                    onChange={(e) => setGoalInput(e.target.value)}
                                    placeholder="今月の目標利益（円）"
                                    className="flex-1 min-w-0 bg-surface-dark border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white placeholder-gray-500 outline-none focus:border-primary-400"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        const cleaned = goalInput.replace(/[^\d]/g, '');
                                        onUpdateMonthlyGoal(cleaned);
                                        setGoalInput(cleaned);
                                        setShowGoalEditor(false);
                                        toast.success(cleaned ? '目標利益を設定しました' : '目標利益をクリアしました');
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-primary-500/20 hover:bg-primary-500/30 text-primary-300 text-[11px] font-semibold shrink-0 transition-colors"
                                >
                                    保存
                                </button>
                            </div>
                        )}
                        <p className={cn(
                            'text-3xl font-bold tabular-nums mb-3',
                            isDeficit ? 'text-expense' : 'text-white'
                        )}>
                            {formatCurrency(analytics.summary.profit, { showSign: true })}
                        </p>
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-gray-400">利益率</span>
                                <span className={cn(
                                    'font-semibold',
                                    analytics.summary.profitMargin >= 20
                                        ? 'text-income'
                                        : analytics.summary.profitMargin >= 0
                                            ? 'text-yellow-400'
                                            : 'text-expense'
                                )}>
                                    {analytics.summary.profitMargin}%
                                </span>
                            </div>
                            <div className="h-1.5 bg-black/30 rounded-full overflow-hidden">
                                <div
                                    className={cn(
                                        'h-full rounded-full transition-all duration-500',
                                        analytics.summary.profitMargin >= 20
                                            ? 'bg-income'
                                            : analytics.summary.profitMargin >= 0
                                                ? 'bg-yellow-400'
                                                : 'bg-expense'
                                    )}
                                    style={{
                                        width: `${Math.min(100, Math.max(0, analytics.summary.profitMargin))}%`,
                                    }}
                                />
                            </div>
                        </div>
                    </motion.div>

                    {/* 売上 */}
                    <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 }}
                        className="bg-surface rounded-2xl p-5 border border-white/5 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-gray-400 flex items-center gap-1.5">
                                <TrendingUp className="w-4 h-4 text-income" />
                                売上合計 ({analytics.summary.incomeCount}件)
                            </span>
                            <ChangeBadge pct={analytics.summary.incomeChangePct} />
                        </div>
                        <p className="text-2xl font-bold text-income tabular-nums">
                            {formatCurrency(analytics.summary.income)}
                        </p>
                        <p className="text-xs text-gray-500 mt-2">
                            {basis === 'accrual' ? '発生日ベース集計' : '入金予定・決済日ベース集計'}
                        </p>
                    </motion.div>

                    {/* 支出 */}
                    <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.1 }}
                        className="bg-surface rounded-2xl p-5 border border-white/5 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-gray-400 flex items-center gap-1.5">
                                <TrendingDown className="w-4 h-4 text-expense" />
                                支出合計 ({analytics.summary.expenseCount}件)
                            </span>
                            <ChangeBadge pct={analytics.summary.expenseChangePct} invertColor />
                        </div>
                        <p className="text-2xl font-bold text-expense tabular-nums">
                            {formatCurrency(analytics.summary.expense)}
                        </p>
                        <p className="text-xs text-gray-500 mt-2">
                            外注費・経費の合計
                        </p>
                    </motion.div>
                </div>

                {/* 3. 月次推移チャート（タップで月別詳細確認） */}
                <div className="bg-surface rounded-2xl p-5 border border-white/5">
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h2 className="text-sm font-semibold text-white">月次推移</h2>
                            <p className="text-xs text-gray-500">バーをタップすると各月の詳細を確認できます</p>
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                            <span className="flex items-center gap-1 text-gray-300">
                                <span className="w-2.5 h-2.5 rounded-sm bg-income" />
                                収入
                            </span>
                            <span className="flex items-center gap-1 text-gray-300">
                                <span className="w-2.5 h-2.5 rounded-sm bg-expense" />
                                支出
                            </span>
                        </div>
                    </div>

                    {/* 棒グラフ */}
                    <div className="grid gap-2 items-end h-40 pt-4 pb-1" style={{ gridTemplateColumns: `repeat(${analytics.monthlyTrend.length}, minmax(0, 1fr))` }}>
                        {analytics.monthlyTrend.map((item) => {
                            const incomeH = Math.max(4, Math.round((item.income / maxTrendValue) * 100));
                            const expenseH = Math.max(4, Math.round((item.expense / maxTrendValue) * 100));
                            const isSelected = selectedTrendItem?.key === item.key;

                            return (
                                <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => setSelectedTrendKey(item.key)}
                                    className={cn(
                                        'flex flex-col items-center gap-1.5 h-full justify-end rounded-xl p-1 transition-colors',
                                        isSelected ? 'bg-white/10 ring-1 ring-primary-500/50' : 'hover:bg-white/5'
                                    )}
                                >
                                    <div className="flex items-end gap-1 w-full justify-center h-28">
                                        <div
                                            className="w-2.5 sm:w-3.5 bg-income/90 rounded-t-md transition-all duration-300"
                                            style={{ height: `${item.income === 0 ? 3 : incomeH}%` }}
                                        />
                                        <div
                                            className="w-2.5 sm:w-3.5 bg-expense/90 rounded-t-md transition-all duration-300"
                                            style={{ height: `${item.expense === 0 ? 3 : expenseH}%` }}
                                        />
                                    </div>
                                    <span className={cn(
                                        'text-[11px] font-medium',
                                        isSelected ? 'text-white' : 'text-gray-500'
                                    )}>
                                        {item.label}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* 選択月の詳細パネル */}
                    {selectedTrendItem && (
                        <div className="mt-4 pt-3 border-t border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-white">
                                {selectedTrendItem.fullLabel}（{selectedTrendItem.count}件）
                            </span>
                            <div className="flex items-center gap-4 tabular-nums">
                                <span className="text-income">
                                    収入 {formatCurrency(String(selectedTrendItem.income))}
                                </span>
                                <span className="text-expense">
                                    支出 {formatCurrency(String(selectedTrendItem.expense))}
                                </span>
                                <span className={cn(
                                    'font-semibold',
                                    selectedTrendItem.profit >= 0 ? 'text-white' : 'text-expense'
                                )}>
                                    差額 {formatCurrency(String(selectedTrendItem.profit), { showSign: true })}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                {/* 4. 未決済残高＆今後30日の資金繰り予測 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-surface rounded-2xl p-5 border border-white/5 space-y-3">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 text-yellow-400" />
                                未決済残高（全期間）
                            </h2>
                            {(analytics.unsettled.receivableCount > 0 || analytics.unsettled.payableCount > 0) && (
                                <button
                                    type="button"
                                    onClick={() => setShowUnsettledList((v) => !v)}
                                    className="text-xs text-primary-400 hover:text-primary-300 font-medium transition-colors"
                                >
                                    {showUnsettledList ? '閉じる' : '一覧・消込 ›'}
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 bg-surface-dark rounded-xl">
                                <p className="text-xs text-gray-400 mb-1">
                                    未入金 ({analytics.unsettled.receivableCount}件)
                                </p>
                                <p className="text-lg font-bold text-income tabular-nums">
                                    {formatCurrency(analytics.unsettled.receivableAmount)}
                                </p>
                            </div>
                            <div className="p-3 bg-surface-dark rounded-xl">
                                <p className="text-xs text-gray-400 mb-1">
                                    未払い ({analytics.unsettled.payableCount}件)
                                </p>
                                <p className="text-lg font-bold text-expense tabular-nums">
                                    {formatCurrency(analytics.unsettled.payableAmount)}
                                </p>
                            </div>
                        </div>

                        {showUnsettledList && (
                            <div className="pt-2 border-t border-white/5 space-y-1.5 max-h-64 overflow-y-auto">
                                {transactions
                                    .filter((t) => {
                                        if (t.isSettled || t.id.startsWith('project-virtual-')) return false;
                                        if (!includeEstimates && t.isEstimate) return false;
                                        return true;
                                    })
                                    .sort((a, b) => {
                                        const da = (a.settlementDate || a.transactionDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                                        const db = (b.settlementDate || b.transactionDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                                        return da - db;
                                    })
                                    .slice(0, 20)
                                    .map((tx) => {
                                        const clientName = tx.clientId
                                            ? clients.find((c) => c.id === tx.clientId)?.name
                                            : undefined;
                                        const dueDate = tx.settlementDate || tx.transactionDate;
                                        const currentYear = new Date().getFullYear();
                                        const dueLabel = dueDate
                                            ? dueDate.getFullYear() === currentYear
                                                ? format(dueDate, 'M/d予定')
                                                : format(dueDate, 'yyyy/M/d予定')
                                            : null;
                                        return (
                                            <div
                                                key={tx.id}
                                                className="flex items-center justify-between gap-2 p-2.5 bg-surface-dark rounded-xl"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectTransaction?.(tx)}
                                                    className="min-w-0 flex-1 text-left"
                                                >
                                                    <p className="text-xs font-medium text-white truncate">
                                                        {tx.memo?.split('\n')[0] || clientName || (tx.type === 'income' ? '入金予定' : '支払予定')}
                                                    </p>
                                                    <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-400">
                                                        {clientName && <span className="truncate">{clientName}</span>}
                                                        {dueLabel && <span className="shrink-0 text-amber-300/80">{dueLabel}</span>}
                                                        <span className={cn(
                                                            'font-bold tabular-nums shrink-0',
                                                            tx.type === 'income' ? 'text-income' : 'text-expense'
                                                        )}>
                                                            {formatCurrency(tx.amount, { showSign: true })}
                                                        </span>
                                                    </div>
                                                </button>
                                                {onSettleTransaction && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onSettleTransaction(tx)}
                                                        className="px-2.5 py-1.5 rounded-lg bg-primary-500/20 hover:bg-primary-500/30 text-primary-300 text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-colors"
                                                    >
                                                        <CheckCircle2 className="w-3 h-3" />
                                                        消込
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}
                            </div>
                        )}
                    </div>

                    <div className="bg-surface rounded-2xl p-5 border border-white/5">
                        <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
                            <Wallet className="w-4 h-4 text-primary-400" />
                            今後30日の入出金予定
                        </h2>
                        <div className="grid grid-cols-3 gap-2">
                            <div className="p-3 bg-surface-dark rounded-xl">
                                <p className="text-[11px] text-gray-400 mb-1">入金予定</p>
                                <p className="text-sm sm:text-base font-bold text-income tabular-nums">
                                    {formatCurrency(analytics.unsettled.next30DaysIn, { compact: true })}
                                </p>
                            </div>
                            <div className="p-3 bg-surface-dark rounded-xl">
                                <p className="text-[11px] text-gray-400 mb-1">支払予定</p>
                                <p className="text-sm sm:text-base font-bold text-expense tabular-nums">
                                    {formatCurrency(analytics.unsettled.next30DaysOut, { compact: true })}
                                </p>
                            </div>
                            <div className="p-3 bg-surface-dark rounded-xl">
                                <p className="text-[11px] text-gray-400 mb-1">差引予測</p>
                                <p className={cn(
                                    'text-sm sm:text-base font-bold tabular-nums',
                                    Number(analytics.unsettled.next30DaysNet) >= 0 ? 'text-white' : 'text-expense'
                                )}>
                                    {formatCurrency(analytics.unsettled.next30DaysNet, { compact: true, showSign: true })}
                                </p>
                            </div>
                        </div>
                        {cashflowDanger && (
                            <div className="mt-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-between gap-2 text-xs">
                                <span className="text-amber-200 font-medium truncate">
                                    ⚠️ 60日以内の危険日: {formatDangerDateLabel(cashflowDanger.firstDangerDate)}
                                </span>
                                <span className="text-amber-300 font-bold tabular-nums shrink-0">
                                    {formatCurrency(cashflowDanger.projectedBalanceAtDanger)}
                                </span>
                            </div>
                        )}

                        {onUpdateCalibration && (
                            <div className="mt-3 pt-3 border-t border-white/5 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-gray-400">
                                    <span>基準日時点の口座残高調整（入力漏れリセット）</span>
                                    {cashCalibration?.amount && (
                                        <span className="text-primary-300 font-medium">
                                            {cashCalibration.asOfDate} 時点
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                        type="date"
                                        value={asOfDateInput}
                                        onChange={(e) => setAsOfDateInput(e.target.value)}
                                        className="bg-surface-dark border border-white/10 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-primary-400"
                                    />
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        value={baseCashInput}
                                        onChange={(e) => setBaseCashInput(e.target.value)}
                                        placeholder="残高（円 / 空欄で解除）"
                                        className="flex-1 min-w-[120px] bg-surface-dark border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white placeholder-gray-500 outline-none focus:border-primary-400"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const cleaned = baseCashInput.replace(/[^\d]/g, '');
                                            onUpdateCalibration({
                                                amount: cleaned,
                                                asOfDate: asOfDateInput || format(new Date(), 'yyyy-MM-dd'),
                                            });
                                            setBaseCashInput(cleaned);
                                            toast.success(
                                                cleaned
                                                    ? `${asOfDateInput} 時点の残高で予測を調整しました`
                                                    : '基準残高をリセットしました'
                                            );
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-primary-500/20 hover:bg-primary-500/30 text-primary-300 text-[11px] font-semibold shrink-0 transition-colors"
                                    >
                                        反映
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* 5. 内訳ランキング（得意先別 / 支払先別 / 案件別損益） */}
                <div className="bg-surface rounded-2xl p-5 border border-white/5">
                    <div className="grid grid-cols-3 gap-1.5 bg-surface-dark p-1 rounded-xl mb-4">
                        <button
                            type="button"
                            onClick={() => setBreakdownTab('customer')}
                            className={cn(
                                'py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors',
                                breakdownTab === 'customer'
                                    ? 'bg-primary-600 text-white'
                                    : 'text-gray-400 hover:text-white'
                            )}
                        >
                            <Building2 className="w-3.5 h-3.5" />
                            得意先別
                        </button>
                        <button
                            type="button"
                            onClick={() => setBreakdownTab('vendor')}
                            className={cn(
                                'py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors',
                                breakdownTab === 'vendor'
                                    ? 'bg-primary-600 text-white'
                                    : 'text-gray-400 hover:text-white'
                            )}
                        >
                            <Building2 className="w-3.5 h-3.5" />
                            支払先別
                        </button>
                        <button
                            type="button"
                            onClick={() => setBreakdownTab('project')}
                            className={cn(
                                'py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors',
                                breakdownTab === 'project'
                                    ? 'bg-primary-600 text-white'
                                    : 'text-gray-400 hover:text-white'
                            )}
                        >
                            <FolderKanban className="w-3.5 h-3.5" />
                            案件別PL
                        </button>
                    </div>

                    {breakdownTab === 'customer' && (
                        <BreakdownList
                            items={analytics.customerBreakdown}
                            barColorClass="bg-income"
                            emptyText="対象期間の売上データがありません"
                        />
                    )}

                    {breakdownTab === 'vendor' && (
                        <BreakdownList
                            items={analytics.vendorBreakdown}
                            barColorClass="bg-expense"
                            emptyText="対象期間の支出データがありません"
                        />
                    )}

                    {breakdownTab === 'project' && (
                        <div className="space-y-2.5">
                            {analytics.projectPLList.length === 0 ? (
                                <p className="text-center text-sm text-gray-500 py-8">
                                    集計対象の案件がありません
                                </p>
                            ) : (
                                analytics.projectPLList.map((item) => (
                                    <button
                                        key={item.project.id}
                                        type="button"
                                        onClick={() => onSelectProject?.(item.project)}
                                        className="w-full text-left p-3.5 bg-surface-dark hover:bg-surface-light rounded-xl transition-colors border border-white/5"
                                    >
                                        <div className="flex items-start justify-between gap-2 mb-2">
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-white truncate">
                                                    {item.project.title}
                                                </p>
                                                <p className="text-xs text-gray-500 truncate">
                                                    {item.clientName}
                                                </p>
                                            </div>
                                            <span className={cn(
                                                'text-xs font-semibold px-2 py-0.5 rounded-full shrink-0',
                                                item.isDeficit
                                                    ? 'bg-expense/15 text-expense'
                                                    : item.profitMargin >= 30
                                                        ? 'bg-income/15 text-income'
                                                        : 'bg-yellow-500/15 text-yellow-400'
                                            )}>
                                                粗利率 {item.profitMargin}%
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                                            <div>
                                                <span className="text-gray-500 block">売上</span>
                                                <span className="text-income font-medium">
                                                    {formatCurrency(item.income)}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-gray-500 block">経費</span>
                                                <span className="text-expense font-medium">
                                                    {formatCurrency(item.expense)}
                                                </span>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-gray-500 block">粗利</span>
                                                <span className={cn(
                                                    'font-bold',
                                                    item.isDeficit ? 'text-expense' : 'text-white'
                                                )}>
                                                    {formatCurrency(item.grossProfit, { showSign: true })}
                                                </span>
                                            </div>
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}

function ChangeBadge({ pct, invertColor = false }: { pct: number | null; invertColor?: boolean }) {
    if (pct === null) {
        return <span className="text-[11px] text-gray-500">前期比 -</span>;
    }
    const isUp = pct > 0;
    const isGood = invertColor ? pct <= 0 : pct >= 0;

    return (
        <span className={cn(
            'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium tabular-nums',
            isGood ? 'bg-income/15 text-income' : 'bg-expense/15 text-expense'
        )}>
            {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {pct > 0 ? `+${pct}%` : `${pct}%`}
        </span>
    );
}

function BreakdownList({
    items,
    barColorClass,
    emptyText,
}: {
    items: ClientBreakdownItem[];
    barColorClass: string;
    emptyText: string;
}) {
    if (items.length === 0) {
        return <p className="text-center text-sm text-gray-500 py-8">{emptyText}</p>;
    }

    return (
        <div className="space-y-3">
            {items.map((item) => (
                <div key={item.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="text-white font-medium truncate">{item.name}</span>
                            <span className="text-xs text-gray-500 shrink-0">({item.count}件)</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            <span className="text-xs text-gray-400">{item.sharePct}%</span>
                            <span className="text-white font-semibold">{formatCurrency(item.amountStr)}</span>
                        </div>
                    </div>
                    <div className="h-2 bg-surface-dark rounded-full overflow-hidden">
                        <div
                            className={cn('h-full rounded-full transition-all duration-500', barColorClass)}
                            style={{ width: `${Math.min(100, Math.max(2, item.sharePct))}%` }}
                        />
                    </div>
                </div>
            ))}
        </div>
    );
}
