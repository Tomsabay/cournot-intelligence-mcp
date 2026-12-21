#!/usr/bin/env node
/**
 * Cournot Protocol Intelligence MCP Server (stdio JSON-RPC 2.0, MCP 2024-11-05)
 * Zero external dependencies — runs on Node.js >= 20.
 */

import readline from "node:readline";
import {
  resolveMarkets,
  queryProbability,
  rankDivergence,
  inspectX402Routes,
  getAccountBalance,
  runCompatibilityAudit,
} from "./cournot-api.mjs";

const SERVER_INFO = {
  name: "cournot-intelligence-mcp",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "cournot_resolve_markets",
    description:
      "FREE (charged=false). Disambiguate a natural-language prediction-market question against live Cournot indexed markets (Polymarket, Kalshi, etc.), returning normalized titles, live market_outcome_price, matching_confidence, and auto-selection status.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Natural-language prediction market event question." },
        limit: { type: "integer", minimum: 1, maximum: 10, default: 5, description: "Max candidate markets (1-10)." },
      },
      required: ["message"],
    },
  },
  {
    name: "cournot_query_probability",
    description:
      "Query Cournot's live Proof-of-Reasoning probability assessment for 1-10 resolved market IDs. Uses free IP quota, COURNOT_API_KEY prepaid calls, or x402 PAYMENT-SIGNATURE; returns decoded Base USDC / BNB USD1 x402 routes on HTTP 402.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Original event question." },
        market_ids: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 10,
          description: "1 to 10 market IDs returned by cournot_resolve_markets.",
        },
        payment_signature: { type: "string", description: "Optional signed x402 PAYMENT-SIGNATURE header for per-call replay." },
      },
      required: ["message", "market_ids"],
    },
  },
  {
    name: "cournot_rank_divergence",
    description:
      "Fetch live cross-venue divergence rankings comparing Cournot model probability vs Polymarket/Kalshi/Limitless/Myriad/Predict.fun prices (returns decoded Base USDC / BNB USD1 x402 payment routes if HTTP 402).",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100, default: 10, description: "Number of ranked divergence rows (1-100)." },
        payment_signature: { type: "string", description: "Optional signed x402 PAYMENT-SIGNATURE header." },
      },
    },
  },
  {
    name: "cournot_inspect_x402_routes",
    description:
      "Zero-spend live probe of Cournot's x402 v2 settlement routes (Base Mainnet USDC & BNB Smart Chain USD1 EIP-3009) for prepaid packs (starter/pro/scale) or per-call divergence.",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          enum: ["starter", "pro", "scale", "per_call_divergence"],
          default: "starter",
          description: "Target SKU or per-call route to inspect.",
        },
      },
    },
  },
  {
    name: "cournot_account_balance",
    description:
      "Check configured COURNOT_API_KEY prepaid balance (strictly masks API key) or display anonymous quota + prepaid pack catalog.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "cournot_x402_compatibility_audit",
    description:
      "Run a live multi-endpoint diagnostic against interface.cournot.ai verifying resolve latency, x402 v2 multi-chain headers (Base USDC + BNB USD1), and browser CORS header findings.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

async function handleToolCall(name, args = {}) {
  switch (name) {
    case "cournot_resolve_markets":
      return await resolveMarkets({ message: args.message, limit: args.limit });
    case "cournot_query_probability":
      return await queryProbability({
        message: args.message,
        marketIds: args.market_ids,
        paymentSignature: args.payment_signature,
      });
    case "cournot_rank_divergence":
      return await rankDivergence({
        limit: args.limit ?? 10,
        paymentSignature: args.payment_signature,
      });
    case "cournot_inspect_x402_routes":
      return await inspectX402Routes({ target: args.target || "starter" });
    case "cournot_account_balance":
      return await getAccountBalance({});
    case "cournot_x402_compatibility_audit":
      return await runCompatibilityAudit({});
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (method === "notifications/initialized" || method === "notifications/cancelled") return;
  try {
    if (method === "initialize") {
      return send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
    }
    if (method === "tools/list") {
      return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    }
    if (method === "tools/call") {
      const result = await handleToolCall(params?.name, params?.arguments || {});
      return send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
      });
    }
    if (method === "ping") {
      return send({ jsonrpc: "2.0", id, result: {} });
    }
    if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ error: err.message }) }],
        },
      });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line) => {
  if (!line.trim()) return;
  try {
    handleRequest(JSON.parse(line));
  } catch (err) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } });
  }
});
