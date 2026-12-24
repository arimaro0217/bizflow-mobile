// =============================================================================
// firestoreUtils - Firestore書き込み用ユーティリティ
// =============================================================================

/**
 * オブジェクトから値が undefined のプロパティを再帰的ではなくトップレベルで除外する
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
