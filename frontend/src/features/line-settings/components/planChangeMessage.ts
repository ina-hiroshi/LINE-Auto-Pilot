export type SelectablePlan = 'web' | 'pro'

/** 契約中のプランを替える前に見せる説明 */
export function planChangeMessage(plan: SelectablePlan): string {
  return plan === 'pro'
    ? 'Proプラン（月2,980円・税込）に変更します。すぐに切り替わり、差額は日割りで次回の請求に加わります。無料お試し中の場合、残りの期間はそのまま無料です。'
    : 'Webプラン（月980円・税込）に変更します。すぐに切り替わり、LINEのAI自動返信など、Proだけの機能は使えなくなります。差額は日割りで次回の請求から差し引きます。無料お試し中の場合、残りの期間はそのまま無料です。'
}
