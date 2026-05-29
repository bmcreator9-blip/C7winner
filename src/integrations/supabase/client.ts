// Supabase client — uses environment variables with local dev fallbacks.
// For production: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel environment.
// For local dev: fallback to hardcoded project smcwrriaraptzjhqdktg.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

// Primary: Use Vercel environment variables if set
// Fallback: Use hardcoded values for local development (project: smcwrriaraptzjhqdktg)
const SUPABASE_URL = 
  import.meta.env.VITE_SUPABASE_URL || 
  "https://smcwrriaraptzjhqdktg.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = 
  import.meta.env.VITE_SUPABASE_ANON_KEY || 
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNtY3dycmlhcmFwdHpqaHFka3RnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NjUyMDYsImV4cCI6MjA5NTE0MTIwNn0.K8h2JZWUepVzlzILfPxDQjvRZbVX4JmPZ9nQ5K3x8e0";

// Validate credentials at boot
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.warn(
    '⚠️  Supabase credentials incomplete:\n' +
    (SUPABASE_URL ? '✓ URL set\n' : '✗ VITE_SUPABASE_URL missing\n') +
    (SUPABASE_PUBLISHABLE_KEY ? '✓ Key set' : '✗ VITE_SUPABASE_ANON_KEY missing')
  );
}

export const supabaseUrl = SUPABASE_URL;
export const supabaseAnonKey = SUPABASE_PUBLISHABLE_KEY;

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "implicit",
  }
});
