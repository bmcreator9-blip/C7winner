import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { SignupEmail } from '../_shared/email-templates/signup.tsx'
import { InviteEmail } from '../_shared/email-templates/invite.tsx'
import { MagicLinkEmail } from '../_shared/email-templates/magic-link.tsx'
import { RecoveryEmail } from '../_shared/email-templates/recovery.tsx'
import { EmailChangeEmail } from '../_shared/email-templates/email-change.tsx'
import { ReauthenticationEmail } from '../_shared/email-templates/reauthentication.tsx'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, webhook-id, webhook-timestamp, webhook-signature',
}

const EMAIL_SUBJECTS: Record<string, string> = {
  signup: 'Confirm your email',
  invite: "You've been invited",
  magiclink: 'Your login link',
  recovery: 'Reset your password',
  email_change: 'Confirm your new email',
  reauthentication: 'Your verification code',
}

const EMAIL_TEMPLATES: Record<string, React.ComponentType<any>> = {
  signup: SignupEmail,
  invite: InviteEmail,
  magiclink: MagicLinkEmail,
  recovery: RecoveryEmail,
  email_change: EmailChangeEmail,
  reauthentication: ReauthenticationEmail,
}

const SITE_NAME = "C7 Casinos"
const SENDER_DOMAIN = "notify.creator74.com"
const ROOT_DOMAIN = "creator74.com"
const FROM_DOMAIN = "notify.creator74.com"

const SAMPLE_PROJECT_URL = "https://dreamcoin74.com"
const SAMPLE_EMAIL = "user@example.test"
const SAMPLE_DATA: Record<string, object> = {
  signup:    { siteName: SITE_NAME, siteUrl: SAMPLE_PROJECT_URL, recipient: SAMPLE_EMAIL, confirmationUrl: SAMPLE_PROJECT_URL },
  magiclink: { siteName: SITE_NAME, confirmationUrl: SAMPLE_PROJECT_URL },
  recovery:  { siteName: SITE_NAME, confirmationUrl: SAMPLE_PROJECT_URL },
  invite:    { siteName: SITE_NAME, siteUrl: SAMPLE_PROJECT_URL, confirmationUrl: SAMPLE_PROJECT_URL },
  email_change: { siteName: SITE_NAME, oldEmail: SAMPLE_EMAIL, email: SAMPLE_EMAIL, newEmail: SAMPLE_EMAIL, confirmationUrl: SAMPLE_PROJECT_URL },
  reauthentication: { token: '123456' },
}

// ----------------- Standard Webhooks verification (native) -----------------
// Supabase Auth Send Email Hook signs payloads with the Standard Webhooks spec.
// Secret format stored in Supabase: `v1,whsec_<base64key>`.
// Signature header: `webhook-signature: v1,<base64sig> [v2,<sig> ...]`
// signed_payload = `${webhook-id}.${webhook-timestamp}.${raw_body}`
// HMAC-SHA256 with the base64-decoded key over signed_payload, base64-encoded.

const MAX_TIMESTAMP_SKEW_SECONDS = 5 * 60

function base64Decode(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function base64Encode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function parseSecret(raw: string): Uint8Array {
  // Accept "v1,whsec_xxxx", "whsec_xxxx", or raw base64.
  let s = raw.trim()
  if (s.startsWith('v1,')) s = s.slice(3)
  if (s.startsWith('whsec_')) s = s.slice(6)
  return base64Decode(s)
}

async function verifyStandardWebhook(
  rawBody: string,
  headers: Headers,
  secret: string,
): Promise<{ ok: true } | { ok: false; reason: string; status: number }> {
  const id = headers.get('webhook-id')
  const ts = headers.get('webhook-timestamp')
  const sig = headers.get('webhook-signature')

  if (!id || !ts || !sig) {
    return { ok: false, reason: 'missing webhook headers', status: 400 }
  }

  const tsNum = Number(ts)
  if (!Number.isFinite(tsNum)) {
    return { ok: false, reason: 'invalid timestamp', status: 400 }
  }
  const now = Math.floor(Date.now() / 1000)
  if (Math.abs(now - tsNum) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: 'stale timestamp', status: 401 }
  }

  let keyBytes: Uint8Array
  try { keyBytes = parseSecret(secret) } catch {
    return { ok: false, reason: 'bad secret format', status: 500 }
  }

  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const signedPayload = `${id}.${ts}.${rawBody}`
  const macBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload))
  const expected = base64Encode(new Uint8Array(macBuf))

  // Header may contain multiple space-separated `version,signature` pairs.
  for (const part of sig.split(' ')) {
    const [, candidate] = part.split(',', 2)
    if (candidate && timingSafeEqual(candidate, expected)) return { ok: true }
  }
  return { ok: false, reason: 'invalid signature', status: 401 }
}

// ----------------- Preview endpoint (service-role gated) -----------------
async function handlePreview(req: Request): Promise<Response> {
  const previewCorsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type',
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: previewCorsHeaders })
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authHeader = req.headers.get('Authorization')
  if (!serviceKey || authHeader !== `Bearer ${serviceKey}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let type: string
  try {
    const body = await req.json()
    type = body.type
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON in request body' }), {
      status: 400,
      headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const EmailTemplate = EMAIL_TEMPLATES[type]
  if (!EmailTemplate) {
    return new Response(JSON.stringify({ error: `Unknown email type: ${type}` }), {
      status: 400,
      headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const sampleData = SAMPLE_DATA[type] || {}
  const html = await renderAsync(React.createElement(EmailTemplate, sampleData))
  return new Response(html, {
    status: 200,
    headers: { ...previewCorsHeaders, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

// ----------------- Webhook handler -----------------
async function handleWebhook(req: Request): Promise<Response> {
  const secret = Deno.env.get('AUTH_HOOK_SECRET')
  if (!secret) {
    console.error('AUTH_HOOK_SECRET not configured')
    return new Response(JSON.stringify({ error: 'Server configuration error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const rawBody = await req.text()
  const verification = await verifyStandardWebhook(rawBody, req.headers, secret)
  if (!verification.ok) {
    console.error('Webhook verification failed', { reason: verification.reason })
    return new Response(JSON.stringify({ error: verification.reason }), {
      status: verification.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let payload: any
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Supabase Auth Send Email hook payload shape:
  // { user: { email, ... }, email_data: { token, token_hash, redirect_to, email_action_type, site_url, ... } }
  const user = payload?.user ?? {}
  const ed = payload?.email_data ?? {}
  const emailType: string = ed.email_action_type ?? payload?.data?.action_type
  const recipientEmail: string = user.email ?? payload?.data?.email
  const confirmationUrl: string =
    ed.redirect_to ||
    (ed.token_hash
      ? `${ed.site_url || `https://${ROOT_DOMAIN}`}/auth/v1/verify?token=${ed.token_hash}&type=${emailType}&redirect_to=${encodeURIComponent(ed.redirect_to || `https://${ROOT_DOMAIN}`)}`
      : payload?.data?.url) || `https://${ROOT_DOMAIN}`
  const token: string | undefined = ed.token ?? payload?.data?.token
  const newEmail: string | undefined = user.new_email ?? payload?.data?.new_email
  const oldEmail: string | undefined = payload?.data?.old_email

  const run_id = payload?.run_id || crypto.randomUUID()

  if (!recipientEmail || !emailType) {
    console.error('Webhook payload missing required fields', { emailType, hasEmail: !!recipientEmail })
    return new Response(JSON.stringify({ error: 'Invalid payload' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  console.log('Received auth event', { emailType, email: recipientEmail, run_id })

  const EmailTemplate = EMAIL_TEMPLATES[emailType]
  if (!EmailTemplate) {
    console.error('Unknown email type', { emailType, run_id })
    return new Response(JSON.stringify({ error: `Unknown email type: ${emailType}` }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const templateProps = {
    siteName: SITE_NAME,
    siteUrl: `https://${ROOT_DOMAIN}`,
    recipient: recipientEmail,
    confirmationUrl,
    token,
    email: recipientEmail,
    oldEmail,
    newEmail,
  }

  const html = await renderAsync(React.createElement(EmailTemplate, templateProps))
  const text = await renderAsync(React.createElement(EmailTemplate, templateProps), { plainText: true })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  const messageId = crypto.randomUUID()

  await supabase.from('email_send_log').insert({
    message_id: messageId,
    template_name: emailType,
    recipient_email: recipientEmail,
    status: 'pending',
  })

  const { error: enqueueError } = await supabase.rpc('enqueue_email', {
    queue_name: 'auth_emails',
    payload: {
      run_id,
      message_id: messageId,
      to: recipientEmail,
      from: `${SITE_NAME} <noreply@${FROM_DOMAIN}>`,
      sender_domain: SENDER_DOMAIN,
      subject: EMAIL_SUBJECTS[emailType] || 'Notification',
      html,
      text,
      purpose: 'transactional',
      label: emailType,
      queued_at: new Date().toISOString(),
    },
  })

  if (enqueueError) {
    console.error('Failed to enqueue auth email', { error: enqueueError, run_id, emailType })
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: emailType,
      recipient_email: recipientEmail,
      status: 'failed',
      error_message: 'Failed to enqueue email',
    })
    return new Response(JSON.stringify({ error: 'Failed to enqueue email' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  console.log('Auth email enqueued', { emailType, email: recipientEmail, run_id })

  return new Response(JSON.stringify({ success: true, queued: true }), {
    status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  const url = new URL(req.url)

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  if (url.pathname.endsWith('/preview')) {
    return handlePreview(req)
  }

  try {
    return await handleWebhook(req)
  } catch (error) {
    console.error('Webhook handler error:', error)
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
