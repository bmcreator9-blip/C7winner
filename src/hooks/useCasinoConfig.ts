import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CasinoConfig {
  game_enabled_coinflip: boolean;
  game_enabled_crash: boolean;
  game_enabled_dice: boolean;
  game_enabled_hilo: boolean;
  game_enabled_keno: boolean;
  game_enabled_limbo: boolean;
  game_enabled_mines: boolean;
  game_enabled_plinko: boolean;
  game_enabled_wheel: boolean;
  min_bet: number;
  max_bet: number;
  maintenance_mode: boolean;
}

const DEFAULT_CONFIG: CasinoConfig = {
  game_enabled_coinflip: true,
  game_enabled_crash: true,
  game_enabled_dice: true,
  game_enabled_hilo: true,
  game_enabled_keno: true,
  game_enabled_limbo: true,
  game_enabled_mines: true,
  game_enabled_plinko: true,
  game_enabled_wheel: true,
  min_bet: 0.1,
  max_bet: 1000,
  maintenance_mode: false,
};

export function useCasinoConfig() {
  const [config, setConfig] = useState<CasinoConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetch = async () => {
      const { data } = await supabase.rpc("get_public_casino_config");
      if (data && Array.isArray(data) && data.length > 0) {
        setConfig(data[0] as CasinoConfig);
      }
      setLoading(false);
    };
    fetch();
  }, []);

  return { config, loading };
}
