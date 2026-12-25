// =============================================================================
// DailyPulse - ADHD特性に寄り添う「迷わず動ける社長のコックピット」
// =============================================================================
// 【設計原則】
// 1. Single-Tasking: 「まずこれだけ」の最優先1件を大きく提示しタスク麻痺を防ぐ
// 2. 資金ショート予知レーダー: 危険日があるときだけ警告（正常時は非表示）
// 3. 完了未入金ガード: 納品完了なのに未回収の案件を自動検知
// 4. Focus Mode: 気が散る情報をワンタップで隠す集中モード
// =============================================================================

import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Sparkles,
    CheckCircle2,
    Clock,
    AlertTriangle,
    CalendarCheck2,
    ChevronDown,
    ChevronRight,
    Flame,
    TrendingUp,
    Zap,
    Eye,
    EyeOff,
    ShieldAlert,
    Wallet,
} from 'lucide-react';
import { differenceInCalendarDays, format, isSameMonth, startOfDay, subMonths } from 'date-fns';
import { ja } from 'date-fns/locale';
import Decimal from 'decimal.js';
import { cn } from '../../lib/utils';
import { formatCurrency, toSafeDecimal } from '../../utils/currencyMath';
import {
    analyzeCashflowDanger,
    findCompletedUnpaidProjects,
    formatDangerDateLabel,
    type CashCalibration,
} from '../../utils/cashflowForecast';
import type { Client, Project, Transaction } from '../../types';
import type { TransactionPreset } from '../transactions/TransactionForm';

interface DailyPulseProps {
    transactions: Transaction[];
    clients: Client[];
    projects?: Project[];
    cashCalibration?: CashCalibration;
    onUpdateCalibration?: (calibration: CashCalibration) => void;
    monthlyGoal?: string;
    loading?: boolean;
    isFocusMode?: boolean;
    onToggleFocusMode?: () => void;
    onSettleTransaction: (transaction: Transaction) => void;
    onOpenTransaction: (transaction: Transaction) => void;
    onOpenProject?: (project: Project) => void;
    onOpenReport: () => void;
    onQuickPreset?: (preset: TransactionPreset) => void;
}

const STREAK_STORAGE_KEY = 'gantact_check_streak_v1';

const QUICK_PRESETS: { label: string; preset: TransactionPreset; tone: string }[] = [
    { label: '外注費', preset: { type: 'expense', memo: '外注費' }, tone: 'text-rose-300 bg-rose-500/10 border-rose-500/20 hover:bg-rose-500/20' },
    { label: '交通費', preset: { type: 'expense', memo: '交通費' }, tone: 'text-amber-300 bg-amber-500/10 border-amber-500/20 hover:bg-amber-500/20' },
    { label: 'ツール・経費', preset: { type: 'expense', memo: 'ツール・通信費' }, tone: 'text-orange-300 bg-orange-500/10 border-orange-500/20 hover:bg-orange-500/20' },
    { label: '売上入金', preset: { type: 'income', memo: '制作・開発費' }, tone: 'text-income-light bg-income/15 border-income/25 hover:bg-income/25' },
];

function updateAndGetStreak(): number {
    try {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const yesterdayStr = format(new Date(Date.now() - 86400000), 'yyyy-MM-dd');
        const raw = localStorage.getItem(STREAK_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as { lastDate?: string; count?: number };
            if (parsed.lastDate === todayStr && typeof parsed.count === 'number') {
                return parsed.count;
            }
            if (parsed.lastDate === yesterdayStr && typeof parsed.count === 'number') {
                const next = parsed.count + 1;
                localStorage.setItem(STREAK_STORAGE_KEY, JSON.stringify({ lastDate: todayStr, count: next }));
                return next;
            }
        }
        localStorage.setItem(STREAK_STORAGE_KEY, JSON.stringify({ lastDate: todayStr, count: 1 }));
        return 1;
    } catch {
        return 1;
    }
}

function getTimeTheme(): {
    greeting: string;
    iconBg: string;
    iconText: string;
    cardTint: string;
} {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) {
        return {
            greeting: 'おはようございます',
            iconBg: 'from-sky-400/25 to-blue-600/10 ring-sky-400/30',
            iconText: 'text-sky-300',
            cardTint: 'to-sky-950/25',
        };
    }
    if (hour >= 12 && hour < 18) {
        return {
            greeting: 'こんにちは',
            iconBg: 'from-primary-400/25 to-emerald-600/10 ring-primary-400/30',
            iconText: 'text-primary-300',
            cardTint: 'to-primary-950/25',
        };
    }
    return {
        greeting: 'お疲れさまです',
        iconBg: 'from-indigo-400/25 to-amber-500/10 ring-indigo-400/30',
        iconText: 'text-indigo-300',
        cardTint: 'to-indigo-950/25',
    };
}

function formatTimeAnchor(diff: number): string {
    if (diff < 0) return `${Math.abs(diff)}日過ぎています`;
    if (diff === 0) return '今日が期限！';
    if (diff === 1) return '明日が期限';
    return `あと${diff}日`;
}

export function DailyPulse({
    transactions,
    clients,
    projects = [],
    cashCalibration,
    onUpdateCalibration,
    monthlyGoal = '',
    loading = false,
    isFocusMode = false,
    onToggleFocusMode,
    onSettleTransaction,
    onOpenTransaction,
    onOpenProject,
    onOpenReport,
    onQuickPreset,
}: DailyPulseProps) {
    const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
    const todayLabel = useMemo(() => format(new Date(), 'M月d日 (E)', { locale: ja }), []);
    const timeTheme = useMemo(() => getTimeTheme(), []);
    const [streakDays] = useState<number>(() => updateAndGetStreak());

    // 資金ショート予知用の基準日・基準残高入力（親と共有して画面間同期）
    const [baseCashInput, setBaseCashInput] = useState<string>(cashCalibration?.amount || '');
    const [asOfDateInput, setAsOfDateInput] = useState<string>(
        cashCalibration?.asOfDate || format(new Date(), 'yyyy-MM-dd')
    );
    const [showDangerDetail, setShowDangerDetail] = useState(false);

    // 1. 資金ショート予知（向こう60日）
    const cashflowDanger = useMemo(
        () => analyzeCashflowDanger(transactions, cashCalibration, 60),
        [transactions, cashCalibration]
    );

    // 2. 完了済・未入金案件ガード
    const completedUnpaidList = useMemo(
        () => findCompletedUnpaidProjects(projects, transactions),
        [projects, transactions]
    );

    // 3. 未決済アクション & 先月比モメンタムを算出
    const { overdueCount, todayCount, upcomingItems, momentum } = useMemo(() => {
        const now = new Date();
        const today = startOfDay(now);
        const lastMonth = subMonths(now, 1);

        let overdue = 0;
        let dueToday = 0;
        let thisMonthIncome = new Decimal(0);
        let thisMonthExpense = new Decimal(0);
        let lastMonthIncome = new Decimal(0);

        const candidates = transactions
            .filter((tx) => {
                if (tx.transactionDate && isSameMonth(tx.transactionDate, now)) {
                    if (tx.type === 'income') {
                        thisMonthIncome = thisMonthIncome.plus(toSafeDecimal(tx.amount));
                    } else {
                        thisMonthExpense = thisMonthExpense.plus(toSafeDecimal(tx.amount));
                    }
                } else if (tx.type === 'income' && tx.transactionDate && isSameMonth(tx.transactionDate, lastMonth)) {
                    lastMonthIncome = lastMonthIncome.plus(toSafeDecimal(tx.amount));
                }
                return !tx.isSettled;
            })
            .map((tx) => {
                const targetDate = tx.settlementDate || tx.transactionDate;
                if (!targetDate) return null;
                const diff = differenceInCalendarDays(startOfDay(targetDate), today);
                // 古すぎる未消込（90日超前）はノイズ防止のため対象外、直近90日〜14日先のみ表示
                if (diff < -90 || diff > 14) return null;
                if (diff < 0) overdue++;
                if (diff === 0) dueToday++;
                return { tx, targetDate, diff };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
            .sort((a, b) => a.diff - b.diff);

        const goalDecimal = toSafeDecimal(monthlyGoal);
        const hasCustomGoal = goalDecimal.isPositive();
        const thisMonthProfit = thisMonthIncome.minus(thisMonthExpense);

        const hasBaseline = hasCustomGoal || !lastMonthIncome.isZero();
        const progressPct = hasCustomGoal
            ? Math.max(0, Math.min(150, Math.round(thisMonthProfit.dividedBy(goalDecimal).times(100).toNumber())))
            : !lastMonthIncome.isZero()
                ? Math.min(150, Math.round(thisMonthIncome.dividedBy(lastMonthIncome).times(100).toNumber()))
                : thisMonthIncome.isPositive()
                    ? 100
                    : 0;
        const diffToTarget = hasCustomGoal
            ? goalDecimal.minus(thisMonthProfit)
            : lastMonthIncome.minus(thisMonthIncome);

        return {
            overdueCount: overdue,
            todayCount: dueToday,
            upcomingItems: candidates.slice(0, 6),
            momentum: {
                hasBaseline,
                isCustomGoal: hasCustomGoal,
                progressPct,
                isSurpassed: hasBaseline && !diffToTarget.isPositive(),
                remainingStr: diffToTarget.isPositive() ? diffToTarget.toString() : '0',
            },
        };
    }, [transactions, monthlyGoal]);

    const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
    const hasUrgentItems = overdueCount > 0 || todayCount > 0 || completedUnpaidList.length > 0;
    const isExpanded = isFocusMode || (manualExpanded ?? hasUrgentItems);

    const topCompletedUnpaid = completedUnpaidList[0] || null;
    const topItem = upcomingItems[0] || null;
    const restItems = upcomingItems.slice(1);

    const handleSaveBaseCash = () => {
        const cleaned = baseCashInput.replace(/[^\d]/g, '');
        onUpdateCalibration?.({
            amount: cleaned,
            asOfDate: asOfDateInput || format(new Date(), 'yyyy-MM-dd'),
        });
        setBaseCashInput(cleaned);
    };

    if (loading) {
        return (
            <div className="bg-surface rounded-2xl p-3.5 border border-white/5 animate-pulse flex items-center justify-between">
                <div className="h-4 w-36 bg-surface-light rounded" />
                <div className="h-6 w-24 bg-surface-light rounded-full" />
            </div>
        );
    }

    return (
        <div
            className={cn(
                'bg-gradient-to-br from-surface/95 via-surface/90 backdrop-blur-md rounded-2xl px-4 py-3 border shadow-lg shadow-black/20 space-y-2.5 transition-colors duration-500',
                timeTheme.cardTint,
                cashflowDanger
                    ? 'border-amber-400/35'
                    : momentum.isSurpassed
                        ? 'border-amber-400/25'
                        : 'border-white/[0.08]'
            )}
        >
            {/* 上段: 2行構成でスマホ幅でも絶対に潰れないレイアウト */}
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2.5">
                        <div className={cn('w-8 h-8 rounded-xl bg-gradient-to-br ring-1 flex items-center justify-center shrink-0', timeTheme.iconBg)}>
                            <Sparkles className={cn('w-4 h-4', timeTheme.iconText)} />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] text-gray-400 leading-tight">{todayLabel}</p>
                            <h2 className="text-sm font-bold text-white truncate leading-tight mt-0.5">
                                {timeTheme.greeting}
                            </h2>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/25">
                            <Flame className="w-2.5 h-2.5 text-amber-400" />
                            {streakDays}日連続
                        </span>
                        {onToggleFocusMode && (
                            <button
                                type="button"
                                onClick={onToggleFocusMode}
                                className={cn(
                                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors',
                                    isFocusMode
                                        ? 'bg-primary-500/25 border-primary-400/40 text-primary-200'
                                        : 'bg-white/[0.05] border-white/10 text-gray-300 hover:bg-white/10'
                                )}
                                title="気が散る要素を隠して今日やることだけに集中"
                            >
                                {isFocusMode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                {isFocusMode ? '全体' : '集中'}
                            </button>
                        )}
                        {!isFocusMode && (upcomingItems.length > 0 || completedUnpaidList.length > 0) && (
                            <button
                                type="button"
                                onClick={() => setManualExpanded(!isExpanded)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                                aria-label={isExpanded ? '直近の予定を閉じる' : '直近の予定を開く'}
                            >
                                <ChevronDown
                                    className={cn(
                                        'w-3.5 h-3.5 transition-transform duration-200',
                                        isExpanded && 'rotate-180'
                                    )}
                                />
                            </button>
                        )}
                    </div>
                </div>

                {/* ステータスバッジ行（折り返し可能） */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {overdueCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setManualExpanded(!isExpanded)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25 text-[11px] font-semibold hover:bg-amber-500/25 transition-colors"
                        >
                            <AlertTriangle className="w-3 h-3" />
                            要確認 {overdueCount}件
                        </button>
                    )}
                    {todayCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setManualExpanded(!isExpanded)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-income/20 text-income-light border border-income/25 text-[11px] font-semibold hover:bg-income/30 transition-colors"
                        >
                            <Clock className="w-3 h-3" />
                            本日 {todayCount}件
                        </button>
                    )}
                    {completedUnpaidList.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setManualExpanded(!isExpanded)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-income/15 text-income-light border border-income/20 text-[11px] font-semibold"
                        >
                            完了未入金 {completedUnpaidList.length}件
                        </button>
                    )}
                    {!hasUrgentItems && (
                        <button
                            type="button"
                            onClick={onOpenReport}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-500/15 text-primary-300 border border-primary-500/25 text-[11px] font-semibold hover:bg-primary-500/25 transition-colors"
                        >
                            <CalendarCheck2 className="w-3 h-3" />
                            本日完了
                            <ChevronRight className="w-3 h-3" />
                        </button>
                    )}
                </div>
            </div>

            {/* 最強①: 資金ショート予知レーダー（危険日があるときだけ自動表示・正常時は完全非表示） */}
            {cashflowDanger && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowDangerDetail((v) => !v)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-amber-500/15 transition-colors"
                    >
                        <span className="flex items-center gap-2 text-xs font-semibold text-amber-200 min-w-0">
                            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                            <span className="truncate">
                                {formatDangerDateLabel(cashflowDanger.firstDangerDate)} に資金不足の予測（{formatCurrency(cashflowDanger.projectedBalanceAtDanger)}）
                            </span>
                        </span>
                        <ChevronDown
                            className={cn(
                                'w-3.5 h-3.5 text-amber-300 shrink-0 transition-transform',
                                showDangerDetail && 'rotate-180'
                            )}
                        />
                    </button>

                    {showDangerDetail && (
                        <div className="px-3 pb-3 pt-1.5 border-t border-amber-400/15 space-y-2 text-xs">
                            {cashflowDanger.topOutflowsOnDangerDay.length > 0 && (
                                <div className="space-y-1">
                                    <p className="text-[11px] text-amber-300/80">この日の主な支払予定:</p>
                                    {cashflowDanger.topOutflowsOnDangerDay.map((o) => (
                                        <div key={o.id} className="flex items-center justify-between text-gray-200">
                                            <span className="truncate">{o.title}</span>
                                            <span className="font-semibold text-expense-light tabular-nums shrink-0">
                                                -{formatCurrency(o.amount)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* 指定日時点の口座残高でいい塩梅に調整 */}
                            <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                                <p className="text-[11px] text-gray-400">
                                    指定日時点の口座残高を合わせると、それ以前の入力漏れをリセットして予測します
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                        type="date"
                                        value={asOfDateInput}
                                        onChange={(e) => setAsOfDateInput(e.target.value)}
                                        className="bg-surface-dark/80 border border-white/10 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-primary-400"
                                    />
                                    <div className="flex-1 min-w-[120px] flex items-center gap-1.5">
                                        <Wallet className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            value={baseCashInput}
                                            onChange={(e) => setBaseCashInput(e.target.value)}
                                            placeholder="口座残高（円）"
                                            className="w-full min-w-0 bg-surface-dark/80 border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white placeholder-gray-500 outline-none focus:border-primary-400"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleSaveBaseCash}
                                        className="px-2.5 py-1 rounded-lg bg-primary-500/20 hover:bg-primary-500/30 text-primary-200 text-[11px] font-semibold shrink-0 transition-colors"
                                    >
                                        反映
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* 3秒クイック登録バー（集中モード時のみ表示し、通常時の視覚ノイズを削減） */}
            {isFocusMode && onQuickPreset && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-gray-400 shrink-0 mr-0.5">
                        <Zap className="w-3 h-3 text-amber-400" />
                        3秒登録:
                    </span>
                    {QUICK_PRESETS.map((item) => (
                        <button
                            key={item.label}
                            type="button"
                            onClick={() => onQuickPreset(item.preset)}
                            className={cn(
                                'px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors shrink-0',
                                item.tone
                            )}
                        >
                            +{item.label}
                        </button>
                    ))}
                </div>
            )}

            {/* 目標利益 or 先月比モメンタムバー */}
            {momentum.hasBaseline && (
                <div className="pt-0.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                        <span className="text-gray-400 flex items-center gap-1">
                            <TrendingUp className={cn('w-3 h-3', momentum.isSurpassed ? 'text-amber-400' : 'text-income')} />
                            {momentum.isCustomGoal ? '今月の目標利益' : '先月売上比'}
                            <span className={cn('font-semibold', momentum.isSurpassed ? 'text-amber-300' : 'text-white')}>
                                {momentum.progressPct}%
                            </span>
                        </span>
                        <span className="text-gray-400 tabular-nums">
                            {momentum.isSurpassed ? (
                                <span className="text-amber-300 font-semibold">
                                    ✨ {momentum.isCustomGoal ? '目標達成！' : '先月超え達成！'}
                                </span>
                            ) : (
                                <>目標まであと {formatCurrency(momentum.remainingStr)}</>
                            )}
                        </span>
                    </div>
                    <div className="h-1.5 w-full bg-white/[0.06] rounded-full overflow-hidden">
                        <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(100, momentum.progressPct)}%` }}
                            transition={{ duration: 0.6, ease: 'easeOut' }}
                            className={cn(
                                'h-full rounded-full',
                                momentum.isSurpassed
                                    ? 'bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-300'
                                    : 'bg-gradient-to-r from-income to-primary-400'
                            )}
                        />
                    </div>
                </div>
            )}

            {/* 展開時: 最強② 完了済・未入金ガード + 「まずこれだけ（最優先の1件）」 */}
            <AnimatePresence initial={false}>
                {isExpanded && (topCompletedUnpaid || topItem) && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden space-y-2.5 pt-1"
                    >
                        {/* 最強②: 完了済み・未入金ガード（最優先表示） */}
                        {topCompletedUnpaid && (
                            <div
                                onClick={() => {
                                    if (topCompletedUnpaid.unpaidTransaction) {
                                        onOpenTransaction(topCompletedUnpaid.unpaidTransaction);
                                    } else {
                                        onOpenProject?.(topCompletedUnpaid.project);
                                    }
                                }}
                                className="rounded-xl p-3 border bg-income/10 border-income/30 hover:bg-income/15 cursor-pointer transition-colors space-y-2"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-bold tracking-wide text-income-light">
                                        請求・入金忘れ防止（完了済・未入金 {completedUnpaidList.length}件）
                                    </span>
                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-income/20 text-income-light">
                                        要回収
                                    </span>
                                </div>

                                <div className="flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-white truncate">
                                            {topCompletedUnpaid.project.title}
                                        </p>
                                        <p className="text-xs text-gray-400 truncate">
                                            {clientMap.get(topCompletedUnpaid.project.clientId) || '取引先'}
                                        </p>
                                    </div>
                                    <p className="text-lg font-bold tabular-nums text-income-light shrink-0">
                                        +{formatCurrency(topCompletedUnpaid.amount)}
                                    </p>
                                </div>

                                {topCompletedUnpaid.unpaidTransaction ? (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onSettleTransaction(topCompletedUnpaid.unpaidTransaction!);
                                        }}
                                        className="w-full py-2 px-3 rounded-xl bg-primary-500/20 hover:bg-primary-500/30 border border-primary-400/30 text-primary-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                    >
                                        <CheckCircle2 className="w-4 h-4" />
                                        入金済みにする（回収完了）
                                    </button>
                                ) : (
                                    <div className="w-full py-1.5 px-3 rounded-xl bg-white/5 text-gray-300 text-xs font-medium text-center">
                                        案件詳細を開いて売上を確認
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 最優先の1件（完了未入金がない場合のみ表示し、常にカード1枚に絞る） */}
                        {!topCompletedUnpaid && topItem && (() => {
                            const { tx, diff } = topItem;
                            const isVirtual = tx.id.startsWith('project-virtual-');
                            const clientName = tx.clientId ? clientMap.get(tx.clientId) : undefined;
                            const title =
                                tx.memo?.split('\n')[0] ||
                                clientName ||
                                (tx.type === 'income' ? '入金予定' : '支払予定');

                            return (
                                <div
                                    onClick={() => onOpenTransaction(tx)}
                                    className={cn(
                                        'rounded-xl p-3 border cursor-pointer transition-colors space-y-2.5',
                                        diff < 0
                                            ? 'bg-amber-500/10 border-amber-400/30 hover:bg-amber-500/15'
                                            : diff === 0
                                                ? 'bg-income/10 border-income/30 hover:bg-income/15'
                                                : 'bg-surface-dark/85 border-white/10 hover:bg-surface-light'
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-bold tracking-wide uppercase text-gray-300">
                                            まずこれだけ（残り {upcomingItems.length}件）
                                        </span>
                                        <span
                                            className={cn(
                                                'text-[11px] font-semibold px-2 py-0.5 rounded-full',
                                                diff < 0
                                                    ? 'bg-amber-400/20 text-amber-300'
                                                    : diff === 0
                                                        ? 'bg-income/20 text-income-light'
                                                        : 'bg-white/10 text-gray-300'
                                            )}
                                        >
                                            {formatTimeAnchor(diff)}
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-white truncate">{title}</p>
                                            {clientName && title !== clientName && (
                                                <p className="text-xs text-gray-400 truncate">{clientName}</p>
                                            )}
                                        </div>
                                        <p
                                            className={cn(
                                                'text-lg font-bold tabular-nums shrink-0',
                                                tx.type === 'income' ? 'text-income-light' : 'text-expense-light'
                                            )}
                                        >
                                            {tx.type === 'income' ? '+' : '-'}{formatCurrency(tx.amount)}
                                        </p>
                                    </div>

                                    {!isVirtual ? (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onSettleTransaction(tx);
                                            }}
                                            className="w-full py-2.5 px-3 rounded-xl bg-primary-500/20 hover:bg-primary-500/30 border border-primary-400/30 text-primary-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                        >
                                            <CheckCircle2 className="w-4 h-4" />
                                            {tx.type === 'income' ? '入金済みにする（完了）' : '支払済みにする（完了）'}
                                        </button>
                                    ) : (
                                        <div className="w-full py-2 px-3 rounded-xl bg-white/5 text-gray-300 text-xs font-medium text-center">
                                            見込み案件（タップして詳細・確定へ）
                                        </div>
                                    )}
                                </div>
                            );
                        })()}

                        {/* 2件目以降は集中モード時のみ表示し、通常時は「まずこれだけ」1件に絞る */}
                        {isFocusMode && restItems.length > 0 && (
                            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1 snap-x">
                                {restItems.map(({ tx, diff }) => {
                                    const clientName = tx.clientId ? clientMap.get(tx.clientId) : undefined;
                                    const title =
                                        tx.memo?.split('\n')[0] ||
                                        clientName ||
                                        (tx.type === 'income' ? '入金予定' : '支払予定');

                                    return (
                                        <button
                                            key={tx.id}
                                            type="button"
                                            onClick={() => onOpenTransaction(tx)}
                                            className="min-w-[170px] max-w-[190px] snap-start rounded-xl p-2.5 bg-surface-dark/70 hover:bg-surface-light border border-white/[0.06] text-left shrink-0 transition-colors"
                                        >
                                            <div className="flex items-center justify-between gap-1.5 mb-1">
                                                <span className="text-[10px] text-gray-400">{formatTimeAnchor(diff)}</span>
                                                <span
                                                    className={cn(
                                                        'text-xs font-bold tabular-nums',
                                                        tx.type === 'income' ? 'text-income' : 'text-expense'
                                                    )}
                                                >
                                                    {tx.type === 'income' ? '+' : '-'}{formatCurrency(tx.amount)}
                                                </span>
                                            </div>
                                            <p className="text-xs font-medium text-white truncate">{title}</p>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            {isFocusMode && upcomingItems.length === 0 && completedUnpaidList.length === 0 && (
                <div className="rounded-xl p-5 bg-primary-500/10 border border-primary-400/25 text-center space-y-1">
                    <p className="text-sm font-bold text-primary-200">✨ 今日の確認タスクはすべて片付きました！</p>
                    <p className="text-xs text-gray-400">上の「3秒登録」から思いついた経費や売上をすぐ記録できます</p>
                </div>
            )}
        </div>
    );
}
