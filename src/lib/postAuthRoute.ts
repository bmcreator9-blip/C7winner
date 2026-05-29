import { supabase } from "@/integrations/supabase/client";

/**
 * Determine where a user should land after a successful auth event.
 * - Onboarding not completed → onboarding wizard (resumes at last step)
 * - Otherwise → personalized dashboard
 */
export async function getPostAuthRoute(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return "/dtx";

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarding_completed")
    .eq("id", session.user.id)
    .maybeSingle();

  if (!profile?.onboarding_completed) return "/dtx/onboarding";
  return "/dtx";
}
