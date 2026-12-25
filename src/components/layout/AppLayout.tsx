import { useEffect, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { SpotlightTour } from '../onboarding/SpotlightTour';

export type AmbientMood = 'prosperity' | 'calm' | 'caution';

interface AppLayoutProps {
    children: ReactNode;
    sidebar?: ReactNode;
    header?: ReactNode;
    className?: string;
    /** 色彩心理学に基づく環境光ムード（繁栄ゴールド / 安定エメラルド / 注意アンバー） */
    mood?: AmbientMood;
}

const MOOD_GLOW: Record<AmbientMood, { primary: string; secondary: string }> = {
    prosperity: {
        primary: 'bg-amber-400/[0.08]',
        secondary: 'bg-primary-500/[0.07]',
    },
    calm: {
        primary: 'bg-primary-500/[0.06]',
        secondary: 'bg-income/[0.05]',
    },
    caution: {
        primary: 'bg-amber-500/[0.06]',
        secondary: 'bg-indigo-500/[0.05]',
    },
};

export function AppLayout({ children, sidebar, header, className, mood = 'calm' }: AppLayoutProps) {
    const glow = MOOD_GLOW[mood];

    // iOS PWA等の最小化・バックグラウンド復帰時に残留したスクロールロックを自動解除
    useEffect(() => {
        const recoverScrollLock = () => {
            if (document.visibilityState === 'hidden') return;
            const hasOpenDrawer = Boolean(
                document.querySelector('[data-vaul-drawer][data-state="open"], [role="dialog"]')
            );
            if (!hasOpenDrawer) {
                if (document.body.style.overflow === 'hidden') {
                    document.body.style.overflow = '';
                }
                if (document.documentElement.style.overflow === 'hidden') {
                    document.documentElement.style.overflow = '';
                }
                if (document.body.style.pointerEvents === 'none') {
                    document.body.style.pointerEvents = '';
                }
            }
        };

        document.addEventListener('visibilitychange', recoverScrollLock);
        window.addEventListener('pageshow', recoverScrollLock);
        window.addEventListener('focus', recoverScrollLock);
        return () => {
            document.removeEventListener('visibilitychange', recoverScrollLock);
            window.removeEventListener('pageshow', recoverScrollLock);
            window.removeEventListener('focus', recoverScrollLock);
        };
    }, []);

    return (
        // min-h-dvh: Dynamic Viewport Height対応（モバイルブラウザのアドレスバー考慮）
        // pt-safe: iOSステータスバー/ノッチ回避
        <div className="min-h-dvh bg-surface-dark w-full text-foreground pt-[env(safe-area-inset-top)] relative overflow-x-clip">
            {/* 色彩心理学に基づく動的アンビエント・グロー背景 */}
            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 overflow-hidden"
            >
                <div className={cn('absolute -top-40 left-1/2 -translate-x-1/2 w-[720px] h-[360px] rounded-full blur-[110px] transition-colors duration-1000', glow.primary)} />
                <div className={cn('absolute top-1/3 -right-32 w-[420px] h-[420px] rounded-full blur-[120px] transition-colors duration-1000', glow.secondary)} />
            </div>

            <SpotlightTour />
            {/* Desktop Container */}
            <div className="mx-auto max-w-[1280px] min-h-dvh relative">
                <div className="md:grid md:grid-cols-[280px_1fr] min-h-dvh">

                    {/* PC/Tablet Sidebar (Hidden on Mobile) */}
                    <aside className="hidden md:flex flex-col bg-surface/75 backdrop-blur-xl border-r border-white/[0.06] p-6 h-dvh sticky top-0">
                        {sidebar || (
                            <div className="text-gray-500 text-sm">Valid Sidebar Content Required</div>
                        )}
                    </aside>

                    {/* Main Content Area */}
                    <main className={cn("flex flex-col relative min-w-0", className)}>
                        {/* Mobile Header */}
                        {header && (
                            <div className="md:hidden sticky top-[env(safe-area-inset-top)] z-20 bg-surface-dark/80 backdrop-blur-xl border-b border-white/[0.05]">
                                {header}
                            </div>
                        )}

                        {/* PC Header */}
                        {header && (
                            <div className="hidden md:block sticky top-0 z-20 bg-surface-dark/80 backdrop-blur-xl border-b border-white/[0.06] md:px-8">
                                {header}
                            </div>
                        )}

                        {/* pb-safe: iOSホームバー回避 */}
                        <div className="flex-1 p-4 md:p-8 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-8">
                            {children}
                        </div>
                    </main>
                </div>
            </div>
        </div>
    );
}
