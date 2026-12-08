// Brightpeer – automatic payouts every Wednesday (owner, 04.12.2026: chosen "ganz automatisch").
// Called by pg_cron (header x-cron-secret, checked against the vault secret payout_cron_secret) or by an admin
// ("Pay now via Stripe" in Admin → Payouts). verify_jwt = false; the function checks the caller itself.
// 1) creates/updates pending payouts from approved hours of finished weeks (auto_generate_payouts)
// 2) sends every pending payout of an expert whose Stripe account is ready as a Stripe transfer (USD).
//    Experts without Stripe stay "pending" for a manual payout (Wise/PayPal). Errors (e.g. not enough Stripe balance)
//    are stored in payouts.error and retried on the next run. One transfer per payout (idempotency key = payout id).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  let allowed = false;
  const cron = req.headers.get('x-cron-secret');
  if (cron) { const { data } = await db.rpc('payout_cron_ok', { p: cron }); allowed = data === true; }
  if (!allowed && req.headers.get('Authorization')) {
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization')! } } });
    const { data } = await asUser.rpc('is_admin');
    allowed = data === true;
  }
  if (!allowed) return json({ error: 'not_allowed' }, 403);

  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return json({ error: 'not_configured' }, 503);

  const { data: created, error: genErr } = await db.rpc('auto_generate_payouts');
  if (genErr) return json({ error: 'generate_failed', detail: genErr.message }, 500);

  const { data: rows } = await db.from('payouts').select('id, expert_id, week_start, amount, experts(stripe_account, stripe_ready)').eq('status', 'pending');
  let paid = 0, failed = 0, manual = 0;
  for (const p of rows || []) {
    // deno-lint-ignore no-explicit-any
    const e = (p as any).experts;
    if (!e?.stripe_account || !e.stripe_ready || Number(p.amount) <= 0) { manual++; continue; }
    const form = new URLSearchParams({
      amount: String(Math.round(Number(p.amount) * 100)),
      currency: 'usd',
      destination: e.stripe_account,
      transfer_group: `payout_${p.id}`,
      description: `Brightpeer payout – week of ${p.week_start}`,
      'metadata[payout_id]': p.id,
      'metadata[expert_id]': p.expert_id,
    });
    const r = await fetch('https://api.stripe.com/v1/transfers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `bp-payout-${p.id}-${Math.round(Number(p.amount) * 100)}` },
      body: form,
    });
    const d = await r.json().catch(() => ({}));
    const now = new Date().toISOString();
    if (r.ok && d.id) {
      await db.from('payouts').update({ status: 'paid', paid_at: now, stripe_transfer: d.id, error: null, attempted_at: now }).eq('id', p.id);
      paid++;
    } else {
      await db.from('payouts').update({ error: String(d.error?.message || 'Stripe error').slice(0, 300), attempted_at: now }).eq('id', p.id);
      failed++;
    }
  }
  return json({ created: created || 0, paid, failed, manual });
});
