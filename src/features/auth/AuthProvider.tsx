// =============================================================================
// AuthProvider - 認証コンテキストプロバイダー
// =============================================================================
// 【設計】
// - useAuth フックの状態をContext経由でアプリ全体に提供
// - ProtectedRouteと連携してログイン状態を管理
// =============================================================================

import type { ReactNode } from 'react';
import { useAuth as useAuthHook } from '../../hooks/useAuth';
import { AuthContext } from './AuthContext';

interface AuthProviderProps {
    children: ReactNode;
}

/**
 * 認証状態を提供するプロバイダー
 */
export function AuthProvider({ children }: AuthProviderProps) {
    const auth = useAuthHook();

    return (
        <AuthContext.Provider value={auth}>
            {children}
        </AuthContext.Provider>
    );
}

export default AuthProvider;
