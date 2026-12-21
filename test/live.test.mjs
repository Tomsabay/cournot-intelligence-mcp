import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  normalizeMarketTitle,
  resolveMarkets,
  inspectX402Routes,
  runCompatibilityAudit,
} from "../src/cournot-api.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverPath = join(__dirname, "../src/mcp-server.mjs");

async function testTitleNormalization() {
  const out = normalizeMarketTitle("Bitcoin price above $150,000 at any time before 2027-01-01 04:59 UTC");
  assert.equal(out, "Bitcoin price above $150,000 before January 1, 2027");
  console.log("PASS 1/5: normalizeMarketTitle matches Cournot query-flow.md spec");
}

async function testLiveResolve() {
  const res = await resolveMarkets({ message: "Will Bitcoin reach $150,000 in 2026?", limit: 5 });
  assert.equal(res.status, 200);
  assert.equal(res.charged, false);
  assert.ok(res.count >= 1, "Expected >=1 live resolved market");
  assert.ok(res.markets[0].id, "Expected live market ID");
  console.log(`PASS 2/5: live POST /intelligence/v1/resolve -> ${res.count} market(s), top="#${res.markets[0].id} ${res.markets[0].display_title}" (${res.latency_ms}ms)`);
}

async function testLiveX402StarterProbe() {
  const res = await inspectX402Routes({ target: "starter" });
  assert.equal(res.http_status, 402);
  assert.equal(res.x402.x402_version, 2);
  assert.ok(res.x402.routes.length >= 2, "Expected Base USDC + BNB USD1 x402 routes");
  const networks = res.x402.routes.map((r) => r.network);
  assert.ok(networks.includes("eip155:8453"), "Expected Base mainnet eip155:8453");
  assert.ok(networks.includes("eip155:56"), "Expected BNB Chain eip155:56");
  console.log(`PASS 3/5: live x402 v2 starter pack probe -> ${res.x402.routes.map((r) => `${r.chain_name} (${r.amount_human})`).join(" + ")}`);
}

async function testLiveAudit() {
  const audit = await runCompatibilityAudit();
  assert.equal(audit.resolve_probe.status, 200);
  assert.equal(audit.x402_starter_pack.status, 402);
  assert.ok(audit.dx_findings.length >= 1);
  console.log(`PASS 4/5: live compatibility audit -> ${audit.dx_findings.length} DX finding(s), resolve=${audit.resolve_probe.latency_ms}ms`);
}

async function testMcpStdioHandshakeAndCall() {
  const proc = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString();
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      lines.push(JSON.parse(buf.slice(0, idx)));
      buf = buf.slice(idx + 1);
    }
  });

  const send = (obj) => proc.stdin.write(JSON.stringify(obj) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "cournot_resolve_markets", arguments: { message: "Ethereum price 2026", limit: 3 } } });

  const deadline = Date.now() + 20_000;
  while (lines.length < 3 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  assert.equal(lines.length, 3, `Expected 3 JSON-RPC responses, got ${lines.length}`);
  assert.equal(lines[0].result.serverInfo.name, "cournot-intelligence-mcp");
  assert.equal(lines[1].result.tools.length, 6);
  const payload = JSON.parse(lines[2].result.content[0].text);
  assert.equal(payload.status, 200);
  console.log(`PASS 5/5: MCP stdio initialize + 6 tools + live tools/call (cournot_resolve_markets -> ${payload.count} matches)`);
}

await testTitleNormalization();
await testLiveResolve();
await testLiveX402StarterProbe();
await testLiveAudit();
await testMcpStdioHandshakeAndCall();
console.log("\nALL 5/5 LIVE COURNOT MCP TESTS PASSED.");
