
DO $$
DECLARE
  v_w1 uuid := '247970b6-4503-4cab-906e-c07b128aa066';
  v_w2 uuid := '821a3fbb-f60e-4ff7-a4fc-3a640883f817';
  v_u1 uuid := '863ce2a1-7dd9-4962-9bba-67e377f3f174';
  v_u2 uuid := '935b1baa-614f-4a94-88d1-8a15f2d29621';
  v_note text := 'On-chain REVERT (OUT_OF_ENERGY at 100 TRX fee_limit). Refunded $11 USDT to user wallet.';
BEGIN
  -- Refund user 1
  PERFORM public.update_casino_balance(
    v_u1, 11, 'withdrawal_refund', v_w1,
    'Refund: TX 1cb8b2cb... reverted on-chain'
  );
  -- Refund user 2
  PERFORM public.update_casino_balance(
    v_u2, 11, 'withdrawal_refund', v_w2,
    'Refund: TX 6f705dc7... reverted on-chain'
  );
  -- Mark both rejected
  UPDATE public.crypto_withdrawals
     SET status = 'rejected',
         review_note = v_note,
         processed_at = now()
   WHERE id IN (v_w1, v_w2);

  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES
    (v_u1, 'withdrawal_refunded_onchain_revert',
      jsonb_build_object('withdrawal_id', v_w1, 'tx_hash', '1cb8b2cbf19c1cfb5c694fb8079f874240d15d45bdfb4cd75d6e4c4fe50e332a',
                         'reason', 'OUT_OF_ENERGY revert'), 11, 'migration'),
    (v_u2, 'withdrawal_refunded_onchain_revert',
      jsonb_build_object('withdrawal_id', v_w2, 'tx_hash', '6f705dc7db3baf5bf1c1610e404c7850f7317a0500f16052c8257813ebb20ba5',
                         'reason', 'OUT_OF_ENERGY revert'), 11, 'migration');
END $$;
