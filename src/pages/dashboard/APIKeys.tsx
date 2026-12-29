import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { SUPABASE_URL, supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";

type Connection = { id: string; name: string; expires_at: string; write_enabled: boolean };

async function manage(body: { action: "list" | "create" | "revoke"; name?: string; id?: string; write?: boolean }) {
  const { data, error } = await supabase.functions.invoke("mcp/connections", { body });
  if (error) {
    const reply = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
    throw new Error(reply?.error || "Could not manage MCP connections. Try again.");
  }
  return data;
}

const ConnectionManager = () => {
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    manage({ action: "list" })
      .then(({ connections, can_write }) => {
        if (active) {
          setConnections(connections);
          setCanWrite(can_write === true);
        }
      })
      .catch((error: Error) => { if (active) setLoadError(error.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [reload]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const { connection, token } = await manage({ action: "create", name: name.trim(), write: canWrite && write });
      setConnections((current) => [connection, ...(current ?? [])]);
      setToken(token);
      setName("");
      setWrite(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create connection");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await manage({ action: "revoke", id });
      setToken("");
      setConnections((current) => current?.filter((connection) => connection.id !== id) ?? []);
      toast.success("Connection revoked");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke connection");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-3xl font-semibold">Post MCP connections</h1>
        <p className="mt-2 text-muted-foreground">
          A connected client can read your posts, including drafts and captions, and see your connected social accounts.
          Tokens are read-only by default. On Growth, you can opt in to let a trusted client create and publish text drafts.
        </p>
        <Link to="/mcp" className="mt-2 inline-block text-sm text-primary underline">Setup instructions</Link>
      </div>
      <Card>
        <CardContent className="space-y-4 p-5 sm:p-6">
          {loadError ? (
            <div role="alert" className="space-y-2">
              <p>{loadError}</p>
              <Button variant="outline" onClick={() => { setBusy(true); setLoadError(""); setReload((attempt) => attempt + 1); }}>Retry</Button>
            </div>
          ) : (
            <form className="space-y-2" onSubmit={create}>
              <Label htmlFor="mcp-name">Connection name</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="mcp-name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Cursor" />
                <Button type="submit" disabled={busy || !name.trim()}>{canWrite && write ? "Create read & write token" : "Create read-only token"}</Button>
              </div>
              {canWrite && (
                <div className="flex items-start gap-2 py-2">
                  <Checkbox id="mcp-write" checked={write} onCheckedChange={(value) => setWrite(value === true)} className="mt-0.5" />
                  <Label htmlFor="mcp-write">Allow this client to create drafts and publish them to your connected social accounts.</Label>
                </div>
              )}
            </form>
          )}
          {token && (
            <div className="space-y-2 rounded-lg border p-3">
              <Label htmlFor="mcp-token">Copy this token now. It won’t be shown again.</Label>
              <Input id="mcp-token" readOnly value={token} autoComplete="off" spellCheck={false} onFocus={(event) => event.target.select()} />
              <p className="break-all text-xs text-muted-foreground">Endpoint: {SUPABASE_URL}/functions/v1/mcp</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => navigator.clipboard.writeText(token)
                  .then(() => toast.success("Token copied"), () => toast.error("Select and copy the token manually"))}>Copy token</Button>
                <Button size="sm" variant="outline" onClick={() => setToken("")}>Hide token</Button>
              </div>
            </div>
          )}
          <h2 className="font-semibold">Active connections</h2>
          {!connections && !loadError && <p className="text-sm text-muted-foreground">Loading connections…</p>}
          {connections?.length === 0 && <p className="text-sm text-muted-foreground">No active connections.</p>}
          {connections?.map((connection) => (
            <div key={connection.id} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div className="min-w-0">
                <p className="break-words font-medium">{connection.name}</p>
                <p className="text-sm text-muted-foreground">
                  {connection.write_enabled && canWrite ? "Read & write" : "Read-only"} · Expires {new Date(connection.expires_at).toLocaleDateString()}
                </p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => revoke(connection.id)}>Revoke</Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

const APIKeys = () => {
  const { user } = useAuth();
  return user ? <ConnectionManager key={user.id} /> : null;
};

export default APIKeys;
