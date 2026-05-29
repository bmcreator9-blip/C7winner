
CREATE TABLE public.jackpot_wins (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  tier text NOT NULL,
  amount numeric NOT NULL,
  game_type text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.jackpot_wins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view jackpot wins" ON public.jackpot_wins FOR SELECT USING (true);

ALTER PUBLICATION supabase_realtime ADD TABLE public.jackpot_wins;
