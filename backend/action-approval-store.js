const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");

const ALLOWED_ACTIONS = new Set(["open_app", "open_url", "search_web", "read_screen", "scroll_forward", "scroll_backward", "tap_text", "type_text"]);
const SCHEMA_SQL = [
  "CREATE TABLE IF NOT EXISTS nexora_action_approvals (",
  "id UUID PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, payload JSONB NOT NULL,",
  "status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected','expired')),",
  "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL, decided_at TIMESTAMPTZ",
  ")",
  "CREATE INDEX IF NOT EXISTS nexora_action_approvals_status_idx ON nexora_action_approvals (status, created_at DESC)"
].join(";");

function validateProposal(input) {
  const action = String(input && input.action || "").trim();
  const target = String(input && input.target || "").trim().slice(0, 1200);
  if (!ALLOWED_ACTIONS.has(action)) throw new Error("Unsupported or high-impact action type.");
  if (!target) throw new Error("Action target is required.");
  if (action === "open_app" && !["chrome", "youtube", "gmail", "whatsapp", "settings", "maps", "phone", "camera"].includes(target.toLowerCase())) throw new Error("App is not in the supported app allowlist.");
  if (action === "open_url") {
    let url;
    try { url = new URL(target); } catch (_) { throw new Error("A valid public HTTP/HTTPS URL is required."); }
    const host = url.hostname.toLowerCase();
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        host === "localhost" || host.endsWith(".localhost") || host === "::1" ||
        /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
      throw new Error("Only public HTTP/HTTPS URLs without credentials are allowed.");
    }
  }
  const payload = input && input.payload && typeof input.payload === "object" && !Array.isArray(input.payload) ? input.payload : {};
  if (JSON.stringify(payload).length > 8000) throw new Error("Action payload is too large.");
  return { action, target, payload };
}

function publicApproval(row) {
  return row ? { id: row.id, action: row.action, target: row.target, payload: row.payload,
    status: row.status, createdAt: row.created_at, expiresAt: row.expires_at, decidedAt: row.decided_at } : null;
}

function createActionApprovalStore(options = {}) {
  const pool = options.pool || new Pool({ connectionString: options.connectionString || process.env.DATABASE_URL,
    ssl: options.ssl === undefined ? (process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false }) : options.ssl,
    max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
  let initialized = false;
  async function initialize() {
    if (initialized) return;
    await pool.query(SCHEMA_SQL);
    initialized = true;
  }
  async function create(input, ttlSeconds = 300) {
    await initialize();
    const p = validateProposal(input);
    const ttl = Math.min(1800, Math.max(30, Number(ttlSeconds) || 300));
    const result = await pool.query(
      "INSERT INTO nexora_action_approvals (id,action,target,payload,expires_at) VALUES ($1,$2,$3,$4::jsonb,NOW()+($5::text || ' seconds')::interval) RETURNING *",
      [randomUUID(), p.action, p.target, JSON.stringify(p.payload), String(ttl)]);
    return publicApproval(result.rows[0]);
  }
  async function get(id) {
    await initialize();
    const result = await pool.query("SELECT * FROM nexora_action_approvals WHERE id=$1", [id]);
    return publicApproval(result.rows[0]);
  }
  async function list(status = "proposed", limit = 25) {
    await initialize();
    const valid = ["proposed", "approved", "rejected", "expired"];
    const filter = valid.includes(String(status)) ? String(status) : "proposed";
    await pool.query("UPDATE nexora_action_approvals SET status='expired' WHERE status='proposed' AND expires_at<=NOW()");
    const result = await pool.query("SELECT * FROM nexora_action_approvals WHERE status=$1 ORDER BY created_at DESC LIMIT $2",
      [filter, Math.min(100, Math.max(1, Number(limit) || 25))]);
    return result.rows.map(publicApproval);
  }
  async function decide(id, decision) {
    await initialize();
    if (!["approved", "rejected"].includes(decision)) throw new Error("Decision must be approved or rejected.");
    const result = await pool.query(
      "UPDATE nexora_action_approvals SET status=$2,decided_at=NOW() WHERE id=$1 AND status='proposed' AND expires_at>NOW() RETURNING *",
      [id, decision]);
    return publicApproval(result.rows[0]);
  }
  async function close() { if (pool && typeof pool.end === "function") await pool.end(); }
  return { initialize, create, get, list, decide, close };
}

module.exports = { createActionApprovalStore, validateProposal, publicApproval, SCHEMA_SQL };
