import { Link } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { SUPABASE_URL } from "@/lib/supabase";

export default function Mcp() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header showSignup />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-12 sm:px-6">
        <h1 className="text-4xl font-semibold">Post MCP</h1>
        <p className="text-muted-foreground">Connect an MCP client to read your Post drafts, scheduled and published posts, and connected social account details. Growth adds optional access to create text drafts and publish them to connected accounts. Provider credentials are never shared.</p>
        <ol className="list-decimal space-y-3 pl-6">
          <li>Sign in to Post and create a token under MCP connections. Choose read-only access unless you want to allow a trusted client to write.</li>
          <li>Set up a remote Streamable HTTP server in a client that supports custom headers. Use the endpoint below and set the Authorization header to <code>Bearer YOUR_TOKEN</code>.</li>
          <li>Reconnect to discover <code>list_posts</code> and <code>list_social_connections</code>.</li>
        </ol>
        <p className="text-sm text-muted-foreground">Growth write tokens also unlock <code>create_draft</code> and <code>publish_draft</code> for text posts on X, LinkedIn, Threads and Facebook. Review the text and destinations before confirming. Confirmed posts are queued for the next publishing run.</p>
        <p className="break-all rounded-lg border p-3 text-sm">{SUPABASE_URL}/functions/v1/mcp</p>
        <p className="text-sm text-muted-foreground">Tokens expire after 30 days and can be revoked at any time. Share them only with a trusted client; don’t paste them into chat. This setup does not use automatic OAuth sign-in.</p>
        <Button asChild><Link to="/dashboard/api-keys">Manage MCP connections</Link></Button>
      </main>
      <Footer />
    </div>
  );
}
