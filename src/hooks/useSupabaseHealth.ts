import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export function useSupabaseHealth() {
  const [status, setStatus] = useState<"checking" | "connected" | "error">("checking");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    // Test actual Supabase connectivity instead of env var checks
    supabase
      .from("jackpots")
      .select("id", { count: "exact", head: true })
      .then(({ error }) => {
        if (error) {
          setStatus("error");
          setErrorMsg(error.message);
        } else {
          setStatus("connected");
        }
      })
      .catch((err: any) => {
        setStatus("error");
        setErrorMsg(err?.message || "Connection failed");
      });
  }, []);

  return { status, errorMsg };
}