// Brightpeer – Stripe for card payments and expert payouts (owner, 04.12.2026: "Verbinden wir Brightpeer jetzt mit Stripe
// für Firmen, die mit Karte zahlen wollen, und um die Fachleute zu bezahlen" – chosen: card fee 3 % paid by the company,
// payouts fully automatic every Wednesday).
// Actions (POST JSON, signed-in user):
//   checkout  { prepayment_id, return_url }  company → Stripe Checkout URL (prepayment + 3 % card fee, USD)
//   connect   { country, return_url }         expert  → Stripe Connect Express onboarding URL
//   status    {}                              expert  → refreshes stripe_ready from Stripe
//   dashboard {}                              expert  → Stripe Express dashboard login link
//   setup_card / card_status / pay_invoice    company → save a card (Checkout setup), read it back, pay an open weekly invoice
// Secret: STRIPE_SECRET_KEY (Supabase → Edge Functions → Secrets).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ALLOWED = ['https://laurajacobshernandez.github.io/Brightpeer/', 'https://brightpeer.com/', 'https://www.brightpeer.com/'];
const CARD_FEE = 0.03;
// Stripe cross-border payouts: platform in Switzerland → connected accounts in US, UK, EEA, Canada, Switzerland.
const COUNTRIES = ['US', 'CA', 'GB', 'CH', 'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

async function stripe(key: string, path: string, params?: Record<string, string>, method = 'POST') {
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params && method !== 'GET' ? new URLSearchParams(params) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, d };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return json({ error: 'not_configured' }, 503);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: 'login' }, 401);
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* empty */ }
  let ret = String(body.return_url || '');
  if (!ALLOWED.some((a) => ret.startsWith(a))) ret = ALLOWED[0] + '#/dashboard';
  const action = String(body.action || '');

  if (action === 'checkout') {
    const id = String(body.prepayment_id || '');
    const { data: p } = await db.from('prepayments').select('id, company_id, amount, status, invoice_no').eq('id', id).maybeSingle();
    if (!p || p.company_id !== user.id) return json({ error: 'not_found' }, 404);
    if (!['requested', 'open'].includes(p.status)) return json({ error: 'not_payable' }, 400);
    const amount = Math.round(Number(p.amount) * 100);
    const fee = Math.round(Number(p.amount) * CARD_FEE * 100);
    const ref = p.invoice_no ? `BP-${p.invoice_no}` : `BP-${p.id.slice(0, 8).toUpperCase()}`;
    const f: Record<string, string> = {
      mode: 'payment',
      success_url: ret,
      cancel_url: ret,
      client_reference_id: p.id,
      'metadata[prepayment_id]': p.id,
      'payment_intent_data[metadata][prepayment_id]': p.id,
      'payment_intent_data[description]': `Brightpeer prepayment ${ref}`,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(amount),
      'line_items[0][price_data][product_data][name]': `Brightpeer prepayment ${ref}`,
      'line_items[1][quantity]': '1',
      'line_items[1][price_data][currency]': 'usd',
      'line_items[1][price_data][unit_amount]': String(fee),
      'line_items[1][price_data][product_data][name]': 'Card payment fee (3 %)',
    };
    if (user.email) f.customer_email = user.email;
    const { ok, d } = await stripe(key, 'checkout/sessions', f);
    if (!ok || !d.url) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
    await db.from('prepayments').update({ stripe_session: d.id }).eq('id', p.id);
    return json({ url: d.url });
  }

  if (action === 'setup_card' || action === 'card_status' || action === 'pay_invoice') {
    const { data: co } = await db.from('companies').select('id, company_name, stripe_customer, card_ready').eq('id', user.id).maybeSingle();
    if (!co) return json({ error: 'not_company' }, 403);
    let cust = co.stripe_customer as string | null;
    const ensureCustomer = async () => {
      if (cust) return cust;
      const f: Record<string, string> = { name: String(co.company_name || ''), 'metadata[company_id]': user.id };
      if (user.email) f.email = user.email;
      const { ok, d } = await stripe(key, 'customers', f);
      if (!ok || !d.id) return null;
      cust = d.id;
      await db.from('companies').update({ stripe_customer: cust }).eq('id', user.id);
      return cust;
    };

    if (action === 'setup_card') {
      if (!(await ensureCustomer())) return json({ error: 'stripe_failed' }, 502);
      const sep = ret.includes('?') ? '&' : '?';
      const { ok, d } = await stripe(key, 'checkout/sessions', {
        mode: 'setup', currency: 'usd', customer: cust!, 'payment_method_types[0]': 'card',
        success_url: ret.replace('#', `${sep}card=1#`), cancel_url: ret, 'metadata[company_id]': user.id,
      });
      if (!ok || !d.url) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
      return json({ url: d.url });
    }

    if (action === 'card_status') {
      if (!cust) return json({ ready: false });
      const { ok, d } = await stripe(key, `customers/${cust}/payment_methods?type=card&limit=1`, undefined, 'GET');
      const pm = ok && Array.isArray(d.data) ? d.data[0] : null;
      if (!pm) { await db.from('companies').update({ card_ready: false }).eq('id', user.id); return json({ ready: false }); }
      await stripe(key, `customers/${cust}`, { 'invoice_settings[default_payment_method]': pm.id });
      await db.from('companies').update({ card_pm: pm.id, card_ready: true, card_brand: pm.card?.brand || null, card_last4: pm.card?.last4 || null }).eq('id', user.id);
      return json({ ready: true, brand: pm.card?.brand || '', last4: pm.card?.last4 || '' });
    }

    const id = String(body.invoice_id || '');
    const { data: inv } = await db.from('invoices').select('id, company_id, amount, status, week_start').eq('id', id).maybeSingle();
    if (!inv || inv.company_id !== user.id) return json({ error: 'not_found' }, 404);
    if (inv.status !== 'open') return json({ error: 'not_payable' }, 400);
    await ensureCustomer();
    const amount = Math.round(Number(inv.amount) * 100);
    const fee = Math.round(Number(inv.amount) * CARD_FEE * 100);
    const ref = `INV-${String(inv.id).slice(0, 8).toUpperCase()}`;
    const f: Record<string, string> = {
      mode: 'payment', success_url: ret, cancel_url: ret, client_reference_id: inv.id,
      'metadata[invoice_id]': inv.id, 'payment_intent_data[metadata][invoice_id]': inv.id,
      'payment_intent_data[description]': `Brightpeer ${ref}`, 'payment_intent_data[setup_future_usage]': 'off_session',
      'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(amount),
      'line_items[0][price_data][product_data][name]': `Brightpeer ${ref} – expert hours, week of ${inv.week_start}`,
      'line_items[1][quantity]': '1', 'line_items[1][price_data][currency]': 'usd',
      'line_items[1][price_data][unit_amount]': String(fee),
      'line_items[1][price_data][product_data][name]': 'Card payment fee (3 %)',
    };
    if (cust) f.customer = cust;
    const { ok, d } = await stripe(key, 'checkout/sessions', f);
    if (!ok || !d.url) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
    await db.from('invoices').update({ stripe_session: d.id }).eq('id', inv.id);
    return json({ url: d.url });
  }

  // expert actions
  const { data: ex } = await db.from('experts').select('id, stripe_account, stripe_ready').eq('id', user.id).maybeSingle();
  if (!ex) return json({ error: 'not_expert' }, 403);

  const refresh = async (acct: string) => {
    const { ok, d } = await stripe(key, 'accounts/' + acct, undefined, 'GET');
    if (!ok) return null;
    const ready = !!d.payouts_enabled && d.capabilities?.transfers === 'active';
    await db.from('experts').update({ stripe_ready: ready }).eq('id', user.id);
    return { ready, details_submitted: !!d.details_submitted };
  };

  if (action === 'connect') {
    let acct = ex.stripe_account as string | null;
    if (!acct) {
      const country = String(body.country || '').toUpperCase();
      if (!COUNTRIES.includes(country)) return json({ error: 'country_not_supported' }, 400);
      const f: Record<string, string> = {
        type: 'express',
        country,
        'capabilities[card_payments][requested]': 'true',
        'capabilities[transfers][requested]': 'true',
        'business_profile[product_description]': 'Independent expert work for Brightpeer clients',
        'metadata[expert_id]': user.id,
      };
      if (user.email) f.email = user.email;
      const { ok, d } = await stripe(key, 'accounts', f);
      if (!ok || !d.id) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
      acct = d.id;
      await db.from('experts').update({ stripe_account: acct, stripe_country: country, stripe_ready: false, payout_method: 'stripe' }).eq('id', user.id);
    }
    const { ok, d } = await stripe(key, 'account_links', { account: acct!, type: 'account_onboarding', refresh_url: ret, return_url: ret });
    if (!ok || !d.url) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
    return json({ url: d.url });
  }

  if (action === 'status') {
    if (!ex.stripe_account) return json({ connected: false, ready: false });
    const s = await refresh(ex.stripe_account);
    return json({ connected: true, ready: !!s?.ready, details_submitted: !!s?.details_submitted });
  }

  if (action === 'dashboard') {
    if (!ex.stripe_account) return json({ error: 'not_connected' }, 400);
    const { ok, d } = await stripe(key, `accounts/${ex.stripe_account}/login_links`, {});
    if (!ok || !d.url) return json({ error: 'stripe_failed', detail: String(d.error?.message || '').slice(0, 200) }, 502);
    return json({ url: d.url });
  }

  return json({ error: 'action' }, 400);
});
