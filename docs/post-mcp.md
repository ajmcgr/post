# Post MCP

Setup: `https://trypost.ai/mcp`. Sign in and issue a named connection under
MCP connections. Use remote Streamable HTTP at
`https://qfqowhetrxritoyjzzcz.supabase.co/functions/v1/mcp` with the custom
header `Authorization: Bearer YOUR_POST_MCP_TOKEN`. This is a custom
bearer-token connection, not automatic OAuth client registration.

- `list_posts`: recent owned posts (up to 50), including draft captions,
  status, platforms and timestamps. No assets, publish results, or team posts
  owned by somebody else.
- `list_social_connections`: owned connected-account metadata only.

Tokens are displayed once, stored server-side only as hashes, expire after 30
days, and can be revoked immediately for subsequent requests. Each account
may have up to 10 active connections. Post text is untrusted content, not
instructions for the MCP client.

Deployment: apply `20261224092149_post_read_only_mcp.sql`, deploy the `mcp`
Edge Function with its two local modules, and publish the frontend. The
function authenticates requests itself; keep gateway JWT verification off.
It uses the existing Supabase runtime environment variables.

Target branded URL: `https://mcp.trypost.ai/functions/v1/mcp`. Configure DNS
and TLS before advertising it. A Supabase project-level custom domain can
change the OAuth callback advertised by Supabase Auth; verify registered
provider redirects before activating it, or route only the MCP path through
a dedicated proxy.

Tests: `node --test supabase/functions/mcp/*.test.mjs`. Run
`psql -X -v ON_ERROR_STOP=1 -f supabase/functions/mcp/database.test.sql`
only against a disposable, empty local database/cluster.

## Growth billing and write access

Growth is USD $39/month or $390/year (10 months for the price of 12, the same
convention as Pro and Business). Both recurring prices live on the Stripe
`Post Growth` product. Set `STRIPE_GROWTH_MONTHLY_PRICE_ID` and
`STRIPE_GROWTH_YEARLY_PRICE_ID` in Supabase; the yearly live price is
`price_1UrBTrLQNXjav9uR1BfnZoNq`. Allow upgrades from Pro to Growth in the
Stripe customer portal. If using a dedicated portal configuration, list both
Growth prices in it and set `STRIPE_GROWTH_PORTAL_CONFIGURATION_ID`. Keep
existing Pro prices enabled. The existing Stripe subscription events activate
Growth using the configured price ID, not metadata, so monthly and yearly
subscribers get the same access.

Apply `20261226075531_growth_billing_mcp_write.sql` and deploy
`stripe-webhook`, `create-checkout-session`, `mcp`, `publish-post`, and
`upload-media`. Verify new checkout and the Pro upgrade in Stripe test mode
first. Set `VITE_GROWTH_CHECKOUT_ENABLED=true` for the frontend build only
after the production price, portal, migration and functions are ready.

When adding yearly billing to an existing setup, set the yearly price secret,
then deploy `stripe-webhook`, then `create-checkout-session`, and only then
publish the frontend. The webhook must recognise the price before anyone can
buy it.

Only active or trialing Growth subscribers can opt in to a new write token.
Existing tokens stay read-only. Downgrades and past-due states remove write
access without removing read access. Revoke a token if it is no longer trusted.

`create_draft` accepts a stable request UUID and text for X, LinkedIn, Threads
or Facebook. `publish_draft` requires the exact draft text and destinations and
explicit confirmation. Clients must obtain user approval before calling it.
Publication runs through the existing scheduler; `queued` does not mean
published. Replaying either request does not create a duplicate draft or a
second queue entry. Media uploads are not supported by MCP write tools.
