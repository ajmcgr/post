// Runs the real checkout and webhook handlers with Stripe and Supabase replaced by fakes.
// node --test supabase/functions/create-checkout-session/growth-billing.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const env = {
  STRIPE_SECRET_KEY: 'fake',
  STRIPE_WEBHOOK_SECRET: 'fake',
  STRIPE_PRO_MONTHLY_PRICE_ID: 'pro_month',
  STRIPE_PRO_YEARLY_PRICE_ID: 'pro_year',
  STRIPE_GROWTH_MONTHLY_PRICE_ID: 'growth_month',
  STRIPE_GROWTH_YEARLY_PRICE_ID: 'growth_year',
  STRIPE_GROWTH_PORTAL_CONFIGURATION_ID: 'growth_portal',
};
const price = (unit_amount, interval) => ({
  active: true, currency: 'usd', unit_amount,
  recurring: { interval, interval_count: 1, usage_type: 'licensed' },
});

function load(path, stripe, admin) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8').replace(/^import .*$/gm, '');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  let handler;
  new Function('serve', 'Stripe', 'createClient', 'Deno', 'console', outputText)(
    (fn) => { handler = fn; },
    function Stripe() { return stripe; },
    () => admin,
    { env: { get: (name) => env[name] } },
    { log() {}, error() {} },
  );
  return handler;
}

async function checkout(body, { growthYearly = price(39000, 'year'), current } = {}) {
  const calls = {};
  const stripe = {
    prices: { retrieve: async (id) => (id === 'growth_year' ? growthYearly : price(3900, 'month')) },
    subscriptions: {
      list: async () => ({
        data: current ? [{ id: 'sub', status: 'active', items: { data: [{ id: 'item', price: { id: current }, quantity: 1 }] } }] : [],
      }),
    },
    checkout: { sessions: { create: async (args) => { calls.checkout = args; return { url: 'checkout-url' }; } } },
    billingPortal: { sessions: { create: async (args) => { calls.portal = args; return { url: 'portal-url' }; } } },
  };
  const admin = {
    auth: { getUser: async () => ({ data: { user: { id: 'user', email: 'a@example.test' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { stripe_customer_id: 'cus', status: 'free' } }) }) }) }),
  };
  const handler = load('./index.ts', stripe, admin);
  const response = await handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer token' }, body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json(), ...calls };
}

test('Growth checkout uses the price for the chosen billing period', async () => {
  for (const [billing, id] of [['monthly', 'growth_month'], ['yearly', 'growth_year']]) {
    const result = await checkout({ plan: 'growth', billing });
    assert.equal(result.status, 200);
    assert.equal(result.checkout.mode, 'subscription');
    assert.deepEqual(result.checkout.line_items, [{ price: id, quantity: 1 }]);
    assert.equal(result.checkout.subscription_data.trial_period_days, 14);
  }
});

test('Growth yearly is refused unless Stripe charges $390 per year', async () => {
  for (const wrong of [price(39000, 'month'), price(46800, 'year'), { ...price(39000, 'year'), active: false }]) {
    const result = await checkout({ plan: 'growth', billing: 'yearly' }, { growthYearly: wrong });
    assert.equal(result.status, 400);
    assert.equal(result.checkout, undefined);
  }
});

test('Pro subscribers move to Growth yearly through the upgrade portal', async () => {
  for (const current of ['pro_month', 'pro_year']) {
    const result = await checkout({ plan: 'growth', billing: 'yearly' }, { current });
    assert.equal(result.checkout, undefined);
    assert.equal(result.portal.configuration, 'growth_portal');
    assert.equal(result.portal.flow_data.subscription_update_confirm.items[0].price, 'growth_year');
  }
});

test('the webhook grants the same Growth plan for monthly and yearly prices', async () => {
  for (const id of ['growth_month', 'growth_year']) {
    let saved;
    const event = {
      id: 'evt', type: 'customer.subscription.updated', created: 1,
      data: { object: { id: 'sub', customer: 'cus', status: 'active', metadata: { user_id: 'user' }, items: { data: [{ price: { id } }] } } },
    };
    const admin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
        insert: async () => ({}),
      }),
      rpc: async (_name, args) => { saved = args; return { data: true }; },
    };
    const handler = load('../stripe-webhook/index.ts', { webhooks: { constructEventAsync: async () => event } }, admin);
    const response = await handler(new Request('https://example.test', { method: 'POST', headers: { 'stripe-signature': 'fake' }, body: '{}' }));
    assert.equal(response.status, 200);
    assert.equal(saved.target_plan, 'growth');
  }
});
