/* Local stand-in for Supabase, for design work and testing. Never deployed.

     node dev/mock.mjs            then open http://localhost:3100

   It starts `next dev` on port 3000 with fake credentials and serves the app
   on 3100, answering every /api call and sign-in itself. Listings come from
   docs/jobs.json; applications are invented. Everything lives in memory.

     /__mock?user=in|out          sign in or out, then go to the app
     /browse                      the site without an account, once signed out
     /__mock?mode=normal|slow|fail|empty|cleared
         slow     every API call takes 2.5s
         fail     every API call returns a 500
         empty    a brand new workspace, no listings or applications
         cleared  listings exist, all of them passed on
     /__mock?reset=1              back to the starting data                  */
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3100, NEXT = 3000, HOST = "127.0.0.1";
const EMAIL = "demo@example.test", SERVICE_KEY = "mock-service";
const COOKIE = "sb-127-auth-token";
const USER = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: EMAIL, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

// --- invented data -----------------------------------------------------
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const some = (a, n) => [...a].sort(() => rnd() - 0.5).slice(0, n);
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);
const key = (s) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|llc|corp|corporation|company|co|ltd)\b/g, "").replace(/\s+/g, " ").trim();
const SKILLS = ["SQL", "Python", "R", "Tableau", "Power BI", "Excel", "Snowflake", "dbt", "Spark", "pandas", "Looker", "AWS", "SAS"];

function details() {
  if (rnd() > 0.26) return null;
  const d = {};
  if (rnd() < 0.9) d.skills = some(SKILLS, 1 + Math.floor(rnd() * 8));
  if (rnd() < 0.55) { const min = 18 + Math.floor(rnd() * 30); d.pay = rnd() < 0.85 ? { min, max: min + Math.floor(rnd() * 22), per: "hour" } : { min: 62000, max: 98000, per: "year" }; }
  if (rnd() < 0.6) d.mode = pick(["remote", "hybrid", "onsite"]);
  if (rnd() < 0.15) d.grad = { from: "2027-12", to: "2028-06" };
  if (rnd() < 0.06) d.citizenship = true;
  if (rnd() < 0.03) d.clearance = true;
  if (rnd() < 0.12) d.sponsorship = "no";
  if (rnd() < 0.12) d.gpa = 3 + Math.floor(rnd() * 6) / 10;
  if (rnd() < 0.1) d.degrees = ["Master's", "PhD"];
  if (rnd() < 0.08) d.years = 1 + Math.floor(rnd() * 3);
  return d;
}

let db, mode = "normal";
function reset() {
  seed = 7;
  const raw = JSON.parse(fs.readFileSync(path.join(WEB, "..", "docs", "jobs.json"), "utf8"));
  // Slide the dates so the newest listing is always a few minutes old.
  const shift = Math.floor(Date.now() / 1000) - 1500 - Math.max(...raw.jobs.map((j) => Math.max(j.posted || 0, j.first_seen || 0)));
  const jobs = raw.jobs.map((j) => ({
    id: j.id, dedupe_key: null, req_id: rnd() < 0.2 ? "R" + (100000 + Math.floor(rnd() * 9e5)) : null,
    title: j.title, company: j.company, company_key: key(j.company), locations: j.locations || [], terms: j.terms || [], url: j.url,
    posted_ts: j.posted ? j.posted + shift : 0, updated_ts: j.updated || 0, first_seen_ts: (j.first_seen || 0) + shift, last_seen_ts: raw.generated_at,
    source: j.source, board: j.board || null, category: j.category || null, sponsorship: j.sponsorship || null, degrees: j.degrees || [],
    company_url: j.company_url || null, details: details(), seen_keys: [], is_active: true,
  }));
  for (const [n, j] of jobs.entries()) {
    j.reposted_ts = n % 9 === 0 ? Math.floor(Date.now() / 1000) - 7200 : 0;
    j.openings = n % 7 === 0 ? ["Austin, TX", "Chicago, IL", "Denver, CO"].map((place, k) => ({ title: j.title, locations: [place], url: `https://example.test/job/${n}-${k}` })) : [];
  }
  const statuses = [["No response", 214], ["Rejected", 177], ["Waiting response", 26], ["Interviewing", 2], ["Assessment", 2], ["Offer", 1], ["Saved", 3], ["Withdrawn", 2]];
  const applications = statuses.flatMap(([status, n]) => Array.from({ length: n }, () => {
    const j = pick(jobs), live = ["Waiting response", "Interviewing", "Assessment", "Offer", "Saved"].includes(status);
    const a = live ? Math.floor(rnd() * 24) : 20 + Math.floor(rnd() * 95), u = Math.max(0, a - Math.floor(rnd() * (live ? 10 : 20)));
    return {
      id: randomUUID(), job_id: null, company: j.company, company_key: j.company_key,
      role: rnd() < 0.05 ? "(role not named in email)" : pick(["Data Analyst Intern", "Data Science Intern - Summer 2027", "Business Intelligence Intern", "Analytics Intern", j.title]),
      req_id: rnd() < 0.5 ? String(1000 + Math.floor(rnd() * 9e6)) : "", status, applied_date: iso(a), last_update: iso(u),
      latest_email: rnd() < 0.8 ? "https://example.test/mail/" + Math.floor(rnd() * 1e6) : "", job_url: rnd() < 0.6 ? "https://example.test/job" : "",
      locations: j.locations, source: pick(["sheet", "agent", "manual"]),
      notes: rnd() < 0.25 ? pick(["Sample note: referral from the career fair", "Sample note: confirmation didn't name the role", "Sample note: second round is with the analytics lead, bring the churn project and questions about the team"]) : "",
      created_at: new Date(Date.now() - a * 864e5).toISOString(), updated_at: new Date(Date.now() - u * 864e5).toISOString(),
    };
  }));
  db = { jobs, applications, rules: [], dismissed: [], events: new Map(), polled: raw.companies_polled || [], meta: { generated_at: Math.floor(Date.now() / 1000) - 540, scanned: { feeds: 2, boards: 988 }, active_jobs: jobs.length } };
}
reset();

// --- answers -----------------------------------------------------------
const session = () => {
  const exp = Math.floor(Date.now() / 1000) + 86400, b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return { access_token: `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub: USER.id, email: EMAIL, role: "authenticated", aud: "authenticated", exp })}.${Buffer.from("mock").toString("base64url")}`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "mock", user: USER };
};
const cookieIn = () => `${COOKIE}=base64-${Buffer.from(JSON.stringify(session())).toString("base64url")}; Path=/; Max-Age=86400; SameSite=Lax`;
const cookieOut = `${COOKIE}=; Path=/; Max-Age=0`;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
const send = (res, status, body, headers = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { ok({}); } }); });

async function api(req, res, url) {
  if (!(req.headers.cookie || "").includes(COOKIE + "=base64-")) return send(res, 401, { error: "Unauthorized" });
  await new Promise((r) => setTimeout(r, mode === "slow" ? 2500 : 120));
  if (mode === "fail") return send(res, 500, { error: "The database didn't answer (mock failure)." });
  const p = url.pathname, m = req.method, body = ["POST", "PATCH"].includes(m) ? await readBody(req) : {};
  const today = iso(0), stamp = new Date().toISOString();
  if (p === "/api/workspace") {
    const empty = mode === "empty";
    return send(res, 200, {
      configured: true, userEmail: EMAIL, jobs: empty ? [] : db.jobs, applications: empty ? [] : db.applications, companyRules: empty ? [] : db.rules,
      dismissedJobs: mode === "cleared" ? db.jobs.map((j) => ({ job_id: j.id, company: j.company, title: j.title, dismissed_at: stamp })) : db.dismissed,
      pollMeta: empty ? null : db.meta, companiesPolled: db.polled,
    });
  }
  if (p === "/api/jobs/dismiss") {
    const id = m === "DELETE" ? url.searchParams.get("job_id") : body.job_id;
    db.dismissed = db.dismissed.filter((d) => d.job_id !== id);
    if (m === "DELETE") return send(res, 200, { ok: true });
    const row = { job_id: id, company: body.company || null, title: body.title || null, dismissed_at: stamp };
    db.dismissed.unshift(row);
    return send(res, 200, { dismissed: row });
  }
  if (p === "/api/companies/rules") {
    const k = m === "DELETE" ? url.searchParams.get("company_key") : body.company_key || key(body.company_name || "");
    db.rules = db.rules.filter((r) => r.company_key !== k);
    if (m === "DELETE") return send(res, 200, { ok: true });
    const row = { company_key: k, company_name: body.company_name, rule: body.rule, notes: body.notes || "", created_at: stamp, updated_at: stamp };
    db.rules.push(row);
    return send(res, 200, { rule: row });
  }
  if (p === "/api/applications") {
    if (m === "GET") return send(res, 200, { applications: db.applications });
    if (!body.company?.trim()) return send(res, 400, { error: "Company name is required." });
    // Like the real route, an application that already exists is updated, not duplicated.
    const same = db.applications.find((x) => x.company_key === key(body.company) && x.role === body.role);
    if (same) {
      const from = same.status, changed = body.status && body.status !== from;
      Object.assign(same, { status: body.status || from, job_id: body.job_id || same.job_id, req_id: body.req_id || same.req_id, job_url: body.job_url || same.job_url, last_update: body.last_update || today, updated_at: stamp });
      return send(res, 200, { action: changed ? "updated" : "unchanged", application: same, from_status: from, to_status: same.status });
    }
    const row = { id: randomUUID(), job_id: null, req_id: "", latest_email: "", job_url: "", locations: [], source: "manual", notes: "", status: "Waiting response", applied_date: today, last_update: today, ...body, company_key: key(body.company), created_at: stamp, updated_at: stamp };
    db.applications.unshift(row);
    return send(res, 200, { action: "created", application: row, from_status: null, to_status: row.status });
  }
  const one = p.match(/^\/api\/applications\/([^/]+)$/);
  if (one) {
    const a = db.applications.find((x) => x.id === one[1]);
    if (!a) return send(res, 404, { error: "Application not found" });
    if (m === "GET") return send(res, 200, { events: [...(db.events.get(a.id) || []), { id: "first-" + a.id, application_id: a.id, actor: "sheet_import", from_status: null, to_status: "Waiting response", note: "Sample event: application confirmed", email_url: a.latest_email, created_at: a.created_at }] });
    if (m === "DELETE") { db.applications = db.applications.filter((x) => x !== a); return send(res, 200, { ok: true }); }
    const from = a.status;
    Object.assign(a, body, { updated_at: stamp }, body.company ? { company_key: key(body.company) } : {});
    if (a.status !== from) {
      if (!body.last_update) a.last_update = today;
      db.events.set(a.id, [{ id: randomUUID(), application_id: a.id, actor: "manual", from_status: from, to_status: a.status, note: `Moved from ${from} to ${a.status}`, email_url: "", created_at: stamp }, ...(db.events.get(a.id) || [])]);
    }
    return send(res, 200, { application: a });
  }
  if (p === "/api/import/sheet") return send(res, 200, { ok: true, total: 427, imported: 3, updated: 5, unchanged: 419 });
  send(res, 404, { error: "The mock doesn't cover this route." });
}

async function auth(req, res, url) {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
  const p = url.pathname, body = req.method === "POST" ? await readBody(req) : {};
  if (p.endsWith("/user")) return /^Bearer .+\./.test(req.headers.authorization || "") ? send(res, 200, USER, CORS) : send(res, 401, { msg: "no session" }, CORS);
  // Google's part of the sign-in: straight back, signed in
  if (p.endsWith("/authorize")) { res.writeHead(302, { Location: "/__mock?user=in" }); return res.end(); }
  if (p.endsWith("/token") || p.endsWith("/verify")) return body.password === "wrong" || body.token === "000000" ? send(res, 400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }, CORS) : send(res, 200, session(), CORS);
  if (p.endsWith("/logout")) { res.writeHead(204, CORS); return res.end(); }
  send(res, 200, {}, CORS);
}

/** The database as /api/browse sees it: two tables, and only with the service key. */
async function rest(req, res, url) {
  const table = url.pathname.slice("/rest/v1/".length), q = url.searchParams;
  if (req.headers.apikey !== SERVICE_KEY) return send(res, 200, null, CORS);
  if (mode === "slow") await new Promise((r) => setTimeout(r, 2500));
  if (mode === "fail") return send(res, 500, { message: "mock failure" });
  const all = mode === "empty" ? [] : table === "jobs" ? db.jobs : table === "watcher_meta" ? [{ key: "last_poll", value: db.meta }, { key: "companies_polled", value: { companies: db.polled } }] : null;
  if (!all) { console.error(`mock: something asked for ${table} with the service key`); return send(res, 403, { message: `not public: ${table}` }); }
  const from = Number(q.get("offset") || 0), cols = (q.get("select") || "*").split(",");
  const rows = all.slice(from, from + Number(q.get("limit") || 1000));
  send(res, 200, cols[0] === "*" ? rows : rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null]))));
}

// --- server ------------------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname === "/__mock") {
    const q = url.searchParams, headers = { Location: q.get("user") === "out" ? "/login" : "/" };
    if (q.get("mode")) mode = q.get("mode");
    if (q.get("reset")) { reset(); mode = "normal"; }
    if (q.get("user")) headers["Set-Cookie"] = q.get("user") === "out" ? cookieOut : cookieIn();
    res.writeHead(302, headers);
    return res.end();
  }
  if (url.pathname.startsWith("/auth/v1/")) return void auth(req, res, url);
  if (url.pathname.startsWith("/rest/v1/")) return void rest(req, res, url);
  // /api/browse runs for real, on top of rest() below
  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/browse") return void api(req, res, url);
  const up = http.request({ host: HOST, port: NEXT, path: req.url, method: req.method, headers: req.headers }, (r) => {
    if (r.headers.location) r.headers.location = r.headers.location.replace(/^https?:\/\/[^/]+:3000/, "");
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  up.on("error", () => { res.writeHead(502, { "Content-Type": "text/plain" }); res.end("Next is still starting. Reload in a moment."); });
  req.pipe(up);
});
server.on("upgrade", (req, sock, head) => {
  const up = net.connect(NEXT, HOST, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    up.write(head); up.pipe(sock); sock.pipe(up);
  });
  up.on("error", () => sock.destroy()); sock.on("error", () => up.destroy());
});
server.listen(PORT, HOST, () => console.log(`Mock app on http://localhost:${PORT}/__mock?user=in`));

const next = spawn(process.execPath, [path.join(WEB, "node_modules/next/dist/bin/next"), "dev", "-H", HOST, "-p", String(NEXT)], {
  cwd: WEB, stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://${HOST}:${PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock", SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, ALLOWED_USER_EMAIL: EMAIL, AGENT_API_KEY: "" },
});
const stop = () => { next.kill(); process.exit(); };
process.on("SIGINT", stop); process.on("SIGTERM", stop); next.on("exit", stop);
