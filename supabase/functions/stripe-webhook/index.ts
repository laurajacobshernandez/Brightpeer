// Brightpeer – Stripe webhook (04.12.2026). verify_jwt = false; every event is checked with the Stripe signature.
// Secrets: STRIPE_WEBHOOK_SECRET (endpoint for "Your account" events) and optionally STRIPE_CONNECT_WEBHOOK_SECRET
// (endpoint for "Connected accounts" events). URL: https://wlslnfgfbcanfwlbxaap.supabase.co/functions/v1/stripe-webhook
// Events: checkout.session.completed, checkout.session.async_payment_succeeded → prepayment or weekly invoice paid;
//         account.updated → expert ready for payouts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const enc = new TextEncoder();
async function hmac(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function verify(body: string, header: string, secrets: string[]) {
  const parts = Object.fromEntries(header.split(',').map((x) => x.split('=') as [string, string]).filter((x) => x[0] !== 'v1'));
  const v1 = header.split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
  const t = parts.t;
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  for (const s of secrets) {
    const exp = await hmac(s, `${t}.${body}`);
    if (v1.some((v) => safeEq(v, exp))) return true;
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const secrets = [Deno.env.get('STRIPE_WEBHOOK_SECRET'), Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET')].filter(Boolean) as string[];
  if (!secrets.length) return new Response('not configured', { status: 503 });
  const body = await req.text();
  if (!(await verify(body, req.headers.get('stripe-signature') || '', secrets))) return new Response('bad signature', { status: 400 });
  const ev = JSON.parse(body);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const o = ev.data?.object || {};

  if ((ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') && o.payment_status === 'paid') {
    const id = o.metadata?.prepayment_id;
    if (id) {
      const { data: p } = await db.from('prepayments').select('id, amount, status').eq('id', id).maybeSingle();
      if (p && p.status !== 'paid') {
        const total = Number(o.amount_total || 0) / 100;
        const fee = Math.max(0, Math.round((total - Number(p.amount)) * 100) / 100);
        await db.from('prepayments').update({ status: 'paid', paid_at: new Date().toISOString(), paid_via: 'card', card_fee: fee, stripe_session: o.id }).eq('id', id);
      }
    }
  }

  if ((ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') && o.payment_status === 'paid' && o.metadata?.invoice_id) {
    const { data: inv } = await db.from('invoices').select('id, amount, status').eq('id', o.metadata.invoice_id).maybeSingle();
    if (inv && inv.status !== 'paid') {
      const total = Number(o.amount_total || 0) / 100;
      const fee = Math.max(0, Math.round((total - Number(inv.amount)) * 100) / 100);
      await db.from('invoices').update({ status: 'paid', paid_at: new Date().toISOString(), paid_via: 'card', card_fee: fee, error: null, stripe_pi: o.payment_intent || null }).eq('id', inv.id);
    }
  }

  if (ev.type === 'account.updated' && o.id) {
    const ready = !!o.payouts_enabled && o.capabilities?.transfers === 'active';
    await db.from('experts').update({ stripe_ready: ready }).eq('stripe_account', o.id);
  }

  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
