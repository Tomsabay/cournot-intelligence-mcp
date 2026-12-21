# cournot-intelligence-mcp

Zero-dependency **Model Context Protocol (MCP)** server + live browser playground for **[Cournot Protocol](https://cournot.ai)** (`https://interface.cournot.ai/intelligence/v1/*`).

> **Live Playground (Zero Backend Proxy):** https://tomsabay.github.io/cournot-intelligence-mcp/

## Why This Exists

Cournot's official [`cournot-skills`](https://github.com/Cournot-AI/cournot-skills) CLI skill has 31,500+ installs for OpenClaw / Claude Code, but MCP-native clients (**Claude Desktop, Cursor, Windsurf, Cline, Zed, OpenAI Agents SDK**) have no native stdio MCP server.

`cournot-intelligence-mcp` wraps Cournot's live production Intelligence API and x402 v2 payment protocol into 6 typed MCP tools with **zero external npm dependencies** (`Node.js >= 20`).

## Exposed MCP Tools (6)

| Tool | Endpoint | Billing | Purpose |
|---|---|---|---|
| `cournot_resolve_markets` | `POST /intelligence/v1/resolve` | **FREE (`charged: false`)** | Natural-language market disambiguation + official title normalization + auto-pick confidence heuristic (`>=0.85` & `>=0.15` lead). |
| `cournot_query_probability` | `POST /intelligence/v1/probability` | Free IP / Prepaid / x402 `$0.05` | Live Proof-of-Reasoning probability assessment with automatic x402 v2 route decoding on `HTTP 402`. |
| `cournot_rank_divergence` | `GET /intelligence/v1/divergence` | Free IP / Prepaid / x402 `$0.05` | Ranked cross-venue divergence table (Kalshi, Polymarket, Limitless, Myriad, Predict.fun) with strict 1–100 validation. |
| `cournot_inspect_x402_routes` | `POST /intelligence/v1/packs` | **FREE (`HTTP 402` probe)** | Decodes live `payment-required` x402 v2 routes for Base Mainnet USDC (`eip155:8453`) & BNB Chain USD1 EIP-3009 (`eip155:56`). |
| `cournot_account_balance` | `GET /intelligence/v1/account` | **FREE** | Masked `ck_live_*` balance check and pack catalog (`starter`, `pro`, `scale`). |
| `cournot_x402_compatibility_audit` | Multi-endpoint | **FREE** | Live latency & protocol DX audit (including browser CORS header inspection). |

## Quick Start

```bash
git clone https://github.com/Tomsabay/cournot-intelligence-mcp.git
cd cournot-intelligence-mcp
npm run test:live
```

### Claude Desktop / Cursor / Windsurf Config

```json
{
  "mcpServers": {
    "cournot": {
      "command": "node",
      "args": ["/absolute/path/to/cournot-intelligence-mcp/src/mcp-server.mjs"],
      "env": {
        "COURNOT_API_KEY": ""
      }
    }
  }
}
```

## Live Protocol DX Finding Surfaced During Integration

When probing `POST /intelligence/v1/packs` and `GET /intelligence/v1/divergence` live:
- `interface.cournot.ai` returns clean x402 v2 Base Mainnet USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`) and BNB Chain USD1 EIP-3009 (`0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d`) headers in `payment-required`.
- However, `Access-Control-Expose-Headers` currently only exposes `Content-Length,X-Token` (omitting `payment-required`), preventing browser-side x402 wallets from reading the 402 challenge directly. Appending `payment-required` to `Access-Control-Expose-Headers` unlocks browser-native x402 payment flows.

## License

MIT — Built by [Shaofeng Zhao (@Tomsabay)](https://github.com/Tomsabay).
