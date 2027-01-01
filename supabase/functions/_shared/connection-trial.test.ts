import { assertEquals } from 'jsr:@std/assert@1'
import {
  buildStartTrialUpdate,
  buildWaitingSubscriptionData,
  connectionDeadline,
  hasStartedTrial,
  isWaitingForConnection,
  waitingCheckoutText,
} from './connection-trial.ts'

const nowSec = Date.parse('2026-12-08T00:00:00.000Z') / 1000

Deno.test('buildWaitingSubscriptionData: 申し込みから15日後を試用終了にする', () => {
  assertEquals(buildWaitingSubscriptionData(nowSec), {
    trial_end: Date.parse('2026-12-23T00:00:00.000Z') / 1000,
    metadata: { waiting_for_connection: 'true' },
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
  })
})

Deno.test('connectionDeadline: 試用開始から14日後を解約期限にする', () => {
  assertEquals(connectionDeadline(nowSec), Date.parse('2026-12-22T00:00:00.000Z') / 1000)
})

Deno.test('isWaitingForConnection: 連携待ちの印があり、連携後の試用が始まっていない場合だけ true', () => {
  assertEquals(isWaitingForConnection({ metadata: { waiting_for_connection: 'true' } }), true)
  assertEquals(isWaitingForConnection({ metadata: { waiting_for_connection: 'false' } }), false)
  assertEquals(isWaitingForConnection({ metadata: null }), false)
  assertEquals(isWaitingForConnection({}), false)
  assertEquals(isWaitingForConnection({
    metadata: { waiting_for_connection: 'true', trial_started_at: '2026-12-08T00:00:00.000Z' },
  }), false)
})

Deno.test('buildStartTrialUpdate: 予定解約を取り消して連携日から30日の試用にする', () => {
  assertEquals(buildStartTrialUpdate(nowSec), {
    trial_end: Date.parse('2027-01-07T00:00:00.000Z') / 1000,
    cancel_at: '',
    proration_behavior: 'none',
    metadata: {
      waiting_for_connection: 'false',
      trial_started_at: '2026-12-08T00:00:00.000Z',
    },
  })
})

Deno.test('hasStartedTrial: 連携後の試用開始日時がある場合だけ true', () => {
  assertEquals(hasStartedTrial({ metadata: { trial_started_at: '2026-12-08T00:00:00.000Z' } }), true)
  assertEquals(hasStartedTrial({ metadata: { waiting_for_connection: 'true' } }), false)
  assertEquals(hasStartedTrial({ metadata: { trial_started_at: '' } }), false)
  assertEquals(hasStartedTrial({ metadata: null }), false)
  assertEquals(hasStartedTrial({}), false)
})

Deno.test('決済画面の説明に、無料期間の数え方と期限を書く', () => {
  assertEquals(waitingCheckoutText('web').submit.message, '予約ページを公開した日から30日間無料です。お申し込みから14日以内に公開しない場合は、料金をいただかずに解約されます。')
  assertEquals(waitingCheckoutText('pro').submit.message, 'LINE公式アカウントと連携した日から30日間無料です。お申し込みから14日以内に連携しない場合は、料金をいただかずに解約されます。')
})
