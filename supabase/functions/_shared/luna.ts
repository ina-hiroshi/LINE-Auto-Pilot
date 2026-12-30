import { generateLunaSystemPrompt } from './ai-prompt.ts'
import type { AISettings } from './types.ts'

export async function tryLuna(
  settings: AISettings,
  context: string,
  message: string,
  history: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [],
): Promise<string | null> {
  try {
    const key = Deno.env.get('OPENAI_API_KEY')?.trim()
    if (!key) return null

    const input = history.map(turn => ({
      role: turn.role === 'model' ? 'assistant' : 'user',
      content: turn.parts.map(part => part.text).join('\n'),
    }))
    input.push({ role: 'user', content: message })

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        model: 'gpt-6-luna',
        instructions: generateLunaSystemPrompt(settings, context),
        input,
        reasoning: { effort: 'none' },
        store: false,
        max_output_tokens: 500,
      }),
    })
    if (!response.ok) return null

    const data = await response.json()
    if (data?.status !== 'completed' || data.error || !Array.isArray(data.output)) return null
    const messages: string[] = []
    for (const item of data.output) {
      if (item?.type !== 'message' || item.role !== 'assistant') continue
      if (item.status !== 'completed' || !Array.isArray(item.content)) return null
      for (const part of item.content) {
        if (part?.type !== 'output_text' || typeof part.text !== 'string') return null
        messages.push(part.text)
      }
    }
    return messages.join('').trim() || null
  } catch {
    return null
  }
}
