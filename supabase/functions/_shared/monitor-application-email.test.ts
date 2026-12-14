import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@^1.0.0'
import { buildMonitorApplicantEmail } from './monitor-application-email.ts'

const application = {
  contactName: '山田 太郎',
  storeName: 'テスト店舗',
  benefitLabel: '初期設定代行（¥9,980）が無料',
}

Deno.test('受付メールにProの申し込み手順とログインリンクを掲載する', () => {
  const { subject, html } = buildMonitorApplicantEmail(application)
  assertEquals(subject, '【IToguchi】モニターのご応募を受け付けました（続けてProプランのお申し込みをお願いします）')
  assertStringIncludes(html, '続けてProプランのお申し込みをお願いします')
  assertStringIncludes(html, 'href="https://itoguchi-app.jp/#auth"')
  assertEquals(html.includes('2営業日以内'), false)
})

Deno.test('受付メールに差し込む店舗名のHTMLをエスケープする', () => {
  const storeName = '<strong>店舗 & カフェ</strong>'
  const { html } = buildMonitorApplicantEmail({ ...application, storeName })
  assertStringIncludes(html, '&lt;strong&gt;店舗 &amp; カフェ&lt;/strong&gt;')
  assertEquals(html.includes(storeName), false)
})
