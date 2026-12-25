// =============================================================================
// DateTransactionsSheet - 日付タップ時の取引一覧ポップアップ
// =============================================================================
// 【設計意図】
// - カレンダーの日付をタップすると、その日の取引一覧を表示
// - 同一取引先・同種別が複数ある場合（月末締め翌月末払い等で案件数分並ぶケース）は
//   取引先ごとに1枚にまとめて合算金額を表示し、タップで個別明細を展開できる
// =============================================================================

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { Drawer } from 'vaul';
import { X, ArrowUpCircle, ArrowDownCircle, Calendar, ChevronDown, Building2, CheckCircle2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../../lib/utils';
import { toSafeDecimal } from '../../../utils/currencyMath';
import type { Transaction, Client } from '../../../types';
import Decimal from 'decimal.js';

interface DateTransactionsSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    date: Date | null;
    transactions: Transaction[];
    clients: Client[];
    onTransactionClick?: (transaction: Transaction) => void;
    onTransactionDelete?: (transaction: Transaction) => void;
    onBatchSettle?: (transactions: Transaction[], nextSettled: boolean) => void;
}

interface TransactionGroup {
    key: string;
    type: 'income' | 'expense';
    clientId?: string;
    clientName: string | null;
    items: Transaction[];
    totalAmount: string;
    allSettled: boolean;
}

export function DateTransactionsSheet({
    open,
    onOpenChange,
    date,
    transactions,
    clients,
    onTransactionClick,
    onTransactionDelete,
    onBatchSettle,
}: DateTransactionsSheetProps) {
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

    const clientMap = useMemo(
        () => new Map(clients.map((c) => [c.id, c.name])),
        [clients]
    );

    // 同一取引先・同種別の取引をグループ化
    const groups = useMemo<TransactionGroup[]>(() => {
        const map = new Map<string, Transaction[]>();

        for (const tx of transactions) {
            const key = tx.clientId
                ? `${tx.type}::client::${tx.clientId}`
                : `${tx.type}::single::${tx.id}`;
            const list = map.get(key) || [];
            list.push(tx);
            map.set(key, list);
        }

        return Array.from(map.entries()).map(([key, items]) => {
            const first = items[0];
            const total = items.reduce(
                (acc, t) => acc.plus(toSafeDecimal(t.amount)),
                new Decimal(0)
            );
            const realItems = items.filter((t) => !t.id.startsWith('project-virtual-'));
            return {
                key,
                type: first.type,
                clientId: first.clientId,
                clientName: first.clientId ? clientMap.get(first.clientId) || null : null,
                items,
                totalAmount: total.toString(),
                allSettled: realItems.length > 0 && realItems.every((t) => t.isSettled),
            };
        });
    }, [transactions, clientMap]);

    if (!date) return null;

    // 収入/支出合計
    const totalIncome = transactions
        .filter((t) => t.type === 'income')
        .reduce((sum, t) => sum.plus(toSafeDecimal(t.amount)), new Decimal(0));
    const totalExpense = transactions
        .filter((t) => t.type === 'expense')
        .reduce((sum, t) => sum.plus(toSafeDecimal(t.amount)), new Decimal(0));

    const formatAmount = (amount: string) => {
        return toSafeDecimal(amount).toNumber().toLocaleString('ja-JP');
    };

    const toggleGroup = (key: string) => {
        setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const handleCopyGroupStatement = async (group: TransactionGroup) => {
        const title = group.clientName || (group.type === 'income' ? 'ご請求' : 'お支払い');
        const dateLabel = format(date, 'M月d日', { locale: ja });
        const header = `${title}（${dateLabel} / ${group.items.length}件 / 合計 ¥${formatAmount(group.totalAmount)}）`;
        const lines = group.items.map((item) => {
            const name = item.memo?.split('\n')[0] || '明細';
            return `・${name} ¥${formatAmount(item.amount)}`;
        });
        const text = [header, ...lines].join('\n');

        try {
            await navigator.clipboard.writeText(text);
            toast.success('明細テキストをコピーしました');
        } catch {
            toast.error('コピーに失敗しました');
        }
    };

    const renderSingleItem = (tx: Transaction, nested = false) => {
        const clientName = tx.clientId ? clientMap.get(tx.clientId) || null : null;
        const isIncome = tx.type === 'income';
        const isVirtual = tx.id.startsWith('project-virtual-');

        return (
            <div
                key={tx.id}
                className={cn(
                    'relative group rounded-xl transition-colors',
                    nested
                        ? 'bg-surface/80 hover:bg-surface border border-white/5'
                        : 'bg-surface-light hover:bg-surface-light/80 border-l-4',
                    !nested && (isIncome ? 'border-income' : 'border-expense')
                )}
            >
                <div className={cn('flex items-start justify-between gap-2 p-3', onTransactionDelete && 'pr-10')}>
                    <button
                        type="button"
                        onClick={() => onTransactionClick?.(tx)}
                        className="flex-1 min-w-0 text-left"
                    >
                        <p className="font-medium text-white truncate text-sm">
                            {tx.memo?.split('\n')[0] || clientName || (isIncome ? '収入' : '支出')}
                        </p>
                        {!nested && tx.memo && clientName && (
                            <p className="text-xs text-gray-400 truncate mt-0.5">
                                {clientName}
                            </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                            {(() => {
                                const txStr = tx.transactionDate ? format(tx.transactionDate, 'M/d') : null;
                                const stStr = tx.settlementDate ? format(tx.settlementDate, 'M/d') : null;
                                if (txStr && stStr && txStr !== stStr) {
                                    return (
                                        <p className="text-[11px] text-gray-400">
                                            発生 {txStr} → <span className="text-blue-400/80">決済 {stStr}</span>
                                        </p>
                                    );
                                }
                                if (txStr || stStr) {
                                    return (
                                        <p className="text-[11px] text-gray-500">
                                            {txStr || stStr}
                                        </p>
                                    );
                                }
                                return null;
                            })()}
                            {tx.isSettled && (
                                <span className="px-1.5 py-0.5 bg-green-500/20 text-green-400 rounded text-[10px]">
                                    消込済
                                </span>
                            )}
                        </div>
                    </button>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <p
                            className={cn(
                                'font-bold whitespace-nowrap tabular-nums',
                                nested ? 'text-sm' : 'text-base',
                                isIncome ? 'text-income' : 'text-expense'
                            )}
                        >
                            {isIncome ? '+' : '-'}¥{formatAmount(tx.amount)}
                        </p>
                        {onBatchSettle && !isVirtual && (
                            <button
                                type="button"
                                onClick={() => onBatchSettle([tx], !tx.isSettled)}
                                className={cn(
                                    'inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-medium transition-colors',
                                    tx.isSettled
                                        ? 'bg-white/5 text-gray-400 hover:text-white'
                                        : 'bg-primary-500/15 text-primary-300 hover:bg-primary-500/25'
                                )}
                            >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                {tx.isSettled ? '戻す' : '消込'}
                            </button>
                        )}
                    </div>
                </div>

                {onTransactionDelete && (
                    <button
                        type="button"
                        onClick={() => onTransactionDelete(tx)}
                        aria-label="取引を削除"
                        className="absolute right-1.5 top-2 p-1.5 rounded-full text-gray-500 hover:text-red-400 hover:bg-red-400/10 transition-colors z-10"
                    >
                        <X className="w-4 h-4" />
                    </button>
                )}
            </div>
        );
    };

    return (
        <Drawer.Root open={open} onOpenChange={onOpenChange} dismissible={false} handleOnly={true}>
            <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 bg-black/50 z-40" />
                <Drawer.Content className="fixed bottom-0 left-0 right-0 z-50 outline-none max-h-[80vh] flex flex-col">
                    <div className="bg-surface rounded-t-2xl flex flex-col max-h-[80dvh]">
                        {/* ハンドル */}
                        <div className="flex justify-center py-4 cursor-grab active:cursor-grabbing group">
                            <Drawer.Handle className="w-10 h-1 rounded-full bg-gray-600 group-hover:bg-gray-500 group-active:bg-primary-500 transition-colors shadow-sm" />
                        </div>

                        {/* ヘッダー */}
                        <div className="flex items-center justify-between px-4 pb-3 border-b border-white/10">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-primary-500/20 rounded-lg">
                                    <Calendar className="w-5 h-5 text-primary-400" />
                                </div>
                                <div>
                                    <h2 className="text-lg font-semibold text-white">
                                        {format(date, 'M月d日（E）', { locale: ja })}
                                    </h2>
                                    <p className="text-sm text-gray-400">
                                        {transactions.length}件の取引
                                        {groups.length < transactions.length && `（${groups.length}社/グループ）`}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => onOpenChange(false)}
                                className="p-2 rounded-lg hover:bg-surface-light transition-colors"
                            >
                                <X className="w-5 h-5 text-gray-400" />
                            </button>
                        </div>

                        {/* サマリー */}
                        {transactions.length > 0 && (
                            <div className="grid grid-cols-2 gap-3 p-4 border-b border-white/5">
                                <div className="bg-income/10 rounded-xl p-3">
                                    <div className="flex items-center gap-2 mb-1">
                                        <ArrowDownCircle className="w-4 h-4 text-income" />
                                        <span className="text-xs text-gray-400">収入</span>
                                    </div>
                                    <p className="text-lg font-bold text-income tabular-nums">
                                        ¥{formatAmount(totalIncome.toString())}
                                    </p>
                                </div>
                                <div className="bg-expense/10 rounded-xl p-3">
                                    <div className="flex items-center gap-2 mb-1">
                                        <ArrowUpCircle className="w-4 h-4 text-expense" />
                                        <span className="text-xs text-gray-400">支出</span>
                                    </div>
                                    <p className="text-lg font-bold text-expense tabular-nums">
                                        ¥{formatAmount(totalExpense.toString())}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* 取引リスト */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-2 overscroll-y-contain touch-pan-y">
                            {transactions.length === 0 ? (
                                <div className="text-center py-8">
                                    <Calendar className="w-12 h-12 text-gray-600 mx-auto mb-3" />
                                    <p className="text-gray-400">この日の取引はありません</p>
                                </div>
                            ) : (
                                groups.map((group) => {
                                    if (group.items.length === 1) {
                                        return renderSingleItem(group.items[0]);
                                    }

                                    const isIncome = group.type === 'income';
                                    const isExpanded = Boolean(expandedGroups[group.key]);

                                    return (
                                        <div
                                            key={group.key}
                                            className={cn(
                                                'rounded-xl bg-surface-light border-l-4 overflow-hidden',
                                                isIncome ? 'border-income' : 'border-expense'
                                            )}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => toggleGroup(group.key)}
                                                className="w-full text-left p-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className="w-8 h-8 rounded-lg bg-surface flex items-center justify-center shrink-0">
                                                        <Building2 className="w-4 h-4 text-gray-400" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <p className="font-semibold text-white truncate text-sm">
                                                                {group.clientName || '取引先'}
                                                            </p>
                                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-white/10 text-gray-300 shrink-0">
                                                                {group.items.length}件合算
                                                            </span>
                                                        </div>
                                                        <p className="text-[11px] text-gray-400 mt-0.5">
                                                            {group.allSettled ? 'すべて消込済' : 'タップして案件明細を表示'}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <p
                                                        className={cn(
                                                            'text-base font-bold tabular-nums',
                                                            isIncome ? 'text-income' : 'text-expense'
                                                        )}
                                                    >
                                                        {isIncome ? '+' : '-'}¥{formatAmount(group.totalAmount)}
                                                    </p>
                                                    <ChevronDown
                                                        className={cn(
                                                            'w-4 h-4 text-gray-400 transition-transform duration-200',
                                                            isExpanded && 'rotate-180'
                                                        )}
                                                    />
                                                </div>
                                            </button>

                                            <div className="px-3 pb-2.5 flex items-center justify-end gap-2">
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleCopyGroupStatement(group);
                                                    }}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 text-[11px] font-medium transition-colors"
                                                >
                                                    <Copy className="w-3 h-3" />
                                                    明細コピー
                                                </button>
                                                {onBatchSettle && group.items.some((t) => !t.id.startsWith('project-virtual-')) && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            const realItems = group.items.filter((t) => !t.id.startsWith('project-virtual-'));
                                                            if (realItems.length > 0) {
                                                                onBatchSettle(realItems, !group.allSettled);
                                                            }
                                                        }}
                                                        className={cn(
                                                            'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors',
                                                            group.allSettled
                                                                ? 'bg-white/5 text-gray-400 hover:text-white'
                                                                : 'bg-primary-500/20 text-primary-300 hover:bg-primary-500/30 border border-primary-500/25'
                                                        )}
                                                    >
                                                        <CheckCircle2 className="w-3 h-3" />
                                                        {group.allSettled ? 'すべて未決済に戻す' : `まとめて消込 (${group.items.length}件)`}
                                                    </button>
                                                )}
                                            </div>

                                            {isExpanded && (
                                                <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-white/5 bg-surface-dark/40">
                                                    {group.items.map((item) => renderSingleItem(item, true))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* セーフエリア */}
                        <div className="safe-area-bottom" />
                    </div>
                </Drawer.Content>
            </Drawer.Portal>
        </Drawer.Root>
    );
}

export default DateTransactionsSheet;
