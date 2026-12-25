import { createContext, useContext } from 'react';
import type { UseAuthReturn } from '../../hooks/useAuth';

export const AuthContext = createContext<UseAuthReturn | null>(null);

/**
 * 認証状態を取得するフック
 * AuthProvider内で使用する必要があります
 */
export function useAuth(): UseAuthReturn {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth は AuthProvider 内で使用してください');
    }
    return context;
}
