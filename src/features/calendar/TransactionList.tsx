import { motion, AnimatePresence } from 'framer-motion';
import { useDrag } from '@use-gesture/react';
import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { Pencil, Trash2, ArrowDownLeft, ArrowUpRight, Check, Sparkles } from 'lucide-react';
import { cn, formatCurrency } from '../../lib/utils';
import type { Transaction } from '../../types';
import { useState } from 'react';
import { Skeleton } from '../../components/ui';

interface TransactionListProps {
    transactions: Transaction[];
    loading?: boolean;
    emptyText?: string;
    onEdit?: (transaction: Transaction) => void;
    onDelete?: (transaction: Transaction) => void;
}

export function TransactionList({
    transactions,
    loading,
    emptyText = 'この日の取引はありません',
    onEdit,
    onDelete,
}: TransactionListProps) {
    if (loading) {
        return (
            <div className="space-y-2.5">
                {[...Array(3)].map((_, i) => (
                    <Skeleton key={i} className="h-[72px] w-full rounded-2xl" />
                ))}
            </div>
        );
    }
    if (transactions.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-10 px-4 text-gray-500 bg-surface/50 rounded-2xl border border-white/[0.05]">
                <p className="text-sm text-center">{emptyText}</p>
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <AnimatePresence mode="popLayout" initial={false}>
                {transactions.map((transaction) => (
                    <motion.div
                        key={transaction.id}
                        layout
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
                    >
                        <TransactionItem
                            transaction={transaction}
                            onEdit={onEdit}
                            onDelete={onDelete}
                        />
                    </motion.div>
                ))}
            </AnimatePresence>
        </div>
    );
}

interface TransactionItemProps {
    transaction: Transaction;
    onEdit?: (transaction: Transaction) => void;
    onDelete?: (transaction: Transaction) => void;
}

function TransactionItem({ transaction, onEdit, onDelete }: TransactionItemProps) {
    const [offsetX, setOffsetX] = useState(0);

    const bind = useDrag(
        ({ offset: [x], last, velocity: [vx], direction: [xDir] }) => {
            if (last) {
                // スワイプ完了時
                if (x < -60 || (vx > 0.5 && xDir < 0)) {
                    setOffsetX(-120);
                } else {
                    setOffsetX(0);
                }
            } else {
                // ドラッグ中
                setOffsetX(Math.min(0, Math.max(-120, x)));
            }
        },
        {
            axis: 'x',
            from: () => [offsetX, 0],
            bounds: { left: -120, right: 0 },
            rubberband: true,
            filterTaps: true,
        }
    );

    const handleClose = () => {
        setOffsetX(0);
    };

    return (
        <div className="relative overflow-hidden rounded-2xl">
            {/* アクションボタン（背景：スワイプ時のみ表示し透けを防止） */}
            <div
                className={cn(
                    'absolute inset-y-0 right-0 flex transition-opacity duration-150',
                    offsetX < -4 ? 'opacity-100' : 'opacity-0 pointer-events-none'
                )}
            >
                <button
                    onClick={() => {
                        onEdit?.(transaction);
                        handleClose();
                    }}
                    className="w-15 bg-primary-600 flex items-center justify-center"
                    style={{ width: 60 }}
                >
                    <Pencil className="w-5 h-5 text-white" />
                </button>
                <button
                    onClick={() => {
                        onDelete?.(transaction);
                        handleClose();
                    }}
                    className="w-15 bg-expense flex items-center justify-center"
                    style={{ width: 60 }}
                >
                    <Trash2 className="w-5 h-5 text-white" />
                </button>
            </div>

            {/* コンテンツ（不透明背景） */}
            <motion.div
                {...(bind() as Record<string, unknown>)}
                style={{ x: offsetX }}
                className="relative bg-surface hover:bg-surface-light border border-white/[0.06] px-4 py-3.5 rounded-2xl touch-pan-y transition-colors"
            >
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div
                            className={cn(
                                'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                                transaction.type === 'income'
                                    ? 'bg-income/15 text-income'
                                    : 'bg-expense/15 text-expense'
                            )}
                        >
                            {transaction.type === 'income' ? (
                                <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                                <ArrowUpRight className="w-4 h-4" />
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-white text-sm font-semibold truncate">
                                {transaction.memo?.split('\n')[0] || (transaction.type === 'income' ? '収入' : '支出')}
                            </p>
                            <p className="text-gray-500 text-xs mt-0.5">
                                {transaction.transactionDate
                                    ? format(transaction.transactionDate, 'M/d (E)', { locale: ja })
                                    : '-'}
                            </p>
                        </div>
                    </div>

                    {/* 金額 */}
                    <div className="text-right shrink-0">
                        <p className={cn(
                            'font-bold text-base tabular-nums',
                            transaction.type === 'income' ? 'text-income' : 'text-expense'
                        )}>
                            {transaction.type === 'income' ? '+' : '-'}
                            {formatCurrency(transaction.amount)}
                        </p>
                        {/* ステータス表示 */}
                        <div className="flex justify-end items-center gap-1.5 mt-1">
                            {transaction.isEstimate && !transaction.isSettled && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/20">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    予測
                                </span>
                            )}
                            {transaction.isSettled ? (
                                <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-income/15 text-income border border-income/20 font-medium">
                                    <Check className="w-2.5 h-2.5" />
                                    消込済
                                </span>
                            ) : transaction.settlementDate ? (
                                <span className="text-[11px] text-gray-500">
                                    {format(transaction.settlementDate, 'M/d予定', { locale: ja })}
                                </span>
                            ) : null}
                        </div>
                    </div>
                </div>
            </motion.div>
        </div>
    );
}

export default TransactionList;
