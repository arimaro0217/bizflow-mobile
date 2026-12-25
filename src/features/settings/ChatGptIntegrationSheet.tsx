// =============================================================================
// ChatGptIntegrationSheet - ChatGPT (Custom GPT Actions) 連携設定ドロワー
// =============================================================================

import { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Copy, KeyRound, RefreshCw, Trash2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { FormDrawer } from '../../components/ui/FormDrawer';
import { useAuth } from '../auth';

interface ChatGptIntegrationSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

interface TokenStatus {
    hasToken: boolean;
    tokenPrefix: string | null;
    updatedAt: string | null;
}

const CHATGPT_INSTRUCTIONS = `あなたは資金繰り管理アプリ「GANTACT」の専用アシスタントです。
- 収支や残高の確認を頼まれたら getSummary を呼び出してください。
- 過去の取引や特定の案件・店舗の取引を探すときは listTransactions や listProjects で検索してください。
- 取引の新規登録は createTransaction を使用し、必要に応じて事前に getSummary で取引先名・案件名を確認してください。
- 金額訂正やメモ変更などを頼まれたら、まず listTransactions または listProjects で対象の id と現在の内容を確認し、updateTransaction または updateProject で更新してください。`;

export function ChatGptIntegrationSheet({ open, onOpenChange }: ChatGptIntegrationSheetProps) {
    const { user } = useAuth();
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [status, setStatus] = useState<TokenStatus | null>(null);
    const [issuedToken, setIssuedToken] = useState<string | null>(null);
    const [apiError, setApiError] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<'token' | 'schema' | 'instructions' | null>(null);

    const fetchStatus = useCallback(async () => {
        if (!user) return;
        setLoading(true);
        setApiError(null);
        try {
            const idToken = await user.getIdToken();
            const res = await fetch('/api/ai-token', {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${idToken}`,
                },
            });
            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) {
                throw new Error('APIエンドポイントに接続できません（Vercel本番環境または vercel dev でご利用ください）');
            }
            const data = (await res.json()) as TokenStatus & { error?: string };
            if (!res.ok) {
                throw new Error(data.error || '連携状態の取得に失敗しました');
            }
            setStatus(data);
        } catch (err) {
            const msg = err instanceof Error ? err.message : '連携状態の取得に失敗しました';
            setApiError(msg);
        } finally {
            setLoading(false);
        }
    }, [user]);

    useEffect(() => {
        if (open) {
            setIssuedToken(null);
            fetchStatus();
        }
    }, [open, fetchStatus]);

    const handleCopy = async (text: string, key: 'token' | 'schema' | 'instructions', label: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedKey(key);
            toast.success(`${label}をコピーしました`);
            setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
        } catch {
            toast.error('クリップボードへのコピーに失敗しました');
        }
    };

    const handleIssueToken = async () => {
        if (!user) return;
        setSubmitting(true);
        setApiError(null);
        try {
            const idToken = await user.getIdToken();
            const res = await fetch('/api/ai-token', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${idToken}`,
                },
            });
            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) {
                throw new Error('APIエンドポイントに接続できません（Vercel本番環境または vercel dev でご利用ください）');
            }
            const data = (await res.json()) as {
                token?: string;
                tokenPrefix?: string;
                updatedAt?: string;
                error?: string;
            };
            if (!res.ok || !data.token) {
                throw new Error(data.error || 'APIキーの発行に失敗しました');
            }
            setIssuedToken(data.token);
            setStatus({
                hasToken: true,
                tokenPrefix: data.tokenPrefix || null,
                updatedAt: data.updatedAt || null,
            });
            toast.success('APIキーを発行しました');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'APIキーの発行に失敗しました';
            setApiError(msg);
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleRevokeToken = async () => {
        if (!user) return;
        setSubmitting(true);
        setApiError(null);
        try {
            const idToken = await user.getIdToken();
            const res = await fetch('/api/ai-token', {
                method: 'DELETE',
                headers: {
                    Authorization: `Bearer ${idToken}`,
                },
            });
            if (!res.ok) {
                const data = (await res.json().catch(() => ({}))) as { error?: string };
                throw new Error(data.error || 'APIキーの無効化に失敗しました');
            }
            setIssuedToken(null);
            setStatus({ hasToken: false, tokenPrefix: null, updatedAt: null });
            toast.success('APIキーを無効化しました');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'APIキーの無効化に失敗しました';
            setApiError(msg);
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleCopySchema = async () => {
        try {
            const res = await fetch('/openapi-gantact.json');
            if (!res.ok) throw new Error('OpenAPIスキーマの取得に失敗しました');
            const rawText = await res.text();
            const origin = window.location.origin;
            const resolvedSchema = rawText.replace('https://YOUR_VERCEL_DOMAIN.vercel.app', origin);
            await handleCopy(resolvedSchema, 'schema', 'OpenAPI スキーマ');
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'スキーマのコピーに失敗しました');
        }
    };

    return (
        <FormDrawer
            open={open}
            onOpenChange={onOpenChange}
            title="ChatGPT 連携"
            maxHeight="90dvh"
        >
            <div className="space-y-5 pb-6">
                {/* 概要バナー */}
                <div className="p-4 rounded-xl bg-primary-500/10 border border-primary-500/20 flex items-start gap-3">
                    <Bot className="w-5 h-5 text-primary-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-gray-300 leading-relaxed">
                        ChatGPT の「GPT を作成（Custom GPT）」と連携すると、チャットや音声入力から残高確認・取引登録・金額訂正ができます。
                    </div>
                </div>

                {/* エラー表示 */}
                {apiError && (
                    <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 flex items-start gap-2.5 text-xs text-red-300">
                        <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                            <p>{apiError}</p>
                            {apiError.includes('FIREBASE_SERVICE_ACCOUNT_JSON') && (
                                <p className="text-gray-400">
                                    Vercel の環境変数に FIREBASE_SERVICE_ACCOUNT_JSON を設定して再デプロイしてください。
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {/* Step 1: API キー発行 */}
                <div className="p-4 rounded-xl bg-surface-light space-y-3">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <KeyRound className="w-4 h-4 text-primary-400" />
                            <h3 className="text-sm font-semibold text-white">1. API キーを発行</h3>
                        </div>
                        {status?.hasToken && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-medium">
                                発行済み
                            </span>
                        )}
                    </div>

                    {loading ? (
                        <p className="text-xs text-gray-400">状態を確認中...</p>
                    ) : issuedToken ? (
                        <div className="space-y-2">
                            <p className="text-xs text-amber-300">
                                このキーは再表示できません。今すぐコピーして ChatGPT に貼り付けてください。
                            </p>
                            <div className="flex items-center gap-2 bg-surface p-2.5 rounded-lg border border-white/10">
                                <code className="text-xs text-emerald-300 font-mono truncate flex-1">
                                    {issuedToken}
                                </code>
                                <button
                                    type="button"
                                    onClick={() => handleCopy(issuedToken, 'token', 'APIキー')}
                                    className="px-2.5 py-1.5 rounded-md bg-primary-500 hover:bg-primary-600 text-white text-xs font-medium flex items-center gap-1 shrink-0 transition-colors"
                                >
                                    {copiedKey === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                    コピー
                                </button>
                            </div>
                        </div>
                    ) : status?.hasToken ? (
                        <div className="text-xs text-gray-400 space-y-1">
                            <p>
                                現在のキー: <code className="text-gray-200 font-mono">{status.tokenPrefix}...</code>
                            </p>
                            <p>キーを忘れた場合は「再発行」を押してください（古いキーは無効になります）。</p>
                        </div>
                    ) : (
                        <p className="text-xs text-gray-400">
                            ChatGPT からのアクセスを許可するための専用キーを発行します。
                        </p>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                        <button
                            type="button"
                            onClick={handleIssueToken}
                            disabled={submitting || loading}
                            className="flex-1 py-2.5 px-3 rounded-lg bg-primary-500 hover:bg-primary-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
                            {status?.hasToken ? 'API キーを再発行' : 'API キーを発行'}
                        </button>
                        {status?.hasToken && (
                            <button
                                type="button"
                                onClick={handleRevokeToken}
                                disabled={submitting || loading}
                                className="py-2.5 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-red-400 text-xs font-medium flex items-center gap-1 transition-colors"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                無効化
                            </button>
                        )}
                    </div>
                </div>

                {/* Step 2: OpenAPI スキーマ & 指示文コピー */}
                <div className="p-4 rounded-xl bg-surface-light space-y-3">
                    <h3 className="text-sm font-semibold text-white">2. 設定データをコピー</h3>
                    <p className="text-xs text-gray-400">
                        現在のアプリ URL（<code className="text-gray-300">{window.location.origin}</code>）が自動設定されたスキーマをコピーできます。
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={handleCopySchema}
                            className="py-2.5 px-3 rounded-lg bg-surface hover:bg-white/5 border border-white/10 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                        >
                            {copiedKey === 'schema' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
                            OpenAPI スキーマをコピー
                        </button>
                        <button
                            type="button"
                            onClick={() => handleCopy(CHATGPT_INSTRUCTIONS, 'instructions', '指示文')}
                            className="py-2.5 px-3 rounded-lg bg-surface hover:bg-white/5 border border-white/10 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                        >
                            {copiedKey === 'instructions' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
                            指示文（Instructions）をコピー
                        </button>
                    </div>
                </div>

                {/* Step 3: ChatGPT 側の手順 */}
                <div className="p-4 rounded-xl bg-surface-light space-y-2">
                    <h3 className="text-sm font-semibold text-white">3. ChatGPT 側での設定手順</h3>
                    <ol className="text-xs text-gray-400 space-y-1.5 list-decimal list-inside leading-relaxed">
                        <li>ChatGPT で「GPT を作成（Create a GPT）」を開く</li>
                        <li>「Actions」→「Create new action」を選択</li>
                        <li>Authentication で「API Key」→「Bearer」を選び、手順 1 の API キーを貼り付け</li>
                        <li>Schema 欄に手順 2 でコピーした OpenAPI スキーマを貼り付け</li>
                        <li>Instructions 欄に手順 2 でコピーした指示文を貼り付けて保存</li>
                    </ol>
                </div>
            </div>
        </FormDrawer>
    );
}
