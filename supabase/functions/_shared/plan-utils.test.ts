import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import { hasWebFeatures, isPaidPlan, planForPrice } from './plan-utils.ts'

Deno.test('Webプランは、Webの機能だけを使える', () => {
  assertEquals(['free', 'web', 'pro', 'executive', null, undefined].map(hasWebFeatures), [false, true, true, true, false, false])
  assertEquals(isPaidPlan('web'), false)
})

Deno.test('Webの価格IDだけを Web とし、ほかは Pro のままにする', () => {
  assertEquals(planForPrice('price_web', ['price_web', 'price_web_old']), 'web')
  assertEquals(planForPrice('price_web_old', ['price_web', 'price_web_old']), 'web')
  assertEquals(planForPrice('price_old', ['price_web']), 'pro')
  assertEquals(planForPrice('price_web', []), 'pro')
})
