# C7 Supabase MCP (thin, service-role)

Stdio MCP server that lets Claude Desktop talk to this project's Supabase
backend using **only** `SUPABASE_SERVICE_ROLE_KEY` — no Supabase PAT, no
Management API.

## 1. Install

```bash
cd mcp-server
npm install
```

## 2. Create the SQL helpers (one-time)

Run in the SQL editor of your Supabase project. These functions are
`SECURITY DEFINER` and granted only to `service_role`.

```sql
-- read-only SELECT helper
create or replace function public.mcp_sql_select(_q text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  if _q !~* '^\s*(select|with)\s' then
    raise exception 'only SELECT/WITH allowed';
  end if;
  execute 'select coalesce(jsonb_agg(t), ''[]''::jsonb) from (' || _q || ') t' into result;
  return result;
end $$;
revoke all on function public.mcp_sql_select(text) from public, anon, authenticated;
grant execute on function public.mcp_sql_select(text) to service_role;

-- (optional) write helper — only enable if you trust the channel
create or replace function public.mcp_sql_execute(_q text)
returns text language plpgsql security definer set search_path = public as $$
begin
  execute _q;
  return 'OK';
end $$;
revoke all on function public.mcp_sql_execute(text) from public, anon, authenticated;
grant execute on function public.mcp_sql_execute(text) to service_role;
```

## 3. Claude Desktop config

Add this to `~/Library/Application Support/Claude/claude_desktop_config.json`
(macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "c7-supabase": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/index.mjs"],
      "env": {
        "SUPABASE_URL": "https://bmtjibrqehallcnjhjlf.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "eyJhbGciOi...your-service-role-key...",
        "ALLOW_WRITES": "0"
      }
    }
  }
}
```

Restart Claude Desktop. The `c7-supabase` server should appear in the
tools menu with: `sql_select`, `list_tables`, `describe_table`, `rpc_call`,
`invoke_edge_function`, `storage_list_buckets`, and (if `ALLOW_WRITES=1`)
`sql_execute`.

## Security notes

- Service-role key bypasses RLS. Keep this config file private.
- Default mode is **read-only** (writes disabled).
- Server logs go to stderr only; no data leaves your machine.
