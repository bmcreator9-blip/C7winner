-- Create trading positions table
CREATE TABLE public.trading_positions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  symbol TEXT NOT NULL,
  position_type TEXT NOT NULL CHECK (position_type IN ('long', 'short')),
  size NUMERIC NOT NULL,
  entry_price NUMERIC NOT NULL,
  leverage INTEGER NOT NULL DEFAULT 1,
  margin NUMERIC NOT NULL,
  liquidation_price NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  take_profit NUMERIC,
  stop_loss NUMERIC,
  closed_at TIMESTAMP WITH TIME ZONE,
  closed_price NUMERIC,
  realized_pnl NUMERIC,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.trading_positions ENABLE ROW LEVEL SECURITY;

-- Users can view their own positions
CREATE POLICY "Users can view their own positions"
ON public.trading_positions
FOR SELECT
USING (auth.uid() = user_id);

-- Users can create their own positions
CREATE POLICY "Users can create their own positions"
ON public.trading_positions
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can update their own positions
CREATE POLICY "Users can update their own positions"
ON public.trading_positions
FOR UPDATE
USING (auth.uid() = user_id);

-- Users can delete their own positions
CREATE POLICY "Users can delete their own positions"
ON public.trading_positions
FOR DELETE
USING (auth.uid() = user_id);

-- Trigger for updated_at
CREATE TRIGGER update_trading_positions_updated_at
BEFORE UPDATE ON public.trading_positions
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();