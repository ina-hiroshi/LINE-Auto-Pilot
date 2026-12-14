import { escapeHtml } from './email-html.ts'

interface MonitorApplicantEmailOptions {
  contactName: string
  storeName: string
  benefitLabel: string
}

export function buildMonitorApplicantEmail({
  contactName,
  storeName,
  benefitLabel,
}: MonitorApplicantEmailOptions): { subject: string; html: string } {
  return {
    subject: '【IToguchi】モニターのご応募を受け付けました（続けてProプランのお申し込みをお願いします）',
    html: `
      <div style="font-family:sans-serif;line-height:1.7;color:#0f172a">
        <p>${escapeHtml(contactName)} 様</p>
        <p>この度は IToguchi のモニターにご応募いただき、ありがとうございます。以下の内容でご応募を受け付けました。</p>
        <table cellpadding="6" style="border-collapse:collapse;font-size:14px;background:#f8fafc;border-radius:8px">
          <tr><td style="color:#64748b">店舗名</td><td>${escapeHtml(storeName)}</td></tr>
          <tr><td style="color:#64748b">特典</td><td>${escapeHtml(benefitLabel)}</td></tr>
        </table>
        <h2 style="font-size:16px">続けてProプランのお申し込みをお願いします</h2>
        <p>特典の初期設定代行を無料でお受けいただくには、Proプランのお申し込みが必要です。まだお済みでない場合は、次の手順でお申し込みください。</p>
        <ol>
          <li>下のページから、ご登録のメールアドレスでログインする<br>
            <a href="https://itoguchi-app.jp/#auth">https://itoguchi-app.jp/#auth</a></li>
          <li>「プランを選択」の画面で「Pro」が選ばれていることを確かめ、「次へ進む」を押す</li>
          <li>決済ページでカード情報を登録する</li>
        </ol>
        <p>料金は、LINE公式アカウントとの連携が済むまでかかりません。連携が済んだ日から30日間は無料で、その後は月額4,980円（税込）です。お申し込みから14日以内に連携が済まない場合は、料金をいただかずに自動で解約となります。</p>
        <p>LINE公式アカウントをお持ちでなくても、お申し込みいただけます。お申し込みが済みましたら、初期設定の進め方をメールでご案内します。</p>
        <p style="font-size:13px;color:#64748b">
          ※このメールに心当たりがない場合は、破棄していただけますと幸いです。<br>
          ※ご返信いただければ担当に直接届きます。
        </p>
        <p style="margin-top:24px">IToguchi</p>
      </div>
    `,
  }
}
