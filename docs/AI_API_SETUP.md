# GANTACT AI 連携 API（ChatGPT Custom GPT Actions 等）セットアップ手順

スマホの ChatGPT 等から音声やチャットで「今月の手残りは？」「今日 A社に外注費 5万円を登録して」と操作するための API 設定手順です。

---

## 1. Firebase サービスアカウントキーの取得
1. [Firebase Console](https://console.firebase.google.com/) で対象プロジェクトを開く
2. 左上の歯車アイコン → **プロジェクトの設定** → **サービス アカウント** タブを開く
3. **「新しい秘密鍵の生成」** をクリックして JSON ファイルをダウンロードする

## 2. 自分のユーザー UID を確認
1. Firebase Console → **Authentication** → **Users** タブを開く
2. ご自身のアカウント行にある **ユーザー UID** をコピーする

## 3. Vercel の環境変数を設定
Vercel ダッシュボード（Project Settings → Environment Variables）に以下 3 つを追加してください：

| 変数名 | 値 |
| --- | --- |
| `GANTACT_API_TOKEN` | 自分で決めた長いランダム文字列（例: パスワード生成ツールで作った 32 文字以上） |
| `GANTACT_USER_UID` | 手順 2 でコピーした Firebase ユーザー UID |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 手順 1 でダウンロードした JSON ファイルの中身すべて（1行の文字列） |

設定後、Vercel で再デプロイ（または `git push`）して反映します。

---

## 4. ChatGPT（Custom GPT）への登録手順
1. ChatGPT で **「GPT を作成（Create a GPT）」** を開く
2. **Actions** → **Create new action** をクリック
3. Authentication で **API Key** → **Bearer** を選び、`GANTACT_API_TOKEN` に設定したトークンを入力
4. Schema 欄に `public/openapi-gantact.json` の内容を貼り付け、`YOUR_VERCEL_DOMAIN.vercel.app` を実際の本番ドメインに書き換える
5. 指示（Instructions）に以下を追記すると精度が上がります：
   > ユーザーから収支の確認を頼まれたら `getSummary` を呼び出してください。
   > 取引や経費の登録を頼まれたら、まず必要に応じて `getSummary` で登録済みの取引先名や案件名を確認し、適切なパラメータで `createTransaction` を呼び出してください。
