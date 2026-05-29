// Native Standard Webhooks (Svix-compatible) HMAC verifier.
// Used by every webhook receiver after the Lovable gateway removal.
// Accepts both `webhook-*` and `svix-*` header names.

const MAX_SKEW_SECONDS = 5 * 60

function b64Decode(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function b64Encode(bytes: Uint8Array): string {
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
  let s = raw.trim()
  if (s.startsWith('v1,')) s = s.slice(3)
  if (s.startsWith('whsec_')) s = s.slice(6)
  return b64Decode(s)
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: string; status: number }

export async function verifyStandardWebhook(
  rawBody: string,
  headers: Headers,
  secret: string,
): Promise<VerifyResult> {
  const id = headers.get('webhook-id') || headers.get('svix-id')
  const ts = headers.get('webhook-timestamp') || headers.get('svix-timestamp')
  const sig = headers.get('webhook-signature') || headers.get('svix-signature')

  if (!id || !ts || !sig) return { ok: false, reason: 'missing webhook headers', status: 400 }

  const tsNum = Number(ts)
  if (!Number.isFinite(tsNum)) return { ok: false, reason: 'invalid timestamp', status: 400 }
  const now = Math.floor(Date.now() / 1000)
  if (Math.abs(now - tsNum) > MAX_SKEW_SECONDS) return { ok: false, reason: 'stale timestamp', status: 401 }

  let keyBytes: Uint8Array
  try { keyBytes = parseSecret(secret) } catch {
    return { ok: false, reason: 'bad secret format', status: 500 }
  }

  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signed = `${id}.${ts}.${rawBody}`
  const macBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed))
  const expected = b64Encode(new Uint8Array(macBuf))

  for (const part of sig.split(' ')) {
    const [, candidate] = part.split(',', 2)
    if (candidate && timingSafeEqual(candidate, expected)) return { ok: true }
  }
  return { ok: false, reason: 'invalid signature', status: 401 }
}
