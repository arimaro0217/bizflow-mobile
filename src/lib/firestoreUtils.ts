// =============================================================================
// firestoreUtils - Firestore書き込み用ユーティリティ
// =============================================================================

import { writeBatch, type DocumentReference } from 'firebase/firestore';
import { db } from './firebase';

/**
 * オブジェクトから値が undefined のプロパティをトップレベルで除外する
 * Firestore は undefined フィールドの書き込みでエラーを投げるため、set/update 前に使用する
 */
export function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
        if (value !== undefined) {
            result[key] = value;
        }
    }
    return result as Partial<T>;
}

/**
 * バッチ書き込み用の操作定義
 */
export type BatchOp =
    | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
    | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
    | { type: 'delete'; ref: DocumentReference };

const DEFAULT_BATCH_CHUNK_SIZE = 450;

/**
 * Firestore の 1バッチ上限（500操作）を超えないようにチャンク分割してコミットする
 */
export async function commitInChunks(
    ops: BatchOp[],
    chunkSize: number = DEFAULT_BATCH_CHUNK_SIZE
): Promise<void> {
    for (let i = 0; i < ops.length; i += chunkSize) {
        const chunk = ops.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const op of chunk) {
            if (op.type === 'set') {
                batch.set(op.ref, op.data);
            } else if (op.type === 'update') {
                batch.update(op.ref, op.data);
            } else {
                batch.delete(op.ref);
            }
        }
        await batch.commit();
    }
}
