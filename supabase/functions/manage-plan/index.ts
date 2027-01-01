import { createClient } from '@supabase/supabase-js'
import { stripe } from '../_shared/stripe-client.ts'
import { parseAllowedPriceIds } from '../_shared/stripe-price-guard.ts'
import { createHandler } from './handler.ts'

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { autoRefreshToken: false, persistSession: false },
})

Deno.serve(createHandler(db, stripe.subscriptions, {
  web: parseAllowedPriceIds(Deno.env.get('STRIPE_PRICE_ID_WEB')),
  pro: parseAllowedPriceIds(Deno.env.get('STRIPE_PRICE_ID_PRO')),
}))
