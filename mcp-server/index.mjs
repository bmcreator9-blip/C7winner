#!/usr/bin/env node
/**
 * C7 Casinos — Thin Supabase MCP server (stdio)
 *
 * Auth: SUPABASE_SERVICE_ROLE_KEY only (no PAT required).
 * Transport: stdio — connect from Claude Desktop via claude_desktop_config.json.
 *
 * Exposes read/write tools scoped through service-role:
 *   - sql_select        : run a SELECT (read-only, guarded)
 *   - sql_execute       : run any SQL (DANGEROUS — disabled unless ALLOW_WRITES=1)
 *   - list_tables       : list tables in a schema (default: public)
 *   - describe_table    : columns + types for a table
 *   - rpc_call          : call a Postgres function via PostgREST
 *   - list_edge_functions
 *   - invoke_edge_function
 *   - storage_list_buckets
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://smcwrriaraptzjhqdktg.supabase.co";
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ALLOW_WRITES = process.env.ALLOW_WRITES === "1";

if (!SERVICE_ROLE) {
  console.error("FATAL: SUPABASE_SERVICE_ROLE_KEY env var is required");
  process.exit(1);
}

const PROJECT_REF = new URL(SUPABASE_URL).host.split(".")[0];
const sb = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/* ---------- helpers ---------- */
const ok = (data) => ({
  content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});
const err = (msg) => ({ isError: true, content: [{ type: "text", text: `ERROR: ${msg}` }] });

/** Call a generic RPC. We rely on a SECURITY DEFINER fn `mcp_exec_sql` you can create,
 *  but fall back to PostgREST `rpc` for any function name. */
async function rpc(fnName, args) {
  const { data, error } = await sb.rpc(fnName, args);
  if (error) throw new Error(error.message);
  return data;
}

/** SELECT via a server-side helper if present, else via Management-style trick.
 *  We expect you to create this once (idempotent):
 *
 *    create or replace function public.mcp_sql_select(_q text)
 *    returns jsonb language plpgsql security definer set search_path = public as $$
 *    declare result jsonb;
 *    begin
 *      if _q !~* '^\\s*(select|with)\\s' then raise exception 'only SELECT/WITH allowed'; end if;
 *      execute 'select coalesce(jsonb_agg(t), ''[]''::jsonb) from (' || _q || ') t' into result;
 *      return result;
 *    end $$;
 *    revoke all on function public.mcp_sql_select(text) from public, anon, authenticated;
 *    grant execute on function public.mcp_sql_select(text) to service_role;
 */
async function selectSQL(q) {
  return rpc("mcp_sql_select", { _q: q });
}

/* ---------- tool definitions ---------- */
const TOOLS = [
  {
    name: "sql_select",
    description:
      "Run a read-only SELECT / WITH query. Returns rows as JSON. Requires server-side fn public.mcp_sql_select(text).",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "SELECT or WITH ... SELECT" } },
      required: ["query"],
    },
  },
  {
    name: "list_tables",
    description: "List tables in a schema (default public).",
    inputSchema: {
      type: "object",
      properties: { schema: { type: "string", default: "public" } },
    },
  },
  {
    name: "describe_table",
    description: "Return column name, type, nullable, default for a table.",
    inputSchema: {
      type: "object",
      properties: {
        schema: { type: "string", default: "public" },
        table: { type: "string" },
      },
      required: ["table"],
    },
  },
  {
    name: "rpc_call",
    description: "Invoke a Postgres function via PostgREST (service-role).",
    inputSchema: {
      type: "object",
      properties: {
        fn: { type: "string" },
        args: { type: "object", default: {} },
      },
      required: ["fn"],
    },
  },
  {
    name: "invoke_edge_function",
    description: "POST to a deployed edge function with a JSON body.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        body: { type: "object", default: {} },
        headers: { type: "object", default: {} },
      },
      required: ["name"],
    },
  },
  {
    name: "storage_list_buckets",
    description: "List storage buckets.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "sql_execute",
    description:
      "Run arbitrary SQL. DISABLED unless ALLOW_WRITES=1 is set in the env. Requires public.mcp_sql_execute(text).",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

/* ---------- server ---------- */
const server = new Server(
  { name: "c7-supabase-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: a = {} } = req.params;
  try {
    switch (name) {
      case "sql_select":
        return ok(await selectSQL(String(a.query)));

      case "list_tables": {
        const schema = a.schema || "public";
        const rows = await selectSQL(
          `select table_name from information_schema.tables where table_schema = '${schema.replace(/'/g, "''")}' and table_type='BASE TABLE' order by table_name`
        );
        return ok(rows);
      }

      case "describe_table": {
        const schema = (a.schema || "public").replace(/'/g, "''");
        const table = String(a.table).replace(/'/g, "''");
        const rows = await selectSQL(
          `select column_name, data_type, is_nullable, column_default
             from information_schema.columns
            where table_schema='${schema}' and table_name='${table}'
            order by ordinal_position`
        );
        return ok(rows);
      }

      case "rpc_call":
        return ok(await rpc(String(a.fn), a.args || {}));

      case "invoke_edge_function": {
        const url = `${SUPABASE_URL}/functions/v1/${a.name}`;
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_ROLE}`,
            apikey: SERVICE_ROLE,
            ...(a.headers || {}),
          },
          body: JSON.stringify(a.body || {}),
        });
        const text = await res.text();
        return ok({ status: res.status, body: tryJson(text) });
      }

      case "storage_list_buckets": {
        const { data, error } = await sb.storage.listBuckets();
        if (error) throw new Error(error.message);
        return ok(data);
      }

      case "sql_execute": {
        if (!ALLOW_WRITES) return err("sql_execute disabled. Set ALLOW_WRITES=1 to enable.");
        const data = await rpc("mcp_sql_execute", { _q: String(a.query) });
        return ok(data);
      }

      default:
        return err(`unknown tool: ${name}`);
    }
  } catch (e) {
    return err(e?.message || String(e));
  }
});

function tryJson(t) {
  try { return JSON.parse(t); } catch { return t; }
}

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`c7-supabase-mcp ready (project=${PROJECT_REF}, writes=${ALLOW_WRITES})`);
