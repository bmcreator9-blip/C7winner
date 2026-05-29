import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<"loading" | "admin" | "denied">("loading");
  const location = useLocation();

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setStatus("denied");
        return;
      }

      const { data: isAdmin } = await supabase.rpc("has_role", {
        _user_id: user.id,
        _role: "admin",
      });

      if (!isAdmin) {
        setStatus("denied");
        // Rate-limit + log unauthorized admin access attempts
        supabase.rpc("check_rate_limit", {
          _user_id: user.id,
          _action_type: "admin_access_attempt",
          _max_attempts: 5,
          _window_minutes: 60,
        }).then(() => {});
        supabase.rpc("log_audit_event", {
          _user_id: user.id,
          _event_type: "unauthorized_admin_access",
          _event_details: { attempted_path: location.pathname } as any,
          _user_agent: navigator.userAgent,
        }).then(() => {});
        return;
      }

      // Enforce a valid admin PIN session — otherwise route through /admin/login
      const token = sessionStorage.getItem("dtx_admin_auth");
      if (!token) {
        setStatus("denied");
        return;
      }
      const { data: pinOk } = await (supabase.rpc as any)("validate_admin_pin_session", {
        p_token: token,
      });
      if (pinOk === true) {
        setStatus("admin");
      } else {
        sessionStorage.removeItem("dtx_admin_auth");
        setStatus("denied");
      }
    })();
  }, [location.pathname]);

  if (status === "loading") return null;
  if (status === "denied") return <Navigate to="/admin/login" replace />;
  return <>{children}</>;
}
