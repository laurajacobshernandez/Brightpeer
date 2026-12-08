
export const CONFIG = {
  SUPABASE_URL: 'https://wlslnfgfbcanfwlbxaap.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_3HcZY0wfDpm6Vdj7zOIUoA_NiltZvGL',

  BANK: { holder: '', iban: '', bic: '', bank: '' },

  COMPANY: {
    name: 'Brightpeer, owner Laura Hernandez',
    address: 'Solothurn, Switzerland',
    email: 'hello@brightpeer.com',
    uid: '', // optional: CHE-XXX.XXX.XXX (leave empty if you have none),
  },

  GOOGLE_LOGIN: true,
  MICROSOFT_LOGIN: true,

  PREPAYMENT_ONLY: true,
  STRIPE_CARDS: false,
  STRIPE_PAYOUTS: false,
  CARD_BILLING: false,
  LOW_BALANCE: 500, // USD – below this the balance is shown as low

  HIRING: { monthly: 299, feePct: 30 },

  SOCIAL: {
    instagram: 'https://www.instagram.com/brightpeerr',
    linkedin: '',
    x: 'https://x.com/brightpeerr',
    youtube: '',
  },
};
