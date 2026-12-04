-- Stripe (owner, 04.12.2026): card payment for prepayments (+3 % card fee paid by the company) and automatic
-- Wednesday payouts via Stripe Connect Express. Applied live as migrations stripe_cards_connect_payouts,
-- stripe_guards_invoker and stripe_payouts_cron.
alter table public.prepayments add column if not exists stripe_session text, add column if not exists card_fee numeric not null default 0, add column if not exists paid_via text;
alter table public.experts add column if not exists stripe_account text, add column if not exists stripe_ready boolean not null default false, add column if not exists stripe_country text;
alter table public.payouts add column if not exists stripe_transfer text, add column if not exists error text, add column if not exists attempted_at timestamptz;
-- guard_expert_stripe / guard_prepay_stripe (security invoker): only admin or the service role may set the Stripe fields.
-- auto_generate_payouts(): pending payouts from approved hours of finished weeks (last 120 days), service role only.
-- vault secret payout_cron_secret + payout_cron_ok(text); run_stripe_payouts() posts to the Edge Function stripe-payouts
-- (pg_net); pg_cron job brightpeer-stripe-payouts '0 7 * * 3' (Wednesday 07:00 UTC = 08:00 Swiss winter time).
