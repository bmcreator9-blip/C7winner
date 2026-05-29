-- Add parameter validation to check_rate_limit
CREATE OR REPLACE FUNCTION public.check_rate_limit(_user_id uuid, _action_type text, _max_attempts integer, _window_minutes integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _current_count INTEGER;
  _window_start TIMESTAMP WITH TIME ZONE;
BEGIN
  -- Validate parameters
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required';
  END IF;
  IF _action_type IS NULL OR length(_action_type) = 0 OR length(_action_type) > 100 THEN
    RAISE EXCEPTION 'Invalid action_type';
  END IF;
  IF _max_attempts < 1 OR _max_attempts > 1000 THEN
    RAISE EXCEPTION 'max_attempts must be between 1 and 1000';
  END IF;
  IF _window_minutes < 1 OR _window_minutes > 1440 THEN
    RAISE EXCEPTION 'window_minutes must be between 1 and 1440';
  END IF;

  _window_start := date_trunc('minute', now()) - (EXTRACT(MINUTE FROM now())::INTEGER % _window_minutes) * INTERVAL '1 minute';
  
  SELECT attempt_count INTO _current_count
  FROM public.rate_limits
  WHERE user_id = _user_id
    AND action_type = _action_type
    AND window_start = _window_start;
  
  IF _current_count IS NULL THEN
    INSERT INTO public.rate_limits (user_id, action_type, window_start, attempt_count)
    VALUES (_user_id, _action_type, _window_start, 1)
    ON CONFLICT (user_id, action_type, window_start) DO UPDATE
    SET attempt_count = public.rate_limits.attempt_count + 1;
    RETURN TRUE;
  END IF;
  
  IF _current_count >= _max_attempts THEN
    RETURN FALSE;
  END IF;
  
  UPDATE public.rate_limits
  SET attempt_count = attempt_count + 1
  WHERE user_id = _user_id
    AND action_type = _action_type
    AND window_start = _window_start;
  
  RETURN TRUE;
END;
$function$;

-- Add parameter validation to log_audit_event
CREATE OR REPLACE FUNCTION public.log_audit_event(_user_id uuid, _event_type text, _event_details jsonb DEFAULT NULL::jsonb, _ip_address text DEFAULT NULL::text, _user_agent text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _log_id UUID;
BEGIN
  -- Validate parameters
  IF _event_type IS NULL OR length(_event_type) = 0 OR length(_event_type) > 200 THEN
    RAISE EXCEPTION 'event_type must be between 1 and 200 characters';
  END IF;
  IF _event_details IS NOT NULL AND length(_event_details::text) > 10000 THEN
    RAISE EXCEPTION 'event_details too large';
  END IF;

  INSERT INTO public.audit_logs (user_id, event_type, event_details, ip_address, user_agent)
  VALUES (_user_id, _event_type, _event_details, _ip_address, _user_agent)
  RETURNING id INTO _log_id;
  
  RETURN _log_id;
END;
$function$;

-- Add parameter validation to create_stake_with_validation
CREATE OR REPLACE FUNCTION public.create_stake_with_validation(_amount numeric, _reward_rate numeric, _auto_compound boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _user_id uuid;
  _available_balance numeric;
  _stake_id uuid;
BEGIN
  _user_id := auth.uid();
  
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'User must be authenticated';
  END IF;
  
  IF _amount <= 0 OR _amount > 1000000000 THEN
    RAISE EXCEPTION 'Stake amount must be between 0 and 1,000,000,000';
  END IF;

  IF _reward_rate <= 0 OR _reward_rate > 100 THEN
    RAISE EXCEPTION 'Reward rate must be between 0 and 100';
  END IF;
  
  SELECT COALESCE(amount, 0) INTO _available_balance
  FROM public.portfolios
  WHERE user_id = _user_id
    AND token_symbol = 'DXC';
  
  IF _available_balance < _amount THEN
    RAISE EXCEPTION 'Insufficient balance. Available: %, Requested: %', _available_balance, _amount;
  END IF;
  
  INSERT INTO public.stakes (user_id, amount, reward_rate, auto_compound, status)
  VALUES (_user_id, _amount, _reward_rate, _auto_compound, 'active')
  RETURNING id INTO _stake_id;
  
  UPDATE public.portfolios
  SET amount = amount - _amount,
      updated_at = now()
  WHERE user_id = _user_id
    AND token_symbol = 'DXC';
  
  RETURN _stake_id;
END;
$function$;
