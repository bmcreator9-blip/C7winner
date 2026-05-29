// Shared helper: after a successful deposit credit, attempt referral qualification.
// If qualified, fire referral_reward (to referrer) and referral_welcome (to referee)
// via the internal notify-event edge function. Safe to call repeatedly — qualify_referral
// is idempotent and returns success:false once already rewarded.
//
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

export async function qualifyReferralAndNotify(refereeUserId: string): Promise<void> {
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    const { data, error } = await admin.rpc("qualify_referral", { p_referee_id: refereeUserId });
    if (error) {
      console.error("[referral] qualify_referral error", error.message);
      return;
    }
    const r = data as any;
    if (!r?.success) {
      // Either no pending referral, or deposit threshold not yet met — both expected.
      return;
    }

    // Resolve emails
    const [referrer, referee] = await Promise.all([
      admin.auth.admin.getUserById(r.referrer_id),
      admin.auth.admin.getUserById(r.referee_id),
    ]);
    const referrerEmail = referrer.data?.user?.email || "";
    const refereeEmail = referee.data?.user?.email || "";

    const notifyUrl = `${SUPABASE_URL}/functions/v1/notify-event`;
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SERVICE_ROLE}`,
      "x-internal-secret": SERVICE_ROLE,
    };

    // Fire-and-forget both notifications
    await Promise.all([
      fetch(notifyUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          user_id: r.referrer_id,
          event: "referral_reward",
          email: referrerEmail,
          data: { amount: r.referrer_bonus, friend_email: refereeEmail },
        }),
      }).catch((e) => console.error("[referral] reward notify failed", e)),
      fetch(notifyUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          user_id: r.referee_id,
          event: "referral_welcome",
          email: refereeEmail,
          data: { amount: r.referee_bonus },
        }),
      }).catch((e) => console.error("[referral] welcome notify failed", e)),
    ]);
  } catch (e) {
    console.error("[referral] qualifyReferralAndNotify exception", e);
  }
}
