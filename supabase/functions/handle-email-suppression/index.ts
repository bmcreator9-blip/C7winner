import { createClient } from 'npm:@supabase/supabase-js@2'
import { verifyStandardWebhook } from '../_shared/standard-webhooks.ts'

// Resend webhook: bounce / complaint / unsubscribe events.
// Resend signs webhooks with the Svix / Standard Webhooks spec.
// Configure the endpoint secret in Resend dashboard and store as RESEND_WEBHOOK_SECRET.

interface SuppressionPayload {
  email: string
  reason: 'bounce' | 'complaint' | 'unsubscribe'
  message_id?: string
  metadata?: Record<string, unknown>
}

function jsonResponse(data: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  })
}

function mapResendEvent(body: any): SuppressionPayload | null {
  // Native Resend webhook payload: { type, data: { email_id, to, ... } }
  const type: string = body?.type ?? ''
  const data = body?.data ?? {}
  const email: string | undefined = Array.isArray(data.to) ? data.to[0] : data.to || data.email
  if (!email) return null
  if (type.startsWith('email.bounced')) return { email, reason: 'bounce', message_id: data.email_id }
  if (type.startsWith('email.complained')) return { email, reason: 'complaint', message_id: data.email_id }
  if (type.startsWith('email.unsubscribed')) return { email, reason: 'unsubscribe', message_id: data.email_id }
  // Backwards-compat shape:
  if (body?.data?.email && body?.data?.reason) return body.data as SuppressionPayload
  return null
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET')
  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('Missing Supabase env vars')
    return jsonResponse({ error: 'Server configuration error' }, 500)
  }

  const rawBody = await req.text()

  // Allow service-role bearer as admin override; otherwise require Standard Webhooks signature.
  const auth = req.headers.get('Authorization') || ''
  const isAdminCall = auth === `Bearer ${supabaseServiceKey}`

  if (!isAdminCall) {
    if (!webhookSecret) {
      console.error('RESEND_WEBHOOK_SECRET not configured')
      return jsonResponse({ error: 'Webhook secret not configured' }, 503)
    }
    const v = await verifyStandardWebhook(rawBody, req.headers, webhookSecret)
    if (!v.ok) {
      console.error('Suppression webhook verification failed', { reason: v.reason })
      return jsonResponse({ error: v.reason }, v.status)
    }
  }

  let payload: SuppressionPayload | null
  try {
    payload = mapResendEvent(JSON.parse(rawBody))
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400)
  }
  if (!payload) return jsonResponse({ ok: true, ignored: true })

  const supabase = createClient(supabaseUrl, supabaseServiceKey)
  const { error } = await supabase.from('suppressed_emails').insert({
    email: payload.email.toLowerCase(),
    reason: payload.reason,
    message_id: payload.message_id ?? null,
    metadata: payload.metadata ?? null,
  })
  if (error && !`${error.message}`.includes('duplicate')) {
    console.error('Failed to insert suppression', error)
    return jsonResponse({ error: 'Insert failed' }, 500)
  }

  return jsonResponse({ ok: true, suppressed: payload.email, reason: payload.reason })
})
