REVOKE ALL ON FUNCTION public.find_recent_paypal_intent(uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_paypal_intent(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_paypal_capture(uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_paypal_intent_failed(text, text) FROM PUBLIC, anon, authenticated;