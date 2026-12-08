# リグレッションチェックメモ

## フロントエンド
- 予約導線（/booking, LIFF想定）: ログイン→店舗設定取得→スタッフ/メニュー選択→枠取得→予約確定→完了画面。既存予約がある場合は既存予約表示とキャンセル/変更動作。
- 予約一覧（/reservations）: 予約一覧取得・詳細モーダル表示・キャンセル/変更（時間/スタッフ/メニュー/メモ）・リアルタイム反映（reservations-realtime）。
- Google連携（/reservations）: 連携開始→Google同意→コードコールバック処理→カレンダー保存→イベント取得（月/週/日）。連携解除は未実装ならスキップを明記。
- Google同期（Webhook）: カレンダー設定保存時に同期開始（Watch）が成功するか。Googleカレンダー側で予定を作成・削除し、数秒〜数分後に予約一覧に反映されるか。
- LINE設定プレビュー（/line-settings→Bookingプレビューiframe）: 設定変更がiframeへpostMessageされ表示が更新されること。
- 認証/ルーティング: ログアウトでストレージクリア→トップへ遷移。/booking は未ログインでも動作、他は初期セットアップ未完なら /initial-setup へ。

## Edge Functions
- booking: check_customer / get_active_reservation / get_available_slots / create_reservation / update_reservation / cancel_reservation それぞれ200レスポンスと想定JSON。
- line-webhook: 署名検証OK時に自動応答が返る・customer_logsへ記録。replyToken/テキスト欠落時は安全にスキップ。
- google-auth: GETで認可URL返却、POSTでrefresh_token保存（google_calendar_settings upsert）。
- google-calendar: action=list_calendars, list_events が200返却。
- get-line-bot-info: channel_token必須、200でBot情報取得。
- delete-account: 本人のメールアドレス以外の `confirmation` で400。管理者アカウントで403。正常系はテスト用アカウントで実施し、①Stripeのサブスク（トライアル中を含む）が canceled になる ②stores/profiles/auth.users と店舗配下のデータが消える ③Storage（store-assets/knowledge_docs/rich_menus）の該当ファイルが消える ④再ログインできない、を確認。
- create-checkout-session / stripe-webhook / get-line-bot-info（連携の前は請求しない試用）: ①連携していない店で申し込むと、契約が trialing で `metadata.waiting_for_connection=true`、試用の終わりが15日後、`cancel_at` が14日後になり、`profiles.trial_connection_deadline` が入り `has_used_trial` は false のまま。②LINE の設定を保存して連携が済むと、試用の終わりがその日から30日後になり、`cancel_at` が外れ、`trial_started_at` が入り、`has_used_trial` が true、`trial_connection_deadline` が空になる。③つなぎ直しでは試用の終わりが変わらない。④連携済みの店の申し込みは今までどおり30日で、`cancel_at` は付かない。⑤PlanTab に「LINE連携待ち」（①のとき）と「無料お試し中」（②のとき）が出る。Stripe の動き（14日目に請求なしで解約、付け替えのあと試用の終わりに請求）は test clock で確認できる。

## 環境/ビルド
- `npm run build` が成功（現在Chunk size警告のみ）。
- Supabaseキー・LIFF ID 等の必須環境変数が本番/プレビューで設定済み。
- Edge Functions デプロイ例: `supabase functions deploy line-webhook --no-verify-jwt` など必要分を実行。

## 予約変更（LIFF）Production 反映チェック
- feature ブランチの修正は Vercel **Preview** のみに載ることがある。LIFF Endpoint URL が指す **Production** に main マージ後デプロイされているか確認する。
- 予約変更画面に診断テキスト（`API v... | reservation_id=... | 除外=...`）が表示されること。表示されない場合は古いフロントが LIFF に届いている。
- `get_available_slots`（`reservation_id` あり）の `_debug.modifyExclude.reservationId` が変更対象 UUID と一致すること。
- 14:30 / 180分の予約変更で 12:00・15:00・15:30 が ○、HPB 等の外部 Google 予約時間は × のままであること。
- 変更確定（`hold_slot` → `update_reservation`）が成功すること。
