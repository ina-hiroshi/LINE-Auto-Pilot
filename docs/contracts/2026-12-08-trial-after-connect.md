# 取り決め：連携の前は請求しない（試用は連携の日から30日）

## 目的

LINE 公式アカウントとの連携が済む前に、Pro プランの請求が起きないようにする。連携が済む前の申し込みは「連携待ち」の試用にし、申し込みから14日たっても連携しなければ、請求せずに解約する。連携が済んだら、その日から30日の試用に付け替える。連携済みの店の申し込みは、今までどおり30日の試用。

## 状態の流れ

| 状態 | Stripe の契約 | profiles |
| --- | --- | --- |
| 連携待ち | status=trialing、metadata.waiting_for_connection="true"、trial_end=申し込み+15日、cancel_at=申し込み(trial_start)+14日 | plan=pro、trial_connection_deadline=cancel_at、has_used_trial は変えない |
| 連携が済んだ | status=trialing、metadata.waiting_for_connection="false"、metadata.trial_started_at=ISO日時、trial_end=連携+30日、cancel_at なし | plan=pro、trial_connection_deadline=null、has_used_trial=true |
| 14日たっても連携しない | Stripe が cancel_at で解約（試用中なので請求なし） | plan=free、subscription_status=canceled、trial_connection_deadline=null |
| 連携済みで申し込み | 今までどおり trial_period_days=30。metadata は付けない | 今までどおり。has_used_trial=true（trialing を見たとき） |

## 共通の値と関数（`supabase/functions/_shared/connection-trial.ts`。担当：backend）

- `CONNECTION_WAIT_DAYS = 14`、`TRIAL_DAYS_AFTER_CONNECT = 30`
- `WAITING_KEY = 'waiting_for_connection'`、`STARTED_KEY = 'trial_started_at'`
- `buildWaitingSubscriptionData(nowSec: number)` → `{ trial_end: nowSec + 15日, metadata: { waiting_for_connection: 'true' }, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } }`（Checkout の trial_end は48時間より先である必要がある）
- `connectionDeadline(trialStartSec: number)` → `trialStartSec + 14日`
- `isWaitingForConnection(sub)` → metadata.waiting_for_connection === 'true' かつ metadata.trial_started_at がない
- `buildStartTrialUpdate(nowSec: number)` → `{ trial_end: nowSec + 30日, cancel_at: '', proration_behavior: 'none', metadata: { waiting_for_connection: 'false', trial_started_at: new Date(nowSec*1000).toISOString() } }`（cancel_at に空文字を渡すと Stripe は cancel_at を外す）
- `hasStartedTrial(sub)` → metadata.trial_started_at がある

## 各関数の取り決め

- `create-checkout-session`：申し込む人が持ち主（`stores.owner_id`）の店に、`line_accounts.line_user_id` が空でない行があれば「連携済み」。連携済みかつ試用を使っていない→今までどおり `trial_period_days`。連携前かつ試用を使っていない→`buildWaitingSubscriptionData`。試用を使った→試用なし（今までどおり）。
- `stripe-webhook`
  - `checkout.session.completed`（subscription）：契約が `isWaitingForConnection` で cancel_at がなければ、`stripe.subscriptions.update(id, { cancel_at: connectionDeadline(trial_start) })`。この更新に失敗したら 500 を返す（Stripe が再送する。cancel_at が付かないと15日で請求されるため）。
  - `has_used_trial` は、`trialing` かつ（`hasStartedTrial` または metadata.waiting_for_connection がない）ときだけ true にする。連携待ちでは立てない。両方のイベント（checkout.session.completed と customer.subscription.updated）で同じ判定にする。
  - `profiles.trial_connection_deadline`：`isWaitingForConnection` かつ cancel_at があれば cancel_at の ISO 日時、それ以外は null。両方のイベントで書く。
- `get-line-bot-info`：`line_user_id` の保存が成功したあとで、店の `owner_id` の `profiles.subscription_id` を読み、契約が `isWaitingForConnection` のときだけ `buildStartTrialUpdate` で更新する。失敗しても連携の応答は成功のまま返し、`console.error` に残す。`hasStartedTrial` なら何もしない。
- DB：`profiles.trial_connection_deadline timestamptz null` を足す。authenticated には書かせない（`20260830000001_restrict_profiles_column_privileges.sql` の方針。列の GRANT を足さない）。

## ファイルの持ち主

| ジョブ | ファイル |
| --- | --- |
| backend | `supabase/functions/_shared/connection-trial.ts`・`.test.ts`、`supabase/functions/create-checkout-session/index.ts`、`supabase/functions/stripe-webhook/index.ts`、`supabase/functions/get-line-bot-info/index.ts`、`supabase/migrations/20261208000000_profiles_trial_connection_deadline.sql` |
| plantab | `frontend/src/features/line-settings/components/PlanTab.tsx` |
| copy | `frontend/src/pages/TopPage.tsx`、`frontend/src/features/onboarding/components/PlanSelectStep.tsx`、`frontend/src/features/onboarding/components/MonitorConfirmStep.tsx`、`frontend/src/pages/MonitorApplication.tsx`、`frontend/src/pages/TermsOfService.tsx`、`frontend/src/pages/SpecifiedCommercialTransactions.tsx` |

## 表記の文案（本人が承認、2026-12-08）

- 各ページ：「Proプランは、LINE公式アカウントとの連携が済んだ日から30日間無料です。連携が済むまで料金はかかりません。」
- 特商法の支払時期：「Proプランは、LINE公式アカウントとの連携が済んだ日から30日間の無料お試しのあと、毎月の契約更新日に自動で課金されます（お試しを利用済みの方は、登録時に初回のお支払いがあります）。」
