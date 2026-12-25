import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFormSync } from '../../hooks/useFormSync';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowDownCircle, ArrowUpCircle, Folder, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils';
import { calculateSettlementDate } from '../../lib/settlement';
import { formatCurrency } from '../../utils/currencyMath';
import { Button, Keypad, DatePicker } from '../../components/ui';
import { FormDrawer } from '../../components/ui/FormDrawer';
import { FormAmountInput, FormDatePicker, FormSelectButton, FormTextArea } from '../../components/ui/FormInputs';
import { ProjectSelectorSheet } from './components/ProjectSelectorSheet';
import { useAppStore } from '../../stores/appStore';
import type { Client, Project, Transaction } from '../../types';

const transactionSchema = z.object({
    type: z.enum(['income', 'expense']),
    amount: z.string().min(1, '金額を入力してください').refine(val => parseFloat(val) >= 0, '金額が正しくありません'),
    transactionDate: z.date(),
    settlementDate: z.date(),
    memo: z.string().optional(),
    clientId: z.string().optional(),
    projectId: z.string().optional(),
});

type TransactionFormData = z.infer<typeof transactionSchema>;

function computeAutoSettlementDate(txDate: Date, client?: Client | null): Date {
    const base = new Date(txDate);
    base.setHours(12, 0, 0, 0);
    if (!client || client.isImmediateSettlement) {
        return base;
    }
    const calculated = calculateSettlementDate(
        base,
        client.closingDay,
        client.paymentMonthOffset,
        client.paymentDay
    );
    calculated.setHours(12, 0, 0, 0);
    return calculated;
}

export interface TransactionPreset {
    type: 'income' | 'expense';
    memo?: string;
    projectId?: string;
}

const EXPENSE_QUICK_CHIPS = ['外注費', '交通費', 'ツール・通信費', '消耗品', '会議・交際費'];
const INCOME_QUICK_CHIPS = ['制作・開発費', '月額保守', 'コンサル料', 'スポット売上'];

interface TransactionFormProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: Omit<Transaction, 'id' | 'uid' | 'createdAt' | 'updatedAt'>) => Promise<void> | void;
    clients?: Client[];
    projects?: Project[];
    transactions?: Transaction[];
    onOpenClientSheet?: (currentType?: 'income' | 'expense') => void;
    onClearClient?: () => void;
    initialDate?: Date;
    initialPreset?: TransactionPreset | null;
    selectedClient?: Client | null;
    initialTransaction?: Transaction | null;
    onDelete?: (transaction: Transaction) => void;
    onCancel?: () => void;
}

export function TransactionForm({
    open,
    onOpenChange,
    onSubmit,
    clients = [],
    projects = [],
    transactions = [],
    onOpenClientSheet = () => { },
    onClearClient,
    initialDate = new Date(),
    initialPreset = null,
    selectedClient = null,
    initialTransaction = null,
    onDelete,
}: TransactionFormProps) {
    const { openKeypad, closeKeypad } = useAppStore();
    const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
    const [isSettlementPickerOpen, setIsSettlementPickerOpen] = useState(false);
    const [isProjectSheetOpen, setIsProjectSheetOpen] = useState(false);
    const isSettlementManualRef = useRef(false);

    const {
        register,
        handleSubmit,
        setValue,
        watch,
        reset,
        formState: { errors, isSubmitting, isDirty }
    } = useForm<TransactionFormData>({
        resolver: zodResolver(transactionSchema),
        defaultValues: {
            type: 'income',
            amount: '0',
            transactionDate: initialDate,
            settlementDate: initialDate,
            memo: '',
            clientId: '',
            projectId: '',
        }
    });

    const watchedValues = watch();

    // 設定ゼロで賢くなる「前回の入力を1タップ再現」候補
    const previousClientTx = useMemo(() => {
        if (initialTransaction || !watchedValues.clientId || transactions.length === 0) {
            return null;
        }
        const matched = transactions.filter(
            (t) =>
                t.clientId === watchedValues.clientId &&
                !t.id.startsWith('project-virtual-') &&
                t.type === watchedValues.type
        );
        const pool = matched.length > 0
            ? matched
            : transactions.filter(
                (t) => t.clientId === watchedValues.clientId && !t.id.startsWith('project-virtual-')
            );
        if (pool.length === 0) return null;
        return [...pool].sort((a, b) => {
            const da = a.transactionDate?.getTime() ?? 0;
            const db = b.transactionDate?.getTime() ?? 0;
            return db - da;
        })[0];
    }, [initialTransaction, watchedValues.clientId, watchedValues.type, transactions]);

    const handleReset = useCallback(() => {
        if (initialTransaction) {
            const txDate = initialTransaction.transactionDate || new Date();
            const stDate = initialTransaction.settlementDate || txDate;
            isSettlementManualRef.current = Boolean(initialTransaction.settlementDate);
            reset({
                type: initialTransaction.type,
                amount: initialTransaction.amount,
                transactionDate: txDate,
                settlementDate: stDate,
                memo: initialTransaction.memo || '',
                clientId: initialTransaction.clientId || '',
                projectId: initialTransaction.projectId || '',
            });
        } else {
            isSettlementManualRef.current = false;
            reset({
                type: initialPreset?.type || 'income',
                amount: '0',
                transactionDate: initialDate,
                settlementDate: computeAutoSettlementDate(initialDate, selectedClient),
                memo: initialPreset?.memo || '',
                clientId: selectedClient?.id || '',
                projectId: initialPreset?.projectId || '',
            });
        }
    }, [reset, initialTransaction, initialDate, initialPreset, selectedClient]);

    const formForSync = { setValue } as Parameters<typeof useFormSync<TransactionFormData>>[0]['form'];

    // フォーム同期フックの使用
    useFormSync({
        form: formForSync,
        open,
        selectedClient,
        clientIdField: 'clientId',
        onReset: handleReset
    });

    // 取引先がフォーム表示中に変更されたときだけ支払/入金予定日を再計算（編集開始時の初期値上書きを防止）
    const prevOpenForClientRef = useRef(false);
    const prevClientIdRef = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (!open) {
            prevOpenForClientRef.current = false;
            prevClientIdRef.current = undefined;
            return;
        }
        const currentId = selectedClient?.id;
        if (!prevOpenForClientRef.current) {
            // 開いた直後の初期値は記録のみ行い、編集時の既存settlementDateを上書きしない
            prevOpenForClientRef.current = true;
            prevClientIdRef.current = currentId;
            return;
        }
        if (currentId && currentId !== prevClientIdRef.current) {
            const nextSettlement = computeAutoSettlementDate(watchedValues.transactionDate, selectedClient);
            setValue('settlementDate', nextSettlement, { shouldDirty: true });
            isSettlementManualRef.current = false;
        }
        prevClientIdRef.current = currentId;
    }, [open, selectedClient, watchedValues.transactionDate, setValue]);

    const handleFormSubmit = async (data: TransactionFormData) => {
        if (data.amount === '0' || !data.amount) return;

        const dateWithNoon = new Date(data.transactionDate);
        dateWithNoon.setHours(12, 0, 0, 0);

        const settlementWithNoon = new Date(data.settlementDate);
        settlementWithNoon.setHours(12, 0, 0, 0);

        try {
            await onSubmit({
                type: data.type,
                amount: data.amount,
                taxRate: '0.1',
                transactionDate: dateWithNoon,
                settlementDate: settlementWithNoon,
                isSettled: initialTransaction ? initialTransaction.isSettled : false,
                clientId: data.clientId || undefined,
                projectId: data.projectId || undefined,
                memo: data.memo?.trim() || undefined,
            });
            closeKeypad();
            onOpenChange(false);
        } catch {
            // エラー時はフォームを閉じない
        }
    };

    const footer = (
        <div className="flex gap-3">
            {initialTransaction && onDelete && (
                <Button
                    variant="danger"
                    className="flex-1"
                    onClick={() => {
                        onDelete(initialTransaction);
                        onOpenChange(false);
                    }}
                >
                    削除
                </Button>
            )}
            <Button
                className="flex-[2] bg-primary-600 hover:bg-primary-500 text-white"
                onClick={handleSubmit(handleFormSubmit)}
                disabled={isSubmitting || watchedValues.amount === '0'}
                isLoading={isSubmitting}
            >
                {initialTransaction ? '更新する' : '登録する'}
            </Button>
        </div>
    );

    return (
        <>
            <FormDrawer
                open={open}
                onOpenChange={(isOpen) => {
                    if (!isOpen) closeKeypad();
                    onOpenChange(isOpen);
                }}
                title={initialTransaction ? '取引を編集' : '取引を登録'}
                footer={footer}
                preventDismiss={isDirty}
            >
                {/* 収入/支出切替 */}
                <div className="grid grid-cols-2 gap-2">
                    <motion.button
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => setValue('type', 'income')}
                        className={cn(
                            'flex items-center justify-center gap-2 py-4 rounded-xl font-medium transition-colors',
                            watchedValues.type === 'income'
                                ? 'bg-income text-white'
                                : 'bg-surface-light text-gray-400'
                        )}
                    >
                        <ArrowDownCircle className="w-5 h-5" />
                        収入
                    </motion.button>
                    <motion.button
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => setValue('type', 'expense')}
                        className={cn(
                            'flex items-center justify-center gap-2 py-4 rounded-xl font-medium transition-colors',
                            watchedValues.type === 'expense'
                                ? 'bg-expense text-white'
                                : 'bg-surface-light text-gray-400'
                        )}
                    >
                        <ArrowUpCircle className="w-5 h-5" />
                        支出
                    </motion.button>
                </div>

                {/* 金額入力 */}
                <FormAmountInput
                    value={watchedValues.amount}
                    type={watchedValues.type}
                    onClick={openKeypad}
                    error={errors.amount?.message}
                />

                {/* 発生日 */}
                <FormDatePicker
                    label="発生日"
                    date={watchedValues.transactionDate}
                    onClick={() => setIsDatePickerOpen(true)}
                    error={errors.transactionDate?.message}
                />

                {/* 入金/支払予定日 */}
                <FormDatePicker
                    label={watchedValues.type === 'expense' ? '支払予定日（決済日）' : '入金予定日（決済日）'}
                    date={watchedValues.settlementDate}
                    onClick={() => setIsSettlementPickerOpen(true)}
                    error={errors.settlementDate?.message}
                />

                {/* 取引先 / 支払先 */}
                <FormSelectButton
                    label={watchedValues.type === 'expense' ? '支払先（任意）' : '取引先（任意）'}
                    placeholder={watchedValues.type === 'expense' ? '支払先・口座などを選択...' : '取引先を選択...'}
                    value={watchedValues.clientId}
                    displayValue={
                        selectedClient?.name ||
                        clients.find(c => c.id === watchedValues.clientId)?.name
                    }
                    onClick={() => onOpenClientSheet(watchedValues.type)}
                    onClear={() => {
                        setValue('clientId', '', { shouldDirty: true });
                        onClearClient?.();
                        if (!isSettlementManualRef.current) {
                            setValue('settlementDate', computeAutoSettlementDate(watchedValues.transactionDate, null), { shouldDirty: true });
                        }
                    }}
                />

                {/* 前回の入力を1タップ再現（設定ゼロ・履歴から自動提案） */}
                {previousClientTx && (
                    <button
                        type="button"
                        onClick={() => {
                            setValue('type', previousClientTx.type, { shouldDirty: true });
                            setValue('amount', previousClientTx.amount, { shouldValidate: true, shouldDirty: true });
                            if (previousClientTx.memo) {
                                setValue('memo', previousClientTx.memo.split('\n')[0], { shouldDirty: true });
                            }
                            if (previousClientTx.projectId && projects.some((p) => p.id === previousClientTx.projectId)) {
                                setValue('projectId', previousClientTx.projectId, { shouldDirty: true });
                            }
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-400/10 hover:bg-amber-400/15 border border-amber-400/25 text-left transition-colors"
                    >
                        <span className="flex items-center gap-1.5 text-xs text-amber-200 min-w-0">
                            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="truncate">
                                前回を再現: {previousClientTx.memo?.split('\n')[0] || '金額'}
                            </span>
                        </span>
                        <span className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                            {formatCurrency(previousClientTx.amount)}
                        </span>
                    </button>
                )}

                {/* 関連案件（案B：外注費・経費の案件別損益集計用） */}
                <FormSelectButton
                    label={watchedValues.type === 'expense' ? '関連案件（外注費・経費を紐づけ / 任意）' : '関連案件（任意）'}
                    placeholder="案件を選択（紐づけない場合は空欄）"
                    value={watchedValues.projectId}
                    displayValue={projects.find(p => p.id === watchedValues.projectId)?.title}
                    icon={<Folder className="w-5 h-5 text-gray-400 shrink-0" />}
                    onClick={() => setIsProjectSheetOpen(true)}
                    onClear={() => setValue('projectId', '', { shouldDirty: true })}
                />

                {/* メモ（ワンタップ入力チップ付き） */}
                <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                        {(watchedValues.type === 'expense' ? EXPENSE_QUICK_CHIPS : INCOME_QUICK_CHIPS).map((chip) => (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => setValue('memo', chip, { shouldDirty: true })}
                                className={cn(
                                    'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                                    watchedValues.memo === chip
                                        ? 'bg-primary-500/20 border-primary-400/40 text-primary-300'
                                        : 'bg-surface border-white/10 text-gray-300 hover:bg-surface-light'
                                )}
                            >
                                {chip}
                            </button>
                        ))}
                    </div>
                    <FormTextArea
                        label="メモ"
                        placeholder={watchedValues.type === 'expense' ? '外注費・経費の内容などを入力...' : '備考などを入力...'}
                        {...register('memo')}
                    />
                </div>
            </FormDrawer>

            {/* キーパッド */}
            {open && (
                <Keypad
                    onConfirm={(val) => setValue('amount', val, { shouldValidate: true })}
                    initialValue={watchedValues.amount}
                />
            )}

            {/* 発生日ピッカー */}
            <DatePicker
                open={isDatePickerOpen}
                onOpenChange={setIsDatePickerOpen}
                value={watchedValues.transactionDate}
                onConfirm={(date) => {
                    setValue('transactionDate', date, { shouldValidate: true });
                    if (!isSettlementManualRef.current) {
                        const effectiveClient = selectedClient ?? (watchedValues.clientId ? clients.find(c => c.id === watchedValues.clientId) : undefined);
                        setValue('settlementDate', computeAutoSettlementDate(date, effectiveClient), { shouldDirty: true });
                    }
                    setIsDatePickerOpen(false);
                }}
            />

            {/* 支払/入金予定日ピッカー */}
            <DatePicker
                open={isSettlementPickerOpen}
                onOpenChange={setIsSettlementPickerOpen}
                value={watchedValues.settlementDate}
                onConfirm={(date) => {
                    isSettlementManualRef.current = true;
                    setValue('settlementDate', date, { shouldValidate: true, shouldDirty: true });
                    setIsSettlementPickerOpen(false);
                }}
            />

            {/* 関連案件選択シート */}
            <ProjectSelectorSheet
                open={isProjectSheetOpen}
                onOpenChange={setIsProjectSheetOpen}
                projects={projects}
                selectedProjectId={watchedValues.projectId}
                onSelect={(project) => {
                    setValue('projectId', project?.id || '', { shouldDirty: true });
                }}
            />
        </>
    );
}

export default TransactionForm;
