# GANTACT AI 連携 API（ChatGPT Custom GPT Actions 等）セットアップ手順

スマホの ChatGPT 等から音声やチャットで「今月の手残りは？」「今日 A社に外注費 5万円を登録して」「〇〇案件の金額を 3万円に訂正して」と操作するための API 設定手順です。

---

## 1. Firebase サービスアカウントキーの取得
1. [Firebase Console](https://console.firebase.google.com/) で対象プロジェクトを開く
2. 左上の歯車アイコン → **プロジェクトの設定** → **サービス アカウント** タブを開く
3. **「新しい秘密鍵の生成」** をクリックして JSON ファイルをダウンロードする

## 2. Vercel の環境変数を設定
Vercel ダッシュボード（Project Settings → Environment Variables）に以下を追加してください：

| 変数名 | 値 |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 手順 1 でダウンロードした JSON ファイルの中身すべて（1行の文字列） |

> **メモ**: アプリ内の「設定 → ChatGPT 連携」からユーザーごとに API キーを発行できるようになったため、`GANTACT_API_TOKEN` と `GANTACT_USER_UID` の手動設定は不要です（設定されている場合は従来どおりフォールバックとして利用されます）。

設定後、Vercel で再デプロイ（または `git push`）して反映します。

---

## 3. GANTACT アプリの設定画面から連携情報を取得
1. GANTACT アプリにログインし、**設定 → ChatGPT 連携** を開く
2. **「API キーを発行」** を押して、表示されたキーをコピーする
3. 同じ画面から **「OpenAPI スキーマをコピー」** と **「指示文（Instructions）をコピー」** を行う

## 4. ChatGPT（Custom GPT）への登録手順
1. ChatGPT で **「GPT を作成（Create a GPT）」** を開く
2. **Actions** → **Create new action** をクリック
3. Authentication で **API Key** → **Bearer** を選び、手順 3 でコピーした API キーを入力
4. Schema 欄に、手順 3 でコピーした OpenAPI スキーマを貼り付ける（本番ドメインは自動反映済み）
5. Instructions 欄に、手順 3 でコピーした指示文を貼り付ける
