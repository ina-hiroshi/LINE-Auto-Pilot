/** Supabaseの入口で上書きされるヘッダーだけを信頼する。 */
export function getClientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip')?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || 'unknown'
}
