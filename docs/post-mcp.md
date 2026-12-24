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
