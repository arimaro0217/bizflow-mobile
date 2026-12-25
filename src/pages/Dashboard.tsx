import { useState, useMemo } from 'react';
import { isSameMonth, startOfMonth } from 'date-fns';
import { Plus, Settings, Wallet, LayoutDashboard, LogOut, TrendingUp, PieChart, Repeat, CheckCircle, AlertCircle } from 'lucide-react';
import { AppLayout, type AmbientMood } from '../components/layout/AppLayout';
import { motion } from 'framer-motion';
import { useAuth } from '../features/auth';
import { TransactionList } from '../features/calendar';
import { CalendarContainer } from '../features/dashboard/CalendarContainer';
import { ClientSheet, ClientFormSheet } from '../features/clients';
import { TransactionForm, type TransactionPreset } from '../features/transactions';
import { ConfirmDrawer } from '../components/ui';
import { DailyPulse } from '../features/dashboard/DailyPulse';
import { useAppStore } from '../stores/appStore';
import { ProjectCreateWizard } from '../features/projects/components/ProjectCreateWizard';
import { ProjectDetailSheet } from '../features/projects/components/ProjectDetailSheet';
import { useTransactions, useClients, type CreateTransactionInput, type CreateClientInput, useHaptic, useProjectOperations } from '../hooks';
import type { Client, Transaction, ClientFormData, ProjectColor, Project } from '../types';
import RecurringSettings from './RecurringSettings';
import SettingsPage from './SettingsPage';
import ClientManagementPage from './ClientManagementPage';
import ReportPage from './ReportPage';
import { mapTransactionsForCalendar, getDisplayDate, filterTransactionsByDate } from '../lib/transactionHelpers';
import { convertProjectToTransaction } from '../lib/projectHelpers';
import { formatCurrency, toSafeDecimal } from '../utils/currencyMath';
import {
    getSavedCashCalibration,
    saveCashCalibration,
    getSavedMonthlyGoal,
    saveMonthlyGoal,
    type CashCalibration,
} from '../utils/cashflowForecast';
import Decimal from 'decimal.js';
import { toast } from 'sonner';

export default function Dashboard() {
    const { user, signOut } = useAuth();
    const {
        viewMode,
        selectedDate,
        setSelectedDate,
        currentMonth,
    } = useAppStore();
    const { trigger: haptic } = useHaptic();

    const [isClientSheetOpen, setIsClientSheetOpen] = useState(false);
    const [isClientFormOpen, setIsClientFormOpen] = useState(false);
    const [isTransactionFormOpen, setIsTransactionFormOpen] = useState(false);
    const [transactionClient, setTransactionClient] = useState<Client | null>(null);
    const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
    const [showRecurringSettings, setShowRecurringSettings] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [showClientManagement, setShowClientManagement] = useState(false);
    const [showReport, setShowReport] = useState(false);
    const [isFocusMode, setIsFocusMode] = useState(false);
    const [txPreset, setTxPreset] = useState<TransactionPreset | null>(null);
    const [cashCalibration, setCashCalibration] = useState<CashCalibration>(() => getSavedCashCalibration());
    const [monthlyGoal, setMonthlyGoal] = useState<string>(() => getSavedMonthlyGoal());
    const [optimisticSettledMap, setOptimisticSettledMap] = useState<Record<string, boolean>>({});

    const handleUpdateCalibration = (cal: CashCalibration) => {
        saveCashCalibration(cal);
        setCashCalibration(cal);
    };

    const handleUpdateMonthlyGoal = (goal: string) => {
        saveMonthlyGoal(goal);
        setMonthlyGoal(goal);
    };
    const [isProjectWizardOpen, setIsProjectWizardOpen] = useState(false);
    const [isCopyMode, setIsCopyMode] = useState(false);
    const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);
    const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
    const [detailProjectId, setDetailProjectId] = useState<string | null>(null);
    const [returnToProjectId, setReturnToProjectId] = useState<string | null>(null);
    const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

    // ウィザードからの取引先作成フロー制御用
    const [returnToProjectWizard, setReturnToProjectWizard] = useState(false);
    const [createdClientId, setCreatedClientId] = useState<string | null>(null);

    // 取引フォーム用の初期日付ステート
    const [formInitialDate, setFormInitialDate] = useState(new Date());

    // Firestoreからリアルタイムでデータを取得
    const { transactions, loading: transactionsLoading, addTransaction, updateTransaction, deleteTransaction, batchUpdateSettled } = useTransactions(user?.uid);
    const { clients, addClient, updateClient, deleteClient, updateClientsOrder } = useClients(user?.uid);
    const { projects, createProject, updateProject, deleteProject, updateProjectStatus } = useProjectOperations(user?.uid);

    const detailProject = useMemo(
        () => (detailProjectId ? projects.find((p) => p.id === detailProjectId) ?? null : null),
        [detailProjectId, projects]
    );

    // 日付詳細ポップアップの状態（各カレンダーから引き上げ）
    const [isDetailSheetOpen, setIsDetailSheetOpen] = useState(false);
    const [detailDate, setDetailDate] = useState<Date | null>(null);
    const [isEditingFromDetail, setIsEditingFromDetail] = useState(false);

    // デバッグ: トランザクションのロード状況を確認
    console.log('[DEBUG] Transactions loaded:', transactions.length, 'viewMode:', viewMode);
    console.log('[DEBUG] Projects loaded:', projects.length);
    console.log('[DEBUG] Transactions with projectId:', transactions.filter(t => t.projectId).map(t => ({
        id: t.id,
        projectId: t.projectId,
        amount: t.amount,
        transactionDate: t.transactionDate?.toISOString().split('T')[0],  // YYYY-MM-DD形式
        settlementDate: t.settlementDate?.toISOString().split('T')[0],    // YYYY-MM-DD形式
        isEstimate: t.isEstimate
    })));
    // 表示用のトランザクション（案件連動の見込みデータを含む）
    const displayTransactions = useMemo<Transaction[]>(() => {
        // すでに取引（トランザクション）が作成されている案件IDのセット
        const linkedProjectIds = new Set(
            transactions
                .filter(t => t.projectId)
                .map(t => t.projectId)
        );

        // まだ取引に紐づいていない案件を仮想トランザクションとして抽出
        const virtualTransactions = projects
            .filter(p => !linkedProjectIds.has(p.id) && p.endDate && p.status !== 'completed')
            .map(convertProjectToTransaction);

        // Firestoreの取引データと仮想データを統合し、楽観的消込状態と日付降順ソートを反映
        return [...transactions, ...virtualTransactions]
            .map((tx) =>
                tx.id in optimisticSettledMap
                    ? { ...tx, isSettled: optimisticSettledMap[tx.id] }
                    : tx
            )
            .sort((a: Transaction, b: Transaction) => {
                const dateA = a.transactionDate || new Date(0);
                const dateB = b.transactionDate || new Date(0);
                return dateB.getTime() - dateA.getTime();
            });
    }, [transactions, projects, optimisticSettledMap]);

    // 日付詳細ポップアップに表示するトランザクションを常に最新データから導出
    const detailTransactions = useMemo(() => {
        if (!detailDate) return [];
        return filterTransactionsByDate(displayTransactions, detailDate, viewMode);
    }, [displayTransactions, detailDate, viewMode]);

    // シートを開く際の取引種別（ClientSheetの初期フィルタ用）
    const [clientSheetDefaultFilter, setClientSheetDefaultFilter] = useState<'all' | 'customer' | 'vendor'>('all');

    // 編集中のステート
    const [editingClient, setEditingClient] = useState<Client | null>(null);
    const [editingProject, setEditingProject] = useState<Project | undefined>(undefined);

    const handleFormSubmit = async (data: Omit<Transaction, 'id' | 'uid' | 'createdAt' | 'updatedAt'>) => {
        try {
            const input: CreateTransactionInput = {
                type: data.type,
                amount: data.amount,
                taxRate: data.taxRate || '0.1',
                transactionDate: data.transactionDate ?? new Date(),
                settlementDate: data.settlementDate ?? null,
                isSettled: data.isSettled || false,
                clientId: data.clientId || undefined,
                projectId: data.projectId || undefined,
                memo: data.memo || undefined,
            };

            if (editingTransaction) {
                await updateTransaction(editingTransaction.id, input);
            } else {
                await addTransaction(input);
            }

            haptic('success');
            toast.success(editingTransaction ? '取引を更新しました' : '取引を保存しました', {
                description: '変更内容は即座に反映されます',
                icon: <CheckCircle className="w-5 h-5" />,
            });

            // 成功時のみ親側での編集状態リセットを行う
            setTransactionClient(null);
            setEditingTransaction(null);
        } catch (error) {
            console.error('処理エラー:', error);
            haptic('error');
            toast.error('保存に失敗しました', {
                description: '変更が反映されませんでした',
                icon: <AlertCircle className="w-5 h-5" />,
            });
            throw error; // UIを閉じないためにフォーム側へエラーを波及させる
        }
    };

    const handleEditTransaction = (
        transaction: Transaction,
        options?: { direct?: boolean }
    ) => {
        // 案件仮想トランザクションかチェック
        if (transaction.id.startsWith('project-virtual-')) {
            const project = projects.find(p => p.id === transaction.projectId);
            if (project) {
                handleEditProject(project);
            }
            return;
        }

        // 発生ベース表示で案件に紐づく取引を開いた場合は、案件詳細シートを優先して開く
        if (!options?.direct && viewMode === 'accrual' && transaction.projectId) {
            const linkedProject = projects.find((p) => p.id === transaction.projectId);
            if (linkedProject) {
                if (isDetailSheetOpen) {
                    setIsDetailSheetOpen(false);
                }
                setDetailProjectId(linkedProject.id);
                return;
            }
        }

        // ポップアップから編集に入ったか記録
        if (isDetailSheetOpen) {
            setIsEditingFromDetail(true);
            setIsDetailSheetOpen(false);
        } else {
            setIsEditingFromDetail(false);
        }

        setEditingTransaction(transaction);
        // クライアント情報を復元
        if (transaction.clientId && clients.length > 0) {
            const client = clients.find((c: Client) => c.id === transaction.clientId);
            setTransactionClient(client || null);
        } else {
            setTransactionClient(null);
        }
        setIsTransactionFormOpen(true);
    };

    const handleToggleSettle = (transaction: Transaction) => {
        if (transaction.id.startsWith('project-virtual-')) return;
        const nextSettled = !transaction.isSettled;

        // 楽観的UI：待ち時間0msで即座に画面更新・触覚フィードバック
        setOptimisticSettledMap((prev) => ({ ...prev, [transaction.id]: nextSettled }));
        haptic('success');
        toast.success(
            nextSettled
                ? transaction.type === 'income'
                    ? `+${formatCurrency(transaction.amount)} 入金消込完了！`
                    : `${formatCurrency(transaction.amount)} 支払消込完了`
                : '未決済に戻しました',
            {
                id: 'settle-toast',
                duration: 2000,
                action: {
                    label: '取り消す',
                    onClick: () => {
                        setOptimisticSettledMap((prev) => ({ ...prev, [transaction.id]: !nextSettled }));
                        updateTransaction(transaction.id, { isSettled: !nextSettled }).catch(() => {});
                    },
                },
            }
        );

        updateTransaction(transaction.id, { isSettled: nextSettled })
            .then(() => {
                setOptimisticSettledMap((prev) => {
                    const next = { ...prev };
                    delete next[transaction.id];
                    return next;
                });
            })
            .catch((error) => {
                console.error('消込更新エラー:', error);
                setOptimisticSettledMap((prev) => {
                    const next = { ...prev };
                    delete next[transaction.id];
                    return next;
                });
                haptic('error');
                toast.error('消込状態の更新に失敗しました');
            });
    };

    const handleBatchSettle = (targetTxs: Transaction[], nextSettled: boolean) => {
        const ids = targetTxs.filter((t) => !t.id.startsWith('project-virtual-')).map((t) => t.id);
        if (ids.length === 0) return;

        // 楽観的UI：待ち時間0msで即座に一括反映
        setOptimisticSettledMap((prev) => {
            const next = { ...prev };
            for (const id of ids) next[id] = nextSettled;
            return next;
        });
        haptic('success');
        toast.success(
            nextSettled
                ? `${ids.length}件を消込済みにしました`
                : `${ids.length}件を未決済に戻しました`,
            {
                id: 'settle-toast',
                duration: 2000,
                action: {
                    label: '取り消す',
                    onClick: () => {
                        setOptimisticSettledMap((prev) => {
                            const next = { ...prev };
                            for (const id of ids) next[id] = !nextSettled;
                            return next;
                        });
                        batchUpdateSettled(ids, !nextSettled).catch(() => {});
                    },
                },
            }
        );

        batchUpdateSettled(ids, nextSettled)
            .then(() => {
                setOptimisticSettledMap((prev) => {
                    const next = { ...prev };
                    for (const id of ids) delete next[id];
                    return next;
                });
            })
            .catch((error) => {
                console.error('一括消込エラー:', error);
                setOptimisticSettledMap((prev) => {
                    const next = { ...prev };
                    for (const id of ids) delete next[id];
                    return next;
                });
                haptic('error');
                toast.error('消込状態の更新に失敗しました');
            });
    };

    const handleCancelTransaction = () => {
        setIsTransactionFormOpen(false);
        setEditingTransaction(null);
        setTransactionClient(null);

        // ポップアップから来た場合は復元
        if (isEditingFromDetail) {
            setIsDetailSheetOpen(true);
            setIsEditingFromDetail(false);
        }
    };

    const handleDeleteTransaction = async (transaction: Transaction) => {
        // 確認ドロワーを表示
        setTransactionToDelete(transaction);
    };

    const executeDeleteTransaction = async () => {
        if (!transactionToDelete) return;

        try {
            const isVirtual = transactionToDelete.id.startsWith('project-virtual-');
            const projectId = transactionToDelete.projectId;

            if (isVirtual && projectId) {
                // 仮想トランザクション（案件そのもの）の削除
                await deleteProject(projectId, true);
                toast.success('案件を削除しました', {
                    icon: <CheckCircle className="w-5 h-5" />,
                });
            } else if (projectId) {
                // 案件に紐づく実トランザクションの削除
                // 単純にトランザクションのみ削除する（結果として仮想トランザクションが復活する＝見込みに戻る）
                await deleteTransaction(transactionToDelete.id);
                toast.success('取引を削除しました', {
                    icon: <CheckCircle className="w-5 h-5" />,
                });
            } else {
                // 通常のトランザクション削除
                await deleteTransaction(transactionToDelete.id);
                toast.success('取引を削除しました', {
                    icon: <CheckCircle className="w-5 h-5" />,
                });
            }

            haptic('success');
        } catch (error) {
            console.error('削除に失敗しました:', error);
            haptic('error');
            toast.error('削除に失敗しました');
        } finally {
            setTransactionToDelete(null);
        }
    };

    const handleCreateClient = async (data: ClientFormData) => {
        try {
            if (editingClient) {
                // 編集モード
                await updateClient(editingClient.id, {
                    name: data.name,
                    clientType: data.clientType,
                    isImmediateSettlement: data.isImmediateSettlement,
                    closingDay: data.closingDay,
                    paymentMonthOffset: data.paymentMonthOffset,
                    paymentDay: data.paymentDay,
                });
                toast.success('取引先を更新しました');
                setEditingClient(null);
            } else {
                // 新規作成モード
                const input: CreateClientInput = {
                    name: data.name,
                    clientType: data.clientType,
                    isImmediateSettlement: data.isImmediateSettlement,
                    closingDay: data.closingDay,
                    paymentMonthOffset: data.paymentMonthOffset,
                    paymentDay: data.paymentDay,
                    sortOrder: clients.length, // 末尾に追加
                };

                // IDを受け取るためにawaitする
                const newClientId = await addClient(input);

                toast.success('取引先を保存しました');

                // ウィザードから遷移してきた場合は戻る
                if (returnToProjectWizard) {
                    setCreatedClientId(newClientId);
                    setReturnToProjectWizard(false);
                    // UI更新の遅延考慮
                    setTimeout(() => {
                        setIsProjectWizardOpen(true);
                    }, 300);
                }
            }
            setIsClientFormOpen(false); // 成功したら閉じる
        } catch (error: unknown) {
            console.error('処理エラー:', error);
            // useClients側でエラーを投げているため、ここでキャッチして表示
            // エラーメッセージがあれば表示、なければ汎用エラー
            const message = error instanceof Error ? error.message : '保存に失敗しました';
            toast.error(message);
        }
    };

    const handleEditClient = (client: Client) => {
        setEditingClient(client);
        setIsClientSheetOpen(false);
        setTimeout(() => setIsClientFormOpen(true), 40);
    };

    const handleDeleteClient = async (client: Client) => {
        setClientToDelete(client);
    };

    const executeDeleteClient = async () => {
        if (!clientToDelete) return;
        // ノンブロッキング実行
        deleteClient(clientToDelete.id).catch((error) => {
            console.error('削除に失敗:', error);
            haptic('error');
            toast.error('削除に失敗しました', {
                icon: <AlertCircle className="w-5 h-5" />,
            });
        });

        // 即座にUI更新
        haptic('success');
        toast.success('取引先を削除しました', {
            icon: <CheckCircle className="w-5 h-5" />,
        });
        setClientToDelete(null);
    };

    const handleReorderClients = async (orderedIds: string[]) => {
        try {
            await updateClientsOrder(orderedIds);
            haptic('success');
            toast.success('並び順を保存しました');
        } catch (error) {
            console.error('順序の更新に失敗:', error);
            haptic('error');
            toast.error('並び替えの保存に失敗しました');
        }
    };

    // 案件編集開始
    const handleEditProject = (project: Project) => {
        setEditingProject(project);
        setIsCopyMode(false);
        setFormInitialDate(project.startDate || new Date());
        setIsProjectWizardOpen(true);
    };

    // 案件コピー開始
    const handleCopyProject = (project: Project) => {
        setEditingProject({
            ...project,
            title: `${project.title} (コピー)`
        });
        setIsCopyMode(true);
        setFormInitialDate(project.startDate || new Date());
        setIsProjectWizardOpen(true);
    };

    // 案件作成・更新
    const handleSaveProject = async (data: {
        clientId: string;
        client: Client;
        title: string;
        color: ProjectColor;
        startDate: Date;
        endDate: Date;
        amount: string;
        memo?: string;
        // 機能強化
        tags: string[];
        isImportant: boolean;
        progress: number;
        urls: string[];
    }) => {
        // エラーハンドリングは呼び出し元の ProjectCreateWizard で行うため、
        // ここでは try-catch せず、エラーをそのまま伝播させる。

        if (editingProject && !isCopyMode) {
            // 更新
            await updateProject(editingProject.id, {
                clientId: data.clientId,
                title: data.title,
                startDate: data.startDate,
                endDate: data.endDate,
                color: data.color,
                estimatedAmount: data.amount,
                memo: data.memo,
                tags: data.tags,
                isImportant: data.isImportant,
                progress: data.progress,
                urls: data.urls,
            });
            toast.success('案件を更新しました');
        } else {
            // 新規作成
            await createProject({
                clientId: data.clientId,
                title: data.title,
                startDate: data.startDate,
                endDate: data.endDate,
                color: data.color,
                estimatedAmount: data.amount,
                memo: data.memo,
                tags: data.tags,
                isImportant: data.isImportant,
                progress: data.progress,
                urls: data.urls,
            }, data.client);

            haptic('success');
            toast.success('案件を作成しました', {
                description: '資金繰り予定も自動作成されました',
                icon: <CheckCircle className="w-5 h-5" />
            });
        }

        setIsProjectWizardOpen(false);
        setEditingProject(undefined); // クリア
        setIsCopyMode(false);
    };

    // カレンダーの日付クリック時の処理
    const handleDateClick = (date: Date) => {
        setSelectedDate(date);
        setDetailDate(date);
    };

    // カレンダーの日付追加（ダブルタップ等）時の処理
    const handleDateDoubleClick = (date: Date) => {
        setSelectedDate(date);
        setFormInitialDate(date);

        if (viewMode === 'project') {
            setEditingProject(undefined);
            setIsCopyMode(false);
            setIsProjectWizardOpen(true);
        } else {
            setEditingTransaction(null);
            setTransactionClient(null);
            setIsTransactionFormOpen(true);
        }
    };

    // サマリー計算 (表示モードおよびカレンダーの表示月に応じて切り替え)
    const incomeTotal = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        return displayTransactions
            .filter((t: Transaction) => {
                const date = getDisplayDate(t, viewMode);
                return t.type === 'income' && date && isSameMonth(date, monthStart);
            })
            .reduce((sum: Decimal, t: Transaction) => sum.plus(toSafeDecimal(t.amount)), new Decimal(0));
    }, [displayTransactions, currentMonth, viewMode]);

    const expenseTotal = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        return displayTransactions
            .filter((t: Transaction) => {
                const date = getDisplayDate(t, viewMode);
                return t.type === 'expense' && date && isSameMonth(date, monthStart);
            })
            .reduce((sum: Decimal, t: Transaction) => sum.plus(toSafeDecimal(t.amount)), new Decimal(0));
    }, [displayTransactions, currentMonth, viewMode]);

    // 入金予測（決済日が表示月の収入）
    const cashInTotal = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        return displayTransactions
            .filter((t: Transaction) => t.type === 'income' && t.settlementDate && isSameMonth(t.settlementDate, monthStart))
            .reduce((sum: Decimal, t: Transaction) => sum.plus(toSafeDecimal(t.amount)), new Decimal(0));
    }, [displayTransactions, currentMonth]);

    // 色彩心理学に基づく動的環境光ムード算出
    const ambientMood = useMemo<AmbientMood>(() => {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const hasOverdue = displayTransactions.some((t) => {
            if (t.isSettled) return false;
            const d = t.settlementDate || t.transactionDate;
            return d ? d < todayStart : false;
        });
        if (hasOverdue) return 'caution';
        if (incomeTotal.minus(expenseTotal).isPositive()) return 'prosperity';
        return 'calm';
    }, [displayTransactions, incomeTotal, expenseTotal]);

    const sidebarContent = (
        <div className="flex flex-col h-full">
            <div className="flex items-center gap-3 px-2 mb-8">
                <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-xl flex items-center justify-center shadow-lg shadow-primary-500/20">
                    <Wallet className="w-6 h-6 text-white" />
                </div>
                <span className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
                    GANTACT
                </span>
            </div>

            <nav className="space-y-2 flex-1">
                <button className="w-full flex items-center gap-3 px-4 py-3 bg-primary-500/10 text-primary-400 rounded-xl font-medium transition-colors">
                    <LayoutDashboard className="w-5 h-5" />
                    ダッシュボード
                </button>
                <button
                    onClick={() => setShowReport(true)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-gray-400 hover:bg-white/5 rounded-xl font-medium transition-colors"
                >
                    <PieChart className="w-5 h-5" />
                    レポート
                </button>
                <button
                    onClick={() => setShowRecurringSettings(true)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-gray-400 hover:bg-white/5 rounded-xl font-medium transition-colors"
                >
                    <Repeat className="w-5 h-5" />
                    定期取引
                </button>
                <button
                    onClick={() => setShowSettings(true)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-gray-400 hover:bg-white/5 rounded-xl font-medium transition-colors"
                >
                    <Settings className="w-5 h-5" />
                    設定
                </button>
            </nav>

            <div className="pt-6 border-t border-white/5">
                <button
                    onClick={() => signOut()}
                    className="w-full flex items-center gap-3 px-4 py-3 text-gray-400 hover:text-red-400 hover:bg-red-400/10 rounded-xl font-medium transition-colors"
                >
                    <LogOut className="w-5 h-5" />
                    ログアウト
                </button>
            </div>
        </div>
    );

    const headerContent = (
        <div className="flex items-center justify-between h-16 px-4 md:px-0 w-full">
            <div className="flex items-center gap-2.5 md:hidden">
                <div className="w-8 h-8 bg-gradient-to-br from-primary-400 to-primary-700 rounded-xl flex items-center justify-center shadow-md shadow-primary-500/20 ring-1 ring-white/15">
                    <Wallet className="w-4 h-4 text-white" />
                </div>
                <h1 className="text-lg font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-300">
                    GANTACT
                </h1>
            </div>

            <div className="hidden md:block">
                <h2 className="text-lg font-semibold text-white tracking-tight">ダッシュボード</h2>
                <p className="text-xs text-gray-400">資金繰りと案件の進捗を一目で把握</p>
            </div>

            <div className="flex items-center gap-2 ml-auto">
                <button
                    onClick={() => setShowReport(true)}
                    className="md:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-gray-200 transition-colors border border-white/[0.08]"
                    aria-label="レポートを表示"
                >
                    <PieChart className="w-3.5 h-3.5 text-blue-400" />
                    レポート
                </button>
                <button
                    onClick={() => setShowSettings(true)}
                    className="md:hidden p-2 rounded-full hover:bg-white/[0.06] transition-colors"
                    aria-label="設定"
                >
                    <Settings className="w-5 h-5 text-gray-300" />
                </button>
            </div>
        </div>
    );

    // 設定画面からのナビゲーション
    const handleSettingsNavigate = (page: 'dashboard' | 'report' | 'recurring' | 'clients') => {
        setShowSettings(false);
        switch (page) {
            case 'dashboard':
                // 既にダッシュボードにいるので何もしない
                break;
            case 'recurring':
                setShowRecurringSettings(true);
                break;
            case 'clients':
                setShowClientManagement(true);
                break;
            case 'report':
                setShowReport(true);
                break;
        }
    };

    // 設定画面
    if (showSettings) {
        return (
            <SettingsPage
                onBack={() => setShowSettings(false)}
                onNavigate={handleSettingsNavigate}
            />
        );
    }

    // 取引先管理画面
    if (showClientManagement) {
        return (
            <ClientManagementPage
                onBack={() => setShowClientManagement(false)}
                clients={clients}
                onCreateClient={handleCreateClient}
                onUpdateClient={updateClient}
                onDeleteClient={deleteClient}
                onReorderClients={handleReorderClients}
            />
        );
    }

    // 定期取引設定画面
    if (showRecurringSettings) {
        return (
            <RecurringSettings onBack={() => setShowRecurringSettings(false)} />
        );
    }

    // レポート画面
    if (showReport) {
        return (
            <ReportPage
                onBack={() => setShowReport(false)}
                transactions={displayTransactions}
                clients={clients}
                projects={projects}
                cashCalibration={cashCalibration}
                onUpdateCalibration={handleUpdateCalibration}
                monthlyGoal={monthlyGoal}
                onUpdateMonthlyGoal={handleUpdateMonthlyGoal}
                onSelectProject={(project) => {
                    setShowReport(false);
                    setDetailProjectId(project.id);
                }}
                onSelectTransaction={(tx) => {
                    setShowReport(false);
                    handleEditTransaction(tx);
                }}
                onSettleTransaction={handleToggleSettle}
            />
        );
    }

    return (
        <AppLayout sidebar={sidebarContent} header={headerContent} mood={ambientMood}>
            {/* メインコンテンツ */}
            <div className="space-y-4 max-w-5xl mx-auto pb-20 md:pb-24">
                {/* 今日の状況＆ワンタップ消込フィード */}
                <DailyPulse
                    transactions={displayTransactions}
                    clients={clients}
                    projects={projects}
                    cashCalibration={cashCalibration}
                    onUpdateCalibration={handleUpdateCalibration}
                    monthlyGoal={monthlyGoal}
                    loading={transactionsLoading}
                    isFocusMode={isFocusMode}
                    onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
                    onSettleTransaction={handleToggleSettle}
                    onOpenTransaction={handleEditTransaction}
                    onOpenProject={(project) => setDetailProjectId(project.id)}
                    onOpenReport={() => setShowReport(true)}
                    onQuickPreset={(preset) => {
                        setFormInitialDate(new Date());
                        setEditingTransaction(null);
                        setTransactionClient(null);
                        setTxPreset(preset);
                        setIsTransactionFormOpen(true);
                    }}
                />

                {!isFocusMode && (
                    <>
                        {/* すべての画面サイズで CalendarContainer を使用（週/月切り替え付） */}
                        <CalendarContainer
                            projects={projects}
                            transactions={displayTransactions}
                            clients={clients}
                            calendarTransactions={mapTransactionsForCalendar(displayTransactions, viewMode)}
                            onDateClick={handleDateClick}
                            onDateDoubleClick={handleDateDoubleClick}
                            onProjectClick={(project) => setDetailProjectId(project.id)}
                            onProjectCopy={handleCopyProject}
                            onTransactionClick={handleEditTransaction}
                            onTransactionDelete={handleDeleteTransaction}
                            onBatchSettle={handleBatchSettle}
                            onOpenReport={() => setShowReport(true)}
                            // 日付詳細ポップアップの制御
                            openDetailSheet={isDetailSheetOpen}
                            detailDate={detailDate}
                            detailTransactions={detailTransactions}
                            onDetailOpenChange={setIsDetailSheetOpen}
                        />

                        {/* トランザクションリスト（重複サマリーを廃止しシンプルに） */}
                        <div className="mt-6">
                            <div className="flex items-center justify-between mb-3 px-1">
                                <h2 className="text-gray-400 text-sm font-medium flex items-center gap-2">
                                    <TrendingUp className="w-4 h-4" />
                                    {viewMode === 'accrual' ? '直近の発生予定' : viewMode === 'cash' ? '直近の入出金予定' : '直近の取引'}
                                    {transactionsLoading && (
                                        <span className="text-xs text-primary-400">読み込み中...</span>
                                    )}
                                </h2>
                                <span className="hidden md:inline text-xs text-gray-500 tabular-nums">
                                    今月の入金予測: ¥{cashInTotal.toNumber().toLocaleString()}
                                </span>
                            </div>
                            <TransactionList
                                transactions={displayTransactions.slice(0, 10)}
                                loading={transactionsLoading}
                                emptyText="まだ取引がありません。右下の＋ボタンから登録できます"
                                onEdit={handleEditTransaction}
                                onDelete={handleDeleteTransaction}
                            />
                        </div>
                    </>
                )}
            </div>

            {/* FAB (Floating Action Button) */}
            <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                    if (viewMode === 'project') {
                        setEditingProject(undefined);
                        setIsCopyMode(false);
                        setIsProjectWizardOpen(true);
                    } else {
                        // 編集ではなく新規作成なのでClient情報などはクリアして、
                        // カレンダーで選択されている日付を初期値としてセット
                        setFormInitialDate(selectedDate);
                        setEditingTransaction(null);
                        setTransactionClient(null);
                        setIsTransactionFormOpen(true);
                    }
                }}
                aria-label="新規登録"
                className="fixed bottom-6 right-6 md:bottom-10 md:right-10 w-14 h-14 bg-gradient-to-br from-primary-400 to-primary-600 rounded-full shadow-xl shadow-primary-500/30 ring-1 ring-white/25 flex items-center justify-center text-white z-20 transition-shadow hover:shadow-primary-500/45"
            >
                <Plus className="w-7 h-7 stroke-[2.5]" />
            </motion.button>

            {/* Project Wizard */}
            <ProjectCreateWizard
                open={isProjectWizardOpen}
                onOpenChange={(open) => {
                    setIsProjectWizardOpen(open);
                    if (!open) {
                        setEditingProject(undefined);
                        setIsCopyMode(false);
                        setCreatedClientId(null);
                    }
                }}
                clients={clients}
                initialDate={selectedDate} // 選択中の日付を初期値に
                initialClientId={createdClientId || undefined} // 新規作成戻り用
                initialProject={editingProject}
                isCopyMode={isCopyMode}
                onSubmit={handleSaveProject}
                onCreateClient={() => {
                    setIsProjectWizardOpen(false);
                    setReturnToProjectWizard(true); // 戻ってくることを記録
                    // 少し待ってから開く（ドロワー被り防止）
                    setTimeout(() => setIsClientFormOpen(true), 40);
                }}
            />

            {/* Sheets */}
            <TransactionForm
                open={isTransactionFormOpen}
                onOpenChange={(open) => {
                    setIsTransactionFormOpen(open);
                    if (!open) {
                        setEditingTransaction(null);
                        setTransactionClient(null);
                        setTxPreset(null);
                        if (returnToProjectId) {
                            const targetId = returnToProjectId;
                            setReturnToProjectId(null);
                            setTimeout(() => setDetailProjectId(targetId), 40);
                        }
                    }
                }}
                onSubmit={handleFormSubmit}
                clients={clients}
                projects={projects}
                transactions={displayTransactions}
                onOpenClientSheet={(currentType) => {
                    setClientSheetDefaultFilter(
                        currentType === 'expense' ? 'vendor' : currentType === 'income' ? 'customer' : 'all'
                    );
                    setIsClientSheetOpen(true);
                }}
                onClearClient={() => setTransactionClient(null)}
                initialDate={formInitialDate}
                initialPreset={txPreset}
                selectedClient={transactionClient}
                initialTransaction={editingTransaction}
                onDelete={handleDeleteTransaction}
                onCancel={handleCancelTransaction}
            />

            <ClientSheet
                open={isClientSheetOpen}
                onOpenChange={setIsClientSheetOpen}
                clients={clients}
                defaultFilter={clientSheetDefaultFilter}
                onSelect={(client) => {
                    setTransactionClient(client);
                    setIsClientSheetOpen(false);
                }}
                onCreateNew={() => {
                    setEditingClient(null);
                    setIsClientSheetOpen(false);
                    setTimeout(() => setIsClientFormOpen(true), 40);
                }}
                onEdit={handleEditClient}
                onDelete={handleDeleteClient}
                onReorder={handleReorderClients}
            />

            <ClientFormSheet
                open={isClientFormOpen}
                onOpenChange={(open) => {
                    setIsClientFormOpen(open);
                    if (!open) setEditingClient(null);
                }}
                onSubmit={handleCreateClient}
                initialClient={editingClient}
                defaultClientType={clientSheetDefaultFilter === 'vendor' ? 'vendor' : 'customer'}
            />

            <ConfirmDrawer
                open={!!transactionToDelete}
                onOpenChange={(open) => !open && setTransactionToDelete(null)}
                title="取引を削除しますか？"
                description={
                    transactionToDelete?.id.startsWith('project-virtual-')
                        ? "この取引は案件そのものです。削除すると、案件情報が完全に削除されます。"
                        : "この操作は取り消せません。本当に削除してもよろしいですか？"
                }
                confirmLabel="削除する"
                variant="destructive"
                onConfirm={executeDeleteTransaction}
            />

            <ConfirmDrawer
                open={!!clientToDelete}
                onOpenChange={(open) => !open && setClientToDelete(null)}
                title={`「${clientToDelete?.name}」を削除しますか？`}
                description="この取引先に紐づく未消込のトランザクションも同時に削除される可能性があります。"
                confirmLabel="削除する"
                variant="destructive"
                onConfirm={executeDeleteClient}
            />

            <ProjectDetailSheet
                open={!!detailProject}
                onOpenChange={(open) => !open && setDetailProjectId(null)}
                project={detailProject}
                transactions={displayTransactions}
                clients={clients}
                onAddExpense={(projectId) => {
                    const targetProject = projects.find((p) => p.id === projectId);
                    const projectDefaultDate = targetProject?.endDate || targetProject?.startDate || new Date();
                    setDetailProjectId(null);
                    setReturnToProjectId(projectId);
                    setFormInitialDate(projectDefaultDate);
                    setEditingTransaction(null);
                    setTransactionClient(null);
                    setTxPreset({ type: 'expense', memo: '外注費', projectId });
                    setIsTransactionFormOpen(true);
                }}
                onEditProject={(project) => {
                    setDetailProjectId(null);
                    handleEditProject(project);
                }}
                onCopyProject={(project) => {
                    setDetailProjectId(null);
                    handleCopyProject(project);
                }}
                onDeleteProject={(project) => {
                    setDetailProjectId(null);
                    setProjectToDelete(project);
                }}
                onStatusChange={async (project, status) => {
                    try {
                        await updateProjectStatus(project.id, status);
                        haptic('success');
                        toast.success('案件ステータスを更新しました');
                    } catch {
                        haptic('error');
                        toast.error('ステータスの更新に失敗しました');
                    }
                }}
                onTransactionClick={(tx) => {
                    if (tx.projectId) {
                        setReturnToProjectId(tx.projectId);
                    }
                    setDetailProjectId(null);
                    handleEditTransaction(tx, { direct: true });
                }}
            />

            <ConfirmDrawer
                open={!!projectToDelete}
                onOpenChange={(open) => !open && setProjectToDelete(null)}
                title={`「${projectToDelete?.title}」を削除しますか？`}
                description="この案件に紐づく入金予定・経費データもすべて削除されます。"
                confirmLabel="削除する"
                variant="destructive"
                onConfirm={async () => {
                    if (!projectToDelete) return;
                    try {
                        await deleteProject(projectToDelete.id, true);
                        haptic('success');
                        toast.success('案件を削除しました');
                    } catch {
                        haptic('error');
                        toast.error('案件の削除に失敗しました');
                    } finally {
                        setProjectToDelete(null);
                    }
                }}
            />
        </AppLayout>
    );
}
