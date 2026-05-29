# 09 — Smoke Test (run BEFORE disabling maintenance mode)

Run each in order. If any FAIL, abort cutover and follow Rollback in README.

## Auth
- [ ] Sign in with Google → lands on `/dtx`
- [ ] Sign in with email+password (existing OLD user) → succeeds
      *(If "Invalid login credentials" → JWT secret didn't migrate; users need password reset)*
- [ ] Sign up new user → email verification arrives via Resend
- [ ] Admin login + PIN → reaches `/admin`

## Wallet
- [ ] `/dtx/wallet` shows correct USDT balance (compare to OLD)
- [ ] Ledger history loads
- [ ] TRC-20 deposit address shown matches OLD (HD derivation is deterministic)

## Deposit (real $1)
- [ ] Razorpay test order → webhook fires → wallet credited
      Check: `supabase functions logs razorpay-webhook --project-ref smcwrriaraptzjhqdktg`

## Games
- [ ] Place 1 Mines bet → result settles, balance updates
- [ ] Place 1 Crash bet → cashout works
- [ ] Live bets feed updates via realtime

## Withdraw (paper-only test)
- [ ] Request $5 USDT TRC-20 withdrawal → enters `payout_holds` queue
- [ ] Admin → Withdrawals → approve → dry-run-tron-payout returns success
- [ ] **Do NOT broadcast** the real tx until full confidence. Cancel the hold.

## Admin
- [ ] Treasury balances refresh (cron `treasury-balances-5m`)
- [ ] Anomaly watchdog log shows entries (cron `anomaly-watchdog-every-1m`)
- [ ] Containment tab loads

## Cron sanity
```sql
SELECT jobname, status, return_message, end_time
FROM cron.job_run_details
WHERE end_time > now() - interval '10 min'
ORDER BY end_time DESC;
```
Every job should show `status='succeeded'`.

## Final check
```bash
# No traffic should be hitting OLD anymore (after DNS cutover):
curl -s "https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/treasury-balances" -I
# Expect 401 (function still exists but no one is calling it)
```

✅ All green → disable Maintenance mode → migration done.
