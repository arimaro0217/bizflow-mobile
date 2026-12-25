// =============================================================================
// useTransactions - Firestore取引データ操作フック
// =============================================================================
// 【設計】
// - データ構造: users/{uid}/transactions/{transactionId}
// - ユーザーIDを親にすることで、他人のデータが見えない構造
// - onSnapshot でリアルタイム同期
// - Repository パターンでUI層とデータ層を分離
// =============================================================================

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    collection,
    doc,
    addDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    orderBy,
    serverTimestamp,
    deleteField,
    type Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { commitInChunks, stripUndefined, type BatchOp } from '../lib/firestoreUtils';
import type { Transaction } from '../types';

// Firestoreから取得した生データの型
interface FirestoreTransaction {
    type: 'income' | 'expense';
    amount: string;
    taxRate: string;
    transactionDate: Timestamp | null;
    settlementDate: Timestamp | null;
    isSettled: boolean;
    clientId?: string;
    categoryId?: string;
    memo?: string;
    createdAt: Timestamp | null;
    updatedAt: Timestamp | null;
    // 定期取引の親子関係管理用
    recurringMasterId?: string;
    recurringInstanceDate?: Timestamp;
    isDetached?: boolean;
    // 案件連動用
    projectId?: string;
    isEstimate?: boolean;
}

// 新規作成時の入力データ型
export interface CreateTransactionInput {
    type: 'income' | 'expense';
    amount: string;
    taxRate: string;
    transactionDate: Date | null;
    settlementDate: Date | null;
    isSettled?: boolean;
    clientId?: string;
    categoryId?: string;
    memo?: string;
    projectId?: string;
    isEstimate?: boolean;
}

interface TransactionsState {
    /** 取引一覧 */
    transactions: Transaction[];
    /** 読み込み中フラグ */
    loading: boolean;
    /** エラー */
    error: Error | null;
}

interface TransactionsActions {
    /** 取引を追加 */
    addTransaction: (data: CreateTransactionInput) => Promise<string>;
    /** 取引を更新 */
    updateTransaction: (id: string, data: Partial<CreateTransactionInput>) => Promise<void>;
    /** 取引を削除 */
    deleteTransaction: (id: string) => Promise<void>;
    /** 複数取引の消込状態を一括更新 */
    batchUpdateSettled: (ids: string[], isSettled: boolean) => Promise<void>;
}

export type UseTransactionsReturn = TransactionsState & TransactionsActions;

/**
 * 取引データを管理するカスタムフック
 * 
 * @param uid - ログイン中のユーザーID
 * 
 * @example
 * ```tsx
 * const { user } = useAuth();
 * const { transactions, loading, addTransaction } = useTransactions(user?.uid);
 * ```
 */
export function useTransactions(uid: string | undefined): UseTransactionsReturn {
    const [state, setState] = useState<TransactionsState>({
        transactions: [],
        loading: true,
        error: null,
    });

    // コレクション参照
    const getCollectionRef = useCallback(() => {
        if (!uid) return null;
        return collection(db, 'users', uid, 'transactions');
    }, [uid]);

    // リアルタイム監視
    useEffect(() => {
        if (!uid) {
            return;
        }

        const collectionRef = getCollectionRef();
        if (!collectionRef) return;

        const q = query(collectionRef, orderBy('transactionDate', 'desc'));

        const unsubscribe = onSnapshot(
            q,
            (snapshot) => {
                const transactions: Transaction[] = snapshot.docs.map((doc) => {
                    const data = doc.data() as FirestoreTransaction;
                    return {
                        id: doc.id,
                        uid,
                        type: data.type,
                        amount: data.amount,
                        taxRate: data.taxRate,
                        transactionDate: data.transactionDate?.toDate() ?? null,
                        settlementDate: data.settlementDate?.toDate() ?? null,
                        isSettled: data.isSettled,
                        clientId: data.clientId,
                        categoryId: data.categoryId,
                        memo: data.memo,
                        createdAt: data.createdAt?.toDate() ?? null,
                        updatedAt: data.updatedAt?.toDate() ?? null,
                        // 定期取引フィールド
                        recurringMasterId: data.recurringMasterId,
                        recurringInstanceDate: data.recurringInstanceDate?.toDate(),
                        isDetached: data.isDetached,
                        // 案件連動フィールド
                        projectId: data.projectId,
                        isEstimate: data.isEstimate,
                    };
                });
                setState({ transactions, loading: false, error: null });
            },
            (error) => {
                console.error('Firestore監視エラー:', error);
                setState((prev) => ({
                    ...prev,
                    loading: false,
                    error: error instanceof Error ? error : new Error('データ取得に失敗しました'),
                }));
            }
        );

        return () => unsubscribe();
    }, [uid, getCollectionRef]);

    // 取引追加
    const addTransaction = useCallback(
        async (data: CreateTransactionInput): Promise<string> => {
            const collectionRef = getCollectionRef();
            if (!collectionRef || !uid) {
                throw new Error('ログインが必要です');
            }

            const cleanData = stripUndefined({ ...data });
            const docRef = await addDoc(collectionRef, {
                uid,
                ...cleanData,
                isSettled: data.isSettled ?? false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            return docRef.id;
        },
        [getCollectionRef, uid]
    );

    // 取引更新
    const updateTransaction = useCallback(
        async (id: string, data: Partial<CreateTransactionInput>): Promise<void> => {
            if (!uid) throw new Error('ログインが必要です');

            const docRef = doc(db, 'users', uid, 'transactions', id);
            const cleanData = stripUndefined({ ...data });
            const updatePayload: Record<string, unknown> = {
                ...cleanData,
                updatedAt: serverTimestamp(),
            };
            // 明示的に undefined が渡された任意フィールドは Firestore からも削除する
            if ('clientId' in data && data.clientId === undefined) {
                updatePayload.clientId = deleteField();
            }
            if ('projectId' in data && data.projectId === undefined) {
                updatePayload.projectId = deleteField();
            }
            if ('memo' in data && data.memo === undefined) {
                updatePayload.memo = deleteField();
            }
            await updateDoc(docRef, updatePayload);
        },
        [uid]
    );

    // 取引削除
    const deleteTransaction = useCallback(
        async (id: string): Promise<void> => {
            if (!uid) throw new Error('ログインが必要です');

            const docRef = doc(db, 'users', uid, 'transactions', id);
            await deleteDoc(docRef);
        },
        [uid]
    );

    // 一括消込更新
    const batchUpdateSettled = useCallback(
        async (ids: string[], isSettled: boolean): Promise<void> => {
            if (!uid) throw new Error('ログインが必要です');
            if (ids.length === 0) return;

            const ops: BatchOp[] = ids.map((id) => ({
                type: 'update',
                ref: doc(db, 'users', uid, 'transactions', id),
                data: {
                    isSettled,
                    updatedAt: serverTimestamp(),
                },
            }));
            await commitInChunks(ops);
        },
        [uid]
    );

    return useMemo(
        () => ({
            ...(uid ? state : { transactions: [], loading: false, error: null }),
            addTransaction,
            updateTransaction,
            deleteTransaction,
            batchUpdateSettled,
        }),
        [uid, state, addTransaction, updateTransaction, deleteTransaction, batchUpdateSettled]
    );
}

export default useTransactions;
