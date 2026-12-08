// Brightpeer – weekly card charges (owner, 08.12.2026: companies pay for the hours experts worked; chosen variant b:
// card on file, charged every week). Called by pg_cron every Monday (x-cron-secret) or by an admin.
// 1) auto_generate_invoices: one invoice per company and finished week from approved hours (billing_mode card/invoice)
// 2) charges every open invoice of a company with billing_mode = 'card' and a saved card, off-session, amount + 3 % card fee.
//    Failures are stored in invoices.error (company sees "Pay now"), retried next run, max. 3 attempts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const CARD_FEE = 0.03;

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

  const { data: created, error: genErr } = await db.rpc('auto_generate_invoices');
  if (genErr) return json({ error: 'generate_failed', detail: genErr.message }, 500);

  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return json({ created, error: 'not_configured' }, 503);

  const { data: rows } = await db.from('invoices')
    .select('id, company_id, week_start, hours, amount, attempts, companies(billing_mode, stripe_customer, card_pm, card_ready, company_name)')
    .eq('status', 'open').is('stripe_session', null).lt('attempts', 3);
  let paid = 0, failed = 0, skipped = 0;
  for (const inv of rows || []) {
    const co = (inv as any).companies || {};
    if (co.billing_mode !== 'card' || !co.card_ready || !co.stripe_customer || !co.card_pm || !(Number(inv.amount) > 0)) { skipped++; continue; }
    const fee = Math.round(Number(inv.amount) * CARD_FEE * 100) / 100;
    const total = Math.round((Number(inv.amount) + fee) * 100);
    const ref = `INV-${String(inv.id).slice(0, 8).toUpperCase()}`;
    const r = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `bp-inv-${inv.id}-${inv.attempts}` },
      body: new URLSearchParams({
        amount: String(total), currency: 'usd', customer: co.stripe_customer, payment_method: co.card_pm,
        off_session: 'true', confirm: 'true', description: `Brightpeer ${ref} – expert hours, week of ${inv.week_start}`,
        'metadata[invoice_id]': String(inv.id),
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.status === 'succeeded') {
      await db.from('invoices').update({ status: 'paid', paid_at: new Date().toISOString(), paid_via: 'card', card_fee: fee, stripe_pi: d.id, error: null, attempts: inv.attempts + 1 }).eq('id', inv.id);
      paid++;
    } else {
      const msg = String(d.error?.message || d.last_payment_error?.message || d.status || 'card payment failed').slice(0, 300);
      await db.from('invoices').update({ error: msg, stripe_pi: d.id || d.error?.payment_intent?.id || null, attempts: inv.attempts + 1 }).eq('id', inv.id);
      failed++;
    }
  }
  return json({ created, paid, failed, skipped });
});
