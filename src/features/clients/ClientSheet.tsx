import { useState, useMemo, useEffect } from 'react';
import { Drawer } from 'vaul';
import { Search, Plus, Building2, Pencil, Trash2, GripVertical, X, Check } from 'lucide-react';
import { motion, Reorder, useDragControls } from 'framer-motion';
import { cn } from '../../lib/utils';
import { formatPaymentCycle } from '../../lib/settlement';
import type { Client, ClientType } from '../../types';
import { Button } from '../../components/ui';

type ClientFilter = 'all' | 'customer' | 'vendor';

const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
    customer: '得意先',
    vendor: '支払先',
    both: '共通',
};

const CLIENT_TYPE_BADGE_STYLES: Record<ClientType, string> = {
    customer: 'bg-income/15 text-income',
    vendor: 'bg-expense/15 text-expense',
    both: 'bg-primary-500/15 text-primary-400',
};

interface ClientSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    clients: Client[];
    onSelect: (client: Client) => void;
    onCreateNew?: () => void;
    onEdit?: (client: Client) => void;
    onDelete?: (client: Client) => void;
    onReorder?: (orderedIds: string[]) => void;
    defaultFilter?: ClientFilter;
}

export function ClientSheet({
    open,
    onOpenChange,
    clients,
    onSelect,
    onCreateNew,
    onEdit,
    onDelete,
    onReorder,
    defaultFilter = 'all',
}: ClientSheetProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [filterType, setFilterType] = useState<ClientFilter>(defaultFilter);
    const [isEditMode, setIsEditMode] = useState(false);
    const [orderedClients, setOrderedClients] = useState<Client[]>([]);

    // クライアントリストが変わったらローカルステートを更新
    useEffect(() => {
        setOrderedClients(clients);
    }, [clients]);

    // シートを開くたびに初期フィルタを同期
    useEffect(() => {
        if (open) {
            setFilterType(defaultFilter);
            setSearchQuery('');
        }
    }, [open, defaultFilter]);

    const filteredClients = useMemo(() => {
        let list = orderedClients;
        if (filterType === 'customer') {
            list = list.filter(c => !c.clientType || c.clientType === 'customer' || c.clientType === 'both');
        } else if (filterType === 'vendor') {
            list = list.filter(c => c.clientType === 'vendor' || c.clientType === 'both');
        }
        if (!searchQuery) return list;
        const query = searchQuery.toLowerCase();
        return list.filter(client =>
            client.name.toLowerCase().includes(query)
        );
    }, [orderedClients, searchQuery, filterType]);

    const handleReorder = (newOrder: Client[]) => {
        setOrderedClients(newOrder);
    };

    const handleSaveOrder = async () => {
        if (onReorder) {
            await onReorder(orderedClients.map(c => c.id));
        }
        setIsEditMode(false);
    };

    const handleCancelEdit = () => {
        setOrderedClients(clients);
        setIsEditMode(false);
    };

    return (
        <Drawer.Root open={open} onOpenChange={onOpenChange} dismissible={false} handleOnly={true}>
            <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 bg-black/50 z-40" />
                <Drawer.Content className="fixed bottom-0 left-0 right-0 z-50 outline-none">
                    <div className="bg-surface-dark rounded-t-3xl max-h-[85dvh] flex flex-col">
                        {/* ハンドル - ここだけがドラッグ可能 */}
                        <div className="flex justify-center py-4 cursor-grab active:cursor-grabbing group">
                            <Drawer.Handle className="w-12 h-1.5 bg-gray-600 group-hover:bg-gray-500 group-active:bg-primary-500 rounded-full transition-colors shadow-sm" />
                        </div>

                        {/* ヘッダー */}
                        <div className="px-6 pb-4">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-xl font-semibold text-white">
                                    {isEditMode ? '取引先を編集' : '取引先を選択'}
                                </h2>
                                <div className="flex items-center gap-2">
                                    {!isEditMode && onEdit && (
                                        <button
                                            onClick={() => setIsEditMode(true)}
                                            className="text-sm text-primary-400 hover:text-primary-300 py-2 px-1"
                                        >
                                            編集
                                        </button>
                                    )}
                                    <button
                                        onClick={() => onOpenChange(false)}
                                        className="p-2 rounded-full hover:bg-surface-light transition-colors"
                                    >
                                        <X className="w-6 h-6 text-gray-400" />
                                    </button>
                                </div>
                            </div>

                            {/* 検索バー＆区分フィルタ（編集モードでない場合のみ） */}
                            {!isEditMode && (
                                <div className="space-y-3">
                                    <div className="relative">
                                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
                                        <input
                                            type="text"
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            placeholder="取引先・支払先を検索..."
                                            className="w-full pl-12 pr-4 py-3 bg-surface rounded-xl text-white placeholder-gray-500 outline-none focus:ring-2 focus:ring-primary-500"
                                        />
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5 bg-surface p-1 rounded-xl">
                                        {([
                                            { id: 'all', label: 'すべて' },
                                            { id: 'customer', label: '得意先（売上）' },
                                            { id: 'vendor', label: '支払先（経費）' },
                                        ] as const).map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setFilterType(tab.id)}
                                                className={cn(
                                                    'py-1.5 px-2 rounded-lg text-xs font-medium transition-colors',
                                                    filterType === tab.id
                                                        ? 'bg-primary-600 text-white'
                                                        : 'text-gray-400 hover:text-white'
                                                )}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* 編集モードの説明 */}
                            {isEditMode && (
                                <p className="text-sm text-gray-400">
                                    ドラッグで並べ替え、アイコンで編集・削除
                                </p>
                            )}
                        </div>

                        {/* リスト */}
                        <div className="flex-1 overflow-y-auto px-4 pb-safe overscroll-y-contain touch-pan-y">
                            {/* 新規作成ボタン（編集モードでない場合のみ） */}
                            {onCreateNew && !isEditMode && (
                                <button
                                    onClick={onCreateNew}
                                    className="w-full flex items-center gap-3 p-4 mb-2 bg-primary-600/20 rounded-xl text-primary-400 hover:bg-primary-600/30 transition-colors"
                                >
                                    <Plus className="w-5 h-5" />
                                    <span className="font-medium">新しい取引先を登録</span>
                                </button>
                            )}

                            {/* 取引先リスト */}
                            {filteredClients.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-12 text-gray-500">
                                    <Building2 className="w-12 h-12 mb-3 opacity-50" />
                                    <p className="text-sm">
                                        {searchQuery ? '該当する取引先がありません' : '取引先が登録されていません'}
                                    </p>
                                </div>
                            ) : isEditMode ? (
                                // 編集モード: ドラッグで並べ替え可能
                                <Reorder.Group
                                    axis="y"
                                    values={orderedClients}
                                    onReorder={handleReorder}
                                    className="space-y-2"
                                >
                                    {orderedClients.map((client) => (
                                        <ClientEditItem
                                            key={client.id}
                                            client={client}
                                            onEdit={() => onEdit?.(client)}
                                            onDelete={() => onDelete?.(client)}
                                        />
                                    ))}
                                </Reorder.Group>
                            ) : (
                                // 通常モード: 選択のみ
                                <div className="space-y-2">
                                    {filteredClients.map((client, index) => (
                                        <motion.button
                                            key={client.id}
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: index * 0.05 }}
                                            onClick={() => {
                                                onSelect(client);
                                                onOpenChange(false);
                                            }}
                                            className="w-full flex items-center gap-4 p-4 bg-surface-light rounded-xl text-left hover:bg-surface transition-colors"
                                        >
                                            <div className="w-10 h-10 bg-surface rounded-xl flex items-center justify-center">
                                                <Building2 className="w-5 h-5 text-gray-400" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-white font-medium truncate">
                                                        {client.name}
                                                    </p>
                                                    <span className={cn(
                                                        'text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0',
                                                        CLIENT_TYPE_BADGE_STYLES[client.clientType || 'customer']
                                                    )}>
                                                        {CLIENT_TYPE_LABELS[client.clientType || 'customer']}
                                                    </span>
                                                </div>
                                                <p className="text-gray-500 text-sm truncate">
                                                    {formatPaymentCycle(
                                                        client.closingDay,
                                                        client.paymentMonthOffset,
                                                        client.paymentDay,
                                                        client.isImmediateSettlement
                                                    )}
                                                </p>
                                            </div>
                                        </motion.button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* 編集モードのボタン */}
                        {isEditMode && (
                            <div className="px-6 py-4 grid grid-cols-2 gap-3 border-t border-white/5">
                                <button
                                    onClick={handleCancelEdit}
                                    className="h-12 rounded-xl bg-surface-light text-gray-400 flex items-center justify-center gap-2 font-medium hover:bg-surface transition-colors"
                                >
                                    <X className="w-5 h-5" />
                                    キャンセル
                                </button>
                                <button
                                    onClick={handleSaveOrder}
                                    className="h-12 rounded-xl bg-primary-500 text-white flex items-center justify-center gap-2 font-medium hover:bg-primary-600 transition-colors"
                                >
                                    <Check className="w-5 h-5" />
                                    保存
                                </button>
                            </div>
                        )}
                    </div>
                </Drawer.Content>
            </Drawer.Portal>
        </Drawer.Root>
    );
}

// 編集モード用のドラッグ可能なアイテム
interface ClientEditItemProps {
    client: Client;
    onEdit: () => void;
    onDelete: () => void;
}

function ClientEditItem({ client, onEdit, onDelete }: ClientEditItemProps) {
    const controls = useDragControls();

    return (
        <Reorder.Item
            value={client}
            dragListener={false}
            dragControls={controls}
            className="w-full flex items-center gap-3 p-4 bg-surface-light rounded-xl"
        >
            {/* ドラッグハンドル */}
            <button
                onPointerDown={(e) => controls.start(e)}
                className="touch-none cursor-grab active:cursor-grabbing p-1"
            >
                <GripVertical className="w-5 h-5 text-gray-500" />
            </button>

            {/* アイコン */}
            <div className="w-10 h-10 bg-surface rounded-xl flex items-center justify-center">
                <Building2 className="w-5 h-5 text-gray-400" />
            </div>

            {/* 名前 */}
            <div className="flex-1 min-w-0">
                <p className="text-white font-medium truncate">{client.name}</p>
                <p className="text-gray-500 text-sm truncate">
                    {formatPaymentCycle(client.closingDay, client.paymentMonthOffset, client.paymentDay, client.isImmediateSettlement)}
                </p>
            </div>

            {/* アクションボタン */}
            <div className="flex items-center gap-2">
                <button
                    onClick={onEdit}
                    className="p-2 rounded-lg bg-primary-500/20 text-primary-400 hover:bg-primary-500/30 transition-colors"
                >
                    <Pencil className="w-4 h-4" />
                </button>
                <button
                    onClick={onDelete}
                    className="p-2 rounded-lg bg-expense/20 text-expense hover:bg-expense/30 transition-colors"
                >
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>
        </Reorder.Item>
    );
}

// 取引先新規作成/編集フォーム
interface ClientFormProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: Omit<Client, 'id' | 'uid' | 'createdAt'>) => Promise<void>;
    initialClient?: Client | null;
    defaultClientType?: ClientType;
}

export function ClientFormSheet({
    open,
    onOpenChange,
    onSubmit,
    initialClient = null,
    defaultClientType = 'customer',
}: ClientFormProps) {
    const [name, setName] = useState('');
    const [clientType, setClientType] = useState<ClientType>(defaultClientType);
    const [isImmediateSettlement, setIsImmediateSettlement] = useState(false);
    const [closingDay, setClosingDay] = useState<number>(99);
    const [paymentMonthOffset, setPaymentMonthOffset] = useState<number>(1);
    const [paymentDay, setPaymentDay] = useState<number>(99);

    const [isSubmitting, setIsSubmitting] = useState(false);

    const isEditing = !!initialClient;

    // 編集モード時の初期値セット
    useEffect(() => {
        if (open) {
            if (initialClient) {
                setName(initialClient.name);
                setClientType(initialClient.clientType || 'customer');
                setIsImmediateSettlement(Boolean(initialClient.isImmediateSettlement));
                setClosingDay(initialClient.closingDay);
                setPaymentMonthOffset(initialClient.paymentMonthOffset);
                setPaymentDay(initialClient.paymentDay);
            } else {
                setName('');
                setClientType(defaultClientType);
                setIsImmediateSettlement(defaultClientType === 'vendor');
                setClosingDay(99);
                setPaymentMonthOffset(1);
                setPaymentDay(99);
            }
        }
    }, [open, initialClient, defaultClientType]);

    const handleSubmit = async () => {
        if (!name.trim() || isSubmitting) return;

        setIsSubmitting(true);
        try {
            await onSubmit({
                name: name.trim(),
                clientType,
                isImmediateSettlement,
                closingDay,
                paymentMonthOffset,
                paymentDay,
            });

            // 成功時のリセットは親コンポーネントがフォームを再度開くときに行われるため
            // ここでは明示的にリセットしなくても良いが、念のため
            setName('');
            setClientType(defaultClientType);
            setIsImmediateSettlement(false);
            setClosingDay(99);
            setPaymentMonthOffset(1);
            setPaymentDay(99);

            // onOpenChange(false) は親コンポーネント（Dashboard）の責務（成功時に閉じる）なので削除
        } catch (error) {
            console.error('Submit error:', error);
            // エラー時はフォームを開いたままにする（ユーザーが修正できるように）
        } finally {
            setIsSubmitting(false);
        }
    };

    const dayOptions = [
        { value: 1, label: '1日' },
        { value: 5, label: '5日' },
        { value: 10, label: '10日' },
        { value: 15, label: '15日' },
        { value: 20, label: '20日' },
        { value: 25, label: '25日' },
        { value: 99, label: '月末' },
    ];

    const monthOptions = [
        { value: 0, label: '当月' },
        { value: 1, label: '翌月' },
        { value: 2, label: '翌々月' },
        { value: 3, label: '3ヶ月後' },
    ];

    return (
        <Drawer.Root open={open} onOpenChange={onOpenChange} dismissible={false} handleOnly={true}>
            <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 bg-black/50 z-40" />
                <Drawer.Content
                    className="fixed bottom-0 left-0 right-0 z-50 outline-none"
                >
                    <div className="bg-surface-dark rounded-t-3xl max-h-[85dvh] flex flex-col">
                        {/* ハンドル - ここだけがドラッグ可能 */}
                        <div className="flex justify-center py-4 cursor-grab active:cursor-grabbing group">
                            <Drawer.Handle className="w-12 h-1.5 bg-gray-600 group-hover:bg-gray-500 group-active:bg-primary-500 rounded-full transition-colors shadow-sm" />
                        </div>

                        {/* ヘッダー */}
                        <div className="px-6 pb-4">
                            <div className="flex items-center justify-between">
                                <h2 className="text-xl font-semibold text-white">
                                    {isEditing ? '取引先を編集' : '新しい取引先'}
                                </h2>
                                <button
                                    onClick={() => onOpenChange(false)}
                                    className="p-2 rounded-full hover:bg-surface-light transition-colors"
                                >
                                    <X className="w-6 h-6 text-gray-400" />
                                </button>
                            </div>
                        </div>

                        {/* フォーム */}
                        <div className="flex-1 overflow-y-auto px-6 pb-safe space-y-6 overscroll-y-contain touch-pan-y">
                            {/* 区分 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-400 mb-2">
                                    区分
                                </label>
                                <div className="grid grid-cols-3 gap-2">
                                    {([
                                        { value: 'customer', label: '得意先（売上）' },
                                        { value: 'vendor', label: '支払先（経費）' },
                                        { value: 'both', label: '両方・口座等' },
                                    ] as const).map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => setClientType(option.value)}
                                            className={cn(
                                                'py-2.5 px-2 rounded-xl text-xs font-medium transition-colors',
                                                clientType === option.value
                                                    ? 'bg-primary-600 text-white'
                                                    : 'bg-surface-light text-gray-300'
                                            )}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 名前 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-400 mb-2">
                                    {clientType === 'vendor' ? '支払先名' : '取引先名'}
                                </label>
                                <input
                                    type="text"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder={clientType === 'vendor' ? '外注先・カード会社など' : '株式会社〇〇'}
                                    className="w-full px-4 py-3 bg-surface rounded-xl text-white placeholder-gray-500 outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>

                            {/* 決済サイクルモード */}
                            <div>
                                <label className="block text-sm font-medium text-gray-400 mb-2">
                                    決済タイミング
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsImmediateSettlement(false)}
                                        className={cn(
                                            'py-2.5 px-3 rounded-xl text-sm font-medium transition-colors',
                                            !isImmediateSettlement
                                                ? 'bg-primary-600 text-white'
                                                : 'bg-surface-light text-gray-300'
                                        )}
                                    >
                                        締日・支払日で計算
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsImmediateSettlement(true)}
                                        className={cn(
                                            'py-2.5 px-3 rounded-xl text-sm font-medium transition-colors',
                                            isImmediateSettlement
                                                ? 'bg-primary-600 text-white'
                                                : 'bg-surface-light text-gray-300'
                                        )}
                                    >
                                        即日払い（同日）
                                    </button>
                                </div>
                            </div>

                            {!isImmediateSettlement && (
                                <>
                                    {/* 締日 */}
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            締日
                                        </label>
                                        <div className="grid grid-cols-4 gap-2">
                                            {dayOptions.map(option => (
                                                <button
                                                    key={option.value}
                                                    onClick={() => setClosingDay(option.value)}
                                                    className={cn(
                                                        'py-2 px-3 rounded-xl text-sm font-medium transition-colors',
                                                        closingDay === option.value
                                                            ? 'bg-primary-600 text-white'
                                                            : 'bg-surface-light text-gray-300'
                                                    )}
                                                >
                                                    {option.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 支払月 */}
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            支払月
                                        </label>
                                        <div className="grid grid-cols-4 gap-2">
                                            {monthOptions.map(option => (
                                                <button
                                                    key={option.value}
                                                    onClick={() => setPaymentMonthOffset(option.value)}
                                                    className={cn(
                                                        'py-2 px-3 rounded-xl text-sm font-medium transition-colors',
                                                        paymentMonthOffset === option.value
                                                            ? 'bg-primary-600 text-white'
                                                            : 'bg-surface-light text-gray-300'
                                                    )}
                                                >
                                                    {option.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 支払日 */}
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            支払日
                                        </label>
                                        <div className="grid grid-cols-4 gap-2">
                                            {dayOptions.map(option => (
                                                <button
                                                    key={option.value}
                                                    onClick={() => setPaymentDay(option.value)}
                                                    className={cn(
                                                        'py-2 px-3 rounded-xl text-sm font-medium transition-colors',
                                                        paymentDay === option.value
                                                            ? 'bg-primary-600 text-white'
                                                            : 'bg-surface-light text-gray-300'
                                                    )}
                                                >
                                                    {option.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            )}

                            {/* プレビュー */}
                            <div className="bg-surface rounded-xl p-4">
                                <p className="text-gray-400 text-sm mb-1">
                                    {clientType === 'vendor' ? '支払サイクル' : '入金サイクル'}
                                </p>
                                <p className="text-white font-medium">
                                    {formatPaymentCycle(closingDay, paymentMonthOffset, paymentDay, isImmediateSettlement)}
                                </p>
                            </div>

                            {/* 保存ボタン */}
                            <div className="pt-2 pb-4 flex gap-3">
                                <Button
                                    variant="secondary"
                                    onClick={() => onOpenChange(false)}
                                    size="lg"
                                    className="flex-1 border-white/10 text-gray-300 hover:bg-white/5"
                                >
                                    キャンセル
                                </Button>
                                <Button
                                    onClick={handleSubmit}
                                    disabled={!name.trim() || isSubmitting}
                                    size="lg"
                                    className="flex-[2]"
                                >
                                    {isEditing ? '更新' : '保存'}
                                </Button>
                            </div>
                        </div>
                    </div>
                </Drawer.Content>
            </Drawer.Portal>
        </Drawer.Root>
    );
}

export default ClientSheet;
