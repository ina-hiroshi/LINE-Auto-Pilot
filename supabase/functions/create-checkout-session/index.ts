import { validateStripeReturnUrl, stripeSuccessUrl } from '../_shared/stripe-return-url.ts'
// Using Deno.serve instead of @std/http/server
import { createClient } from '@supabase/supabase-js'
import { stripe } from '../_shared/stripe-client.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { safeErrorResponse } from '../_shared/error-utils.ts'
import { isAllowedPriceId, parseAllowedPriceIds } from '../_shared/stripe-price-guard.ts'
import { buildWaitingSubscriptionData, waitingCheckoutText } from '../_shared/connection-trial.ts'
import { hasLiveSubscription } from '../_shared/plan-change.ts'
import { planForPrice } from '../_shared/plan-utils.ts'
import { isTrialReady } from '../_shared/trial-ready.ts'

// プレリリースモード: 2ヶ月無料トライアル
// 正式リリース時は false に変更するか、トライアル日数を調整
const IS_PRE_RELEASE_MODE = false
const TRIAL_DAYS = IS_PRE_RELEASE_MODE ? 60 : 30 // プレリリース: 60日、正式リリース: 30日

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const corsHeaders = getCorsHeaders(origin)
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
    )

    // stripe_customer_id は本人にも書かせない列なので、保存はサービスロールで行う。
    // 利用者が自分で書けると、他人の Stripe 顧客IDを自分の行に入れて
    // 請求ポータルから他人の契約を操作できてしまう。
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const {
      data: { user },
    } = await supabaseClient.auth.getUser()

    if (!user) {
      throw new Error('User not found')
    }

    const { price_id, return_url } = await req.json()

    const returnUrl = validateStripeReturnUrl(return_url)

    const proPriceIds = parseAllowedPriceIds(Deno.env.get('STRIPE_PRICE_ID_PRO'))
    const webPriceIds = parseAllowedPriceIds(Deno.env.get('STRIPE_PRICE_ID_WEB'))
    if (proPriceIds.length === 0) {
      console.error('STRIPE_PRICE_ID_PRO is not set')
      throw new Error('価格設定が正しくありません。')
    }
    if (!isAllowedPriceId(price_id, [...proPriceIds, ...webPriceIds])) {
      console.error('Rejected checkout session request with unexpected price_id:', price_id)
      throw new Error('指定された価格IDは利用できません。')
    }

    // Get profile to check for existing stripe_customer_id and trial usage
    const { data: profile } = await supabaseClient
      .from('profiles')
      .select('stripe_customer_id, email, has_used_trial, subscription_id, subscription_status')
      .eq('id', user.id)
      .single()

    // 契約中の人が別のプランを申し込むと二重の契約になる。料金を確かめて変更できるプランの画面へ送る。
    if (hasLiveSubscription(profile)) {
      return new Response(
        JSON.stringify({ url: new URL('/line-settings?tab=plan', returnUrl).href }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 },
      )
    }

    let customerId = profile?.stripe_customer_id
    const hasUsedTrial = profile?.has_used_trial || false

    if (!customerId) {
      // Create new Stripe customer
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: {
          supabase_user_id: user.id,
        },
      })
      customerId = customer.id

      // Update profile with stripe_customer_id
      await supabaseAdmin
        .from('profiles')
        .update({ stripe_customer_id: customerId })
        .eq('id', user.id)
    } else {
      // Verify that the customer exists in Stripe
      let customerExists = false
      try {
        const retrievedCustomer = await stripe.customers.retrieve(customerId)
        // Check if customer was deleted (deleted customers return an object with deleted: true)
        customerExists = !(retrievedCustomer && typeof retrievedCustomer === 'object' && 'deleted' in retrievedCustomer && retrievedCustomer.deleted)
      } catch (error: unknown) {
        // If customer doesn't exist, mark as not existing
        const errorMessage = error instanceof Error ? error.message : String(error)
        console.log(`Customer ${customerId} not found in Stripe (${errorMessage})`)
        customerExists = false
      }

      if (!customerExists) {
        // Create a new customer
        console.log(`Creating new customer to replace invalid customer ID: ${customerId}`)
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: {
            supabase_user_id: user.id,
          },
        })
        customerId = customer.id

        // Update profile with new stripe_customer_id
        await supabaseAdmin
          .from('profiles')
          .update({ stripe_customer_id: customerId })
          .eq('id', user.id)
      }
    }

    // トライアル設定: 過去にトライアルを利用していない場合のみ適用
    let subscriptionData: {
      trial_period_days?: number
      trial_end?: number
      metadata?: Record<string, string>
      trial_settings?: { end_behavior: { missing_payment_method: 'cancel' } }
    } = {}

    let customText: ReturnType<typeof waitingCheckoutText> | undefined

    console.log(`Trial check: hasUsedTrial=${hasUsedTrial}, IS_PRE_RELEASE_MODE=${IS_PRE_RELEASE_MODE}, TRIAL_DAYS=${TRIAL_DAYS}`)

    if (!hasUsedTrial) {
      // 連携や公開が済んでいるかで試用期間が変わるため、照会に失敗したときは申し込みを止める。
      const trialReady = await isTrialReady(supabaseAdmin, user.id, planForPrice(price_id, webPriceIds))

      if (trialReady) {
        subscriptionData = {
          trial_period_days: TRIAL_DAYS,
          trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
        }
        console.log(`Trial period set: ${TRIAL_DAYS} days`)
      } else {
        subscriptionData = buildWaitingSubscriptionData(Math.floor(Date.now() / 1000))
        customText = waitingCheckoutText(planForPrice(price_id, webPriceIds))
      }
    } else {
      console.log('Trial period not applied: user has already used trial')
    }

    // Create checkout session with retry logic for customer errors
    let session
    try {
      console.log(`Creating checkout session with subscription_data:`, subscriptionData)
      session = await stripe.checkout.sessions.create({
        customer: customerId,
        client_reference_id: user.id,
        line_items: [
          {
            price: price_id,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: stripeSuccessUrl(returnUrl, 'session_id', '{CHECKOUT_SESSION_ID}'),
        cancel_url: returnUrl,
        subscription_data: Object.keys(subscriptionData).length > 0 ? subscriptionData : undefined,
        custom_text: customText,
      })
      console.log(`Checkout session created: ${session.id}`)
    } catch (checkoutError: unknown) {
      const errorMessage = checkoutError instanceof Error ? checkoutError.message : String(checkoutError)
      
      // If error is related to customer not found, create a new customer and retry
      if (errorMessage.includes('No such customer') || errorMessage.includes('customer')) {
        console.log(`Checkout session creation failed due to customer error: ${errorMessage}, creating new customer and retrying`)
        
        // Create new customer
        const newCustomer = await stripe.customers.create({
          email: user.email,
          metadata: {
            supabase_user_id: user.id,
          },
        })
        customerId = newCustomer.id

        // Update profile with new stripe_customer_id
        await supabaseAdmin
          .from('profiles')
          .update({ stripe_customer_id: customerId })
          .eq('id', user.id)

        // Retry checkout session creation with new customer
        console.log(`Retrying checkout session creation with subscription_data:`, subscriptionData)
        session = await stripe.checkout.sessions.create({
          customer: customerId,
          client_reference_id: user.id,
          line_items: [
            {
              price: price_id,
              quantity: 1,
            },
          ],
          mode: 'subscription',
          success_url: stripeSuccessUrl(returnUrl, 'session_id', '{CHECKOUT_SESSION_ID}'),
          cancel_url: returnUrl,
          subscription_data: Object.keys(subscriptionData).length > 0 ? subscriptionData : undefined,
        custom_text: customText,
        })
      } else {
        // Re-throw if it's not a customer-related error
        throw checkoutError
      }
    }

    return new Response(
      JSON.stringify({ url: session.url }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    )
  } catch (error: unknown) {
    return safeErrorResponse(error, corsHeaders, 400, '決済処理に失敗しました。再度お試しください。')
  }
})
