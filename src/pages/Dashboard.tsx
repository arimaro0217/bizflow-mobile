import { useState, useMemo } from 'react';
import { isSameMonth, startOfMonth } from 'date-fns';
import { Plus, Settings, Wallet, LayoutDashboard, LogOut, TrendingUp, PieChart, Repeat, CheckCircle, AlertCircle } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import { motion } from 'framer-motion';
import { useAuth } from '../features/auth';
import { TransactionList } from '../features/calendar';
import { CalendarContainer } from '../features/dashboard/CalendarContainer';
import { ClientSheet, ClientFormSheet } from '../features/clients';
import { TransactionForm } from '../features/transactions';
import { ToggleSwitch, Skeleton, ConfirmDrawer } from '../components/ui';
import { useAppStore } from '../stores/appStore';
import { ProjectCreateWizard } from '../features/projects/components/ProjectCreateWizard';
import { useTransactions, useClients, type CreateTransactionInput, type CreateClientInput, useHaptic, useProjectOperations } from '../hooks';
import type { Client, Transaction, ClientFormData, ProjectColor, Project } from '../types';
import RecurringSettings from './RecurringSettings';
import SettingsPage from './SettingsPage';
import ClientManagementPage from './ClientManagementPage';
import { mapTransactionsForCalendar, getDisplayDate, filterTransactionsByDate } from '../lib/transactionHelpers';
import { convertProjectToTransaction } from '../lib/projectHelpers';
import Decimal from 'decimal.js';
import { toast } from 'sonner';

export default function Dashboard() {
    const { user, signOut } = useAuth();
    const {
        viewMode,
        toggleViewMode,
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
    const [isProjectWizardOpen, setIsProjectWizardOpen] = useState(false);
    const [isCopyMode, setIsCopyMode] = useState(false);
    const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);
    const [clientToDelete, setClientToDelete] = useState<Client | null>(null);

    // ウィザードからの取引先作成フロー制御用
    const [returnToProjectWizard, setReturnToProjectWizard] = useState(false);
    const [createdClientId, setCreatedClientId] = useState<string | null>(null);

    // 取引フォーム用の初期日付ステート
    const [formInitialDate, setFormInitialDate] = useState(new Date());

    // Firestoreからリアルタイムでデータを取得
    const { transactions, loading: transactionsLoading, addTransaction, updateTransaction, deleteTransaction } = useTransactions(user?.uid);
    const { clients, addClient, updateClient, deleteClient, updateClientsOrder } = useClients(user?.uid);
    const { projects, createProject, updateProject, deleteProject } = useProjectOperations(user?.uid);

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

        // Firestoreの取引データと仮想データを統合し、日付の降順でソート
        return [...transactions, ...virtualTransactions].sort((a: Transaction, b: Transaction) => {
            const dateA = a.transactionDate || new Date(0);
            const dateB = b.transactionDate || new Date(0);
            return dateB.getTime() - dateA.getTime();
        });
    }, [transactions, projects]);

    // 日付詳細ポップアップに表示するトランザクションを常に最新データから導出
    const detailTransactions = useMemo(() => {
        if (!detailDate) return [];
        return filterTransactionsByDate(displayTransactions, detailDate, viewMode);
    }, [displayTransactions, detailDate, viewMode]);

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
                ...(data.clientId && { clientId: data.clientId }),
                ...(data.memo && { memo: data.memo }),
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

    const handleEditTransaction = (transaction: Transaction) => {
        // 案件仮想トランザクションかチェック
        if (transaction.id.startsWith('project-virtual-')) {
            const project = projects.find(p => p.id === transaction.projectId);
            if (project) {
                handleEditProject(project);
            }
            return;
        }

        // ポップアップを開いた状態から編集に入ったか記録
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
        setTimeout(() => setIsClientFormOpen(true), 200);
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
            .reduce((sum: Decimal, t: Transaction) => sum.plus(t.amount || '0'), new Decimal(0));
    }, [displayTransactions, currentMonth, viewMode]);

    const expenseTotal = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        return displayTransactions
            .filter((t: Transaction) => {
                const date = getDisplayDate(t, viewMode);
                return t.type === 'expense' && date && isSameMonth(date, monthStart);
            })
            .reduce((sum: Decimal, t: Transaction) => sum.plus(t.amount || '0'), new Decimal(0));
    }, [displayTransactions, currentMonth, viewMode]);

    // 入金予測（決済日が表示月の収入）
    const cashInTotal = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        return displayTransactions
            .filter((t: Transaction) => t.type === 'income' && t.settlementDate && isSameMonth(t.settlementDate, monthStart))
            .reduce((sum: Decimal, t: Transaction) => sum.plus(t.amount || '0'), new Decimal(0));
    }, [displayTransactions, currentMonth]);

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
                <button className="w-full flex items-center gap-3 px-4 py-3 text-gray-400 hover:bg-white/5 rounded-xl font-medium transition-colors">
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
            <h1 className="text-xl font-bold text-white md:hidden">GANTACT</h1>

            <div className="hidden md:block">
                <h2 className="text-lg font-semibold text-white">ダッシュボード</h2>
                <p className="text-xs text-gray-400">資金繰りの状況を一目で確認できます</p>
            </div>

            <div className="flex items-center gap-4 ml-auto">
                <ToggleSwitch
                    checked={viewMode === 'cash'}
                    onChange={toggleViewMode}
                    leftLabel="発生"
                    rightLabel="入金"
                />
                <button
                    onClick={() => setShowSettings(true)}
                    className="md:hidden p-2 rounded-full hover:bg-surface-light transition-colors"
                >
                    <Settings className="w-6 h-6 text-gray-400" />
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
                // TODO: レポート画面実装時に追加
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

    return (
        <AppLayout sidebar={sidebarContent} header={headerContent}>
            {/* メインコンテンツ */}
            <div className="space-y-4 max-w-5xl mx-auto pb-20 md:pb-24">
                {/* すべての画面サイズで CalendarContainer を使用（週/月切り替え付） */}
                <CalendarContainer
                    projects={projects}
                    transactions={displayTransactions}
                    clients={clients}
                    calendarTransactions={mapTransactionsForCalendar(displayTransactions, viewMode)}
                    onDateClick={handleDateClick}
                    onDateDoubleClick={handleDateDoubleClick}
                    onProjectClick={handleEditProject}
                    onProjectCopy={handleCopyProject}
                    onTransactionClick={handleEditTransaction}
                    onTransactionDelete={handleDeleteTransaction}
                    // 日付詳細ポップアップの制御
                    openDetailSheet={isDetailSheetOpen}
                    detailDate={detailDate}
                    detailTransactions={detailTransactions}
                    onDetailOpenChange={setIsDetailSheetOpen}
                />

                {/* PC: リスト+サマリー */}
                <div className="hidden md:block">

                    {/* トランザクションリスト + PCサマリー */}
                    <div className="grid grid-cols-2 gap-6 mt-6">
                        <div>
                            <h2 className="text-gray-400 text-sm font-medium mb-4 px-1 flex items-center gap-2">
                                <TrendingUp className="w-4 h-4" />
                                {viewMode === 'accrual' ? '発生予定' : '入出金予定'}
                                {transactionsLoading && (
                                    <span className="text-xs text-primary-400">読み込み中...</span>
                                )}
                            </h2>
                            <TransactionList
                                transactions={displayTransactions}
                                loading={transactionsLoading}
                                onEdit={handleEditTransaction}
                                onDelete={handleDeleteTransaction}
                            />
                        </div>
                        {/* PC表示用のサマリー */}
                        <div className="p-6 bg-surface rounded-2xl border border-white/5 h-fit">
                            <h3 className="text-lg font-medium text-white mb-4">今月のサマリー</h3>
                            <div className="space-y-4">
                                {transactionsLoading ? (
                                    <>
                                        <Skeleton className="h-20 w-full rounded-xl" />
                                        <Skeleton className="h-20 w-full rounded-xl" />
                                        <Skeleton className="h-20 w-full rounded-xl" />
                                    </>
                                ) : (
                                    <>
                                        <div className="p-4 bg-surface-light rounded-xl border border-white/5">
                                            <p className="text-sm text-gray-400 mb-1">売上 (発生)</p>
                                            <p className="text-2xl font-bold text-income">
                                                ¥{incomeTotal.toNumber().toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="p-4 bg-surface-light rounded-xl border border-white/5">
                                            <p className="text-sm text-gray-400 mb-1">支出 (発生)</p>
                                            <p className="text-2xl font-bold text-expense">
                                                ¥{expenseTotal.toNumber().toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="p-4 bg-primary-500/10 rounded-xl border border-primary-500/20">
                                            <p className="text-sm text-primary-400 mb-1">入金予測 (決済)</p>
                                            <p className="text-2xl font-bold text-white">
                                                ¥{cashInTotal.toNumber().toLocaleString()}
                                            </p>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* FAB (Floating Action Button) */}
            <motion.button
                whileTap={{ scale: 0.9 }}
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
                className="fixed bottom-6 right-6 md:bottom-10 md:right-10 w-14 h-14 bg-primary-500 hover:bg-primary-600 rounded-full shadow-lg shadow-primary-500/30 flex items-center justify-center text-white z-20 transition-colors"
            >
                <Plus className="w-8 h-8" />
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
                    setTimeout(() => setIsClientFormOpen(true), 300);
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
                    }
                }}
                onSubmit={handleFormSubmit}
                clients={clients}
                onOpenClientSheet={() => setIsClientSheetOpen(true)}
                initialDate={formInitialDate}
                selectedClient={transactionClient}
                initialTransaction={editingTransaction}
                onDelete={handleDeleteTransaction}
                onCancel={handleCancelTransaction}
            />

            <ClientSheet
                open={isClientSheetOpen}
                onOpenChange={setIsClientSheetOpen}
                clients={clients}
                onSelect={(client) => {
                    setTransactionClient(client);
                    setIsClientSheetOpen(false);
                }}
                onCreateNew={() => {
                    setEditingClient(null);
                    setIsClientSheetOpen(false);
                    setTimeout(() => setIsClientFormOpen(true), 200);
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
        </AppLayout>
    );
}
