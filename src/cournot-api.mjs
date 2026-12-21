/**
 * Cournot Protocol Intelligence API + x402 v2 Client (Zero Dependencies)
 * Target: https://interface.cournot.ai/intelligence/v1/*
 */

export const PRODUCTION_BASE = "https://interface.cournot.ai";
export const DEV_BASE = "https://dev-interface.cournot.ai";

export const PACK_CATALOG = [
  { pack_id: "starter", name: "Starter", price_usd: 25, calls: 550, per_call_usd: +(25 / 550).toFixed(4) },
  { pack_id: "pro", name: "Pro", price_usd: 100, calls: 2400, per_call_usd: +(100 / 2400).toFixed(4) },
  { pack_id: "scale", name: "Scale", price_usd: 500, calls: 13000, per_call_usd: +(500 / 13000).toFixed(4) },
];

const NETWORK_INFO = {
  "eip155:8453": { chain: "Base Mainnet", symbol: "USDC", decimals: 6, environment: "mainnet" },
  "eip155:84532": { chain: "Base Sepolia", symbol: "USDC", decimals: 6, environment: "testnet" },
  "eip155:56": { chain: "BNB Smart Chain Mainnet", symbol: "USD1", decimals: 18, environment: "mainnet" },
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function resolveApiBase(override) {
  const base = String(override || process.env.COURNOT_API_BASE || PRODUCTION_BASE).replace(/\/$/, "");
  if (base !== PRODUCTION_BASE && base !== DEV_BASE && !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) {
    throw new Error(`Unsupported Cournot API base: ${base}`);
  }
  return base;
}

export function maskApiKey(key) {
  if (!key || typeof key !== "string") return null;
  return `ck_live_...${key.length > 12 ? key.slice(-4) : "****"}`;
}

export function sanitizeSecrets(value) {
  if (typeof value === "string") return value.replace(/ck_live_[A-Za-z0-9_-]+/g, "[REDACTED]");
  if (Array.isArray(value)) return value.map(sanitizeSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      /^(api_?key|payment[-_]?signature|signature|nonce|authorization|privateKey|seedPhrase)$/i.test(k)
        ? "[REDACTED]"
        : sanitizeSecrets(v),
    ])
  );
}

/**
 * Normalize Cournot market display title per skills/cournot/references/query-flow.md
 */
export function normalizeMarketTitle(rawTitle) {
  if (typeof rawTitle !== "string") return "";
  return rawTitle
    .replace(/\bat any time\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b(\d{4})-(\d{2})-(\d{2}) \d{2}:\d{2} UTC\b/g, (match, y, m, d) => {
      const idx = Number(m) - 1;
      if (idx < 0 || idx > 11) return match;
      return `${MONTHS[idx]} ${Number(d)}, ${y}`;
    });
}

function formatAtomicAmount(atomicStr, decimals) {
  const raw = BigInt(String(atomicStr || "0"));
  const divisor = 10n ** BigInt(decimals);
  const whole = raw / divisor;
  const frac = (raw % divisor).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function decodeX402PaymentRequired(headerValue) {
  if (!headerValue) return null;
  try {
    const jsonStr = Buffer.from(headerValue.trim(), "base64").toString("utf8");
    const parsed = JSON.parse(jsonStr);
    const accepts = Array.isArray(parsed.accepts)
      ? parsed.accepts.map((route, idx) => {
          const meta = NETWORK_INFO[route.network] || {
            chain: route.network || "unknown",
            symbol: route.extra?.name || "TOKEN",
            decimals: 6,
            environment: "unknown",
          };
          return {
            option: idx + 1,
            scheme: route.scheme,
            network: route.network,
            chain_name: meta.chain,
            environment: meta.environment,
            token_symbol: meta.symbol,
            token_name: route.extra?.name || meta.symbol,
            token_contract: route.asset,
            amount_atomic: route.amount,
            amount_human: `${formatAtomicAmount(route.amount, meta.decimals)} ${meta.symbol}`,
            pay_to: route.payTo,
            max_timeout_seconds: route.maxTimeoutSeconds,
            transfer_method: route.extra?.assetTransferMethod || "eip3009",
            signer_address: route.extra?.signerAddress || null,
          };
        })
      : [];
    return {
      x402_version: parsed.x402Version ?? 2,
      error: parsed.error || "Payment required",
      routes: accepts,
    };
  } catch (err) {
    return { parse_error: err.message, raw_length: headerValue.length };
  }
}

export async function cournotRequest({
  path,
  method = "GET",
  body,
  query = "",
  apiKey = process.env.COURNOT_API_KEY,
  paymentSignature,
  baseUrl,
  timeoutMs = 30_000,
}) {
  const base = resolveApiBase(baseUrl);
  const url = `${base}/intelligence/v1/${path}${query}`;
  const headers = {
    "content-type": "application/json",
    "user-agent": "cournot-intelligence-mcp/1.0.0",
  };
  if (apiKey) headers["authorization"] = `Bearer ${apiKey}`;
  if (paymentSignature) headers["PAYMENT-SIGNATURE"] = paymentSignature;

  const startedAt = Date.now();
  const res = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const latencyMs = Date.now() - startedAt;
  const text = await res.text();
  let json = null;
  try {
    json = text.trim() ? JSON.parse(text) : null;
  } catch {
    json = { raw_text: text.slice(0, 500) };
  }

  const paymentHeader = res.headers.get("payment-required");
  const exposeHeaders = res.headers.get("access-control-expose-headers") || "";
  const traceId = res.headers.get("x-trace-id") || null;

  return {
    ok: res.ok,
    status: res.status,
    latency_ms: latencyMs,
    trace_id: traceId,
    url,
    cors_expose_headers: exposeHeaders,
    x402_payment_required: paymentHeader ? decodeX402PaymentRequired(paymentHeader) : null,
    body: sanitizeSecrets(json),
  };
}

export async function resolveMarkets({ message, limit = 5, baseUrl }) {
  if (!message || typeof message !== "string" || !message.trim()) {
    throw new Error("message is required");
  }
  const safeLimit = Math.min(10, Math.max(1, Number(limit) || 5));
  const res = await cournotRequest({
    path: "resolve",
    method: "POST",
    body: { message: message.trim(), limit: safeLimit },
    baseUrl,
  });

  const rawMarkets = res.body?.data?.markets || [];
  const markets = rawMarkets.map((m) => ({
    id: m.market_info?.id,
    display_title: normalizeMarketTitle(m.market_info?.title || ""),
    raw_title: m.market_info?.title || "",
    outcome: m.market_info?.market_outcome || "YES",
    market_price_prob: m.market_info?.market_outcome_price ?? null,
    market_price_cents:
      typeof m.market_info?.market_outcome_price === "number"
        ? +(m.market_info.market_outcome_price * 100).toFixed(2)
        : null,
    end_time: m.market_info?.end_time || null,
    matching_confidence: m.matching_confidence ?? null,
  }));

  // Official auto-selection rule from query-flow.md:
  // single match OR top >= 0.85 and leads #2 by >= 0.15
  let auto_selected_id = null;
  if (markets.length === 1) {
    auto_selected_id = markets[0].id;
  } else if (
    markets.length >= 2 &&
    markets[0].matching_confidence >= 0.85 &&
    markets[0].matching_confidence - markets[1].matching_confidence >= 0.15
  ) {
    auto_selected_id = markets[0].id;
  }

  return {
    status: res.status,
    latency_ms: res.latency_ms,
    charged: false,
    count: markets.length,
    auto_selected_id,
    markets,
  };
}

export async function queryProbability({ message, marketIds, apiKey, paymentSignature, baseUrl }) {
  if (!message || typeof message !== "string") throw new Error("message is required");
  if (!Array.isArray(marketIds) || marketIds.length < 1 || marketIds.length > 10) {
    throw new Error("marketIds must contain 1 to 10 market IDs");
  }
  const res = await cournotRequest({
    path: "probability",
    method: "POST",
    body: { message: message.trim(), market_ids: marketIds.map(String) },
    apiKey,
    paymentSignature,
    baseUrl,
    timeoutMs: 120_000,
  });

  if (res.status === 402) {
    return {
      status: 402,
      state: "payment_required",
      latency_ms: res.latency_ms,
      trace_id: res.trace_id,
      note: "Free IP quota exhausted or API key not supplied. Use x402 PAYMENT-SIGNATURE or configure COURNOT_API_KEY.",
      x402: res.x402_payment_required,
      prepaid_packs: PACK_CATALOG,
    };
  }
  return {
    status: res.status,
    state: res.ok ? "complete" : "error",
    latency_ms: res.latency_ms,
    trace_id: res.trace_id,
    data: res.body,
  };
}

export async function rankDivergence({ limit = 10, apiKey, paymentSignature, baseUrl }) {
  const n = Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new Error("limit must be an integer from 1 to 100");
  }
  const res = await cournotRequest({
    path: "divergence",
    method: "GET",
    query: `?limit=${n}`,
    apiKey,
    paymentSignature,
    baseUrl,
  });

  if (res.status === 402) {
    return {
      status: 402,
      state: "payment_required",
      latency_ms: res.latency_ms,
      trace_id: res.trace_id,
      note: "Free IP quota exhausted or API key not supplied. Submit x402 PAYMENT-SIGNATURE header or set COURNOT_API_KEY.",
      x402: res.x402_payment_required,
      prepaid_packs: PACK_CATALOG,
    };
  }

  const items = res.body?.data?.divergence?.items || [];
  return {
    status: res.status,
    state: res.ok ? "complete" : "error",
    latency_ms: res.latency_ms,
    trace_id: res.trace_id,
    charged: res.body?.data?.charged ?? null,
    count: items.length,
    items: items.map((it) => ({
      rank: it.rank,
      display_title: normalizeMarketTitle(it.title || ""),
      source: it.source,
      direction: it.direction,
      cournot_prob_pct: +(Number(it.cournot_price) * 100).toFixed(1),
      market_price_cents: +(Number(it.market_price) * 100).toFixed(2),
      deviation_pp: Math.round(Number(it.deviation) * 100),
      market_liquidity_usd: it.market_liquidity,
      url: it.url,
    })),
  };
}

export async function inspectX402Routes({ target = "starter", baseUrl }) {
  const packIds = new Set(PACK_CATALOG.map((p) => p.pack_id));
  let res;
  if (packIds.has(target)) {
    res = await cournotRequest({
      path: "packs",
      method: "POST",
      body: { pack_id: target },
      apiKey: "",
      baseUrl,
    });
  } else if (target === "per_call_divergence") {
    res = await cournotRequest({
      path: "divergence",
      method: "GET",
      query: "?limit=10",
      apiKey: "",
      baseUrl,
    });
  } else {
    throw new Error("target must be one of: starter, pro, scale, per_call_divergence");
  }

  return {
    target,
    http_status: res.status,
    latency_ms: res.latency_ms,
    trace_id: res.trace_id,
    catalog: PACK_CATALOG,
    x402: res.x402_payment_required,
    browser_cors_finding: res.cors_expose_headers.toLowerCase().includes("payment-required")
      ? "OK: payment-required exposed to browser clients"
      : `DX Finding: Access-Control-Expose-Headers is "${res.cors_expose_headers}" — missing "payment-required", so browser-based x402 wallets cannot read the 402 header without a server/MCP proxy.`,
  };
}

export async function getAccountBalance({ apiKey = process.env.COURNOT_API_KEY, baseUrl }) {
  if (!apiKey) {
    return {
      configured: false,
      masked_key: null,
      note: "No COURNOT_API_KEY configured. Anonymous callers receive 3 lifetime free calls per IP, then x402 per-call ($0.05) or prepaid packs.",
      packs: PACK_CATALOG,
    };
  }
  const res = await cournotRequest({
    path: "account",
    method: "GET",
    apiKey,
    baseUrl,
  });
  return {
    configured: true,
    masked_key: maskApiKey(apiKey),
    status: res.status,
    latency_ms: res.latency_ms,
    account: res.body,
  };
}

export async function runCompatibilityAudit({ baseUrl } = {}) {
  const [resolveProbe, starterProbe, divergenceProbe] = await Promise.all([
    resolveMarkets({ message: "Will Bitcoin reach $150,000 in 2026?", limit: 3, baseUrl }),
    inspectX402Routes({ target: "starter", baseUrl }),
    inspectX402Routes({ target: "per_call_divergence", baseUrl }),
  ]);

  const findings = [];
  if (starterProbe.browser_cors_finding.startsWith("DX Finding")) {
    findings.push({
      severity: "medium",
      area: "Browser x402 Interop",
      detail: starterProbe.browser_cors_finding,
      fix: 'Append "payment-required" to Access-Control-Expose-Headers on 402 responses.',
    });
  }
  findings.push({
    severity: "info",
    area: "MCP Native Ecosystem Gap",
    detail: "Cournot currently ships a CLI skill (cournot-skills) without a native stdio/HTTP MCP server for Claude Desktop, Cursor, Windsurf, Cline, or OpenAI Agents SDK.",
    fix: "Expose resolve, probability, divergence, account, and x402 route inspection as typed MCP tools (this server).",
  });

  return {
    audited_at_utc: new Date().toISOString(),
    api_base: resolveApiBase(baseUrl),
    resolve_probe: {
      status: resolveProbe.status,
      latency_ms: resolveProbe.latency_ms,
      matched_markets: resolveProbe.count,
      top_market: resolveProbe.markets[0] || null,
    },
    x402_starter_pack: {
      status: starterProbe.http_status,
      latency_ms: starterProbe.latency_ms,
      routes_count: starterProbe.x402?.routes?.length || 0,
      routes: starterProbe.x402?.routes || [],
    },
    x402_per_call_divergence: {
      status: divergenceProbe.http_status,
      latency_ms: divergenceProbe.latency_ms,
      routes: divergenceProbe.x402?.routes || [],
    },
    dx_findings: findings,
  };
}
