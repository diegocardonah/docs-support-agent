// Deploys apps/web/out to Netlify with no dependencies.
// Token: NETLIFY_AUTH_TOKEN, or the Netlify CLI login on this machine. Site: NETLIFY_SITE_ID, or
// .netlify-site.json, or a new site named after the first argument (created on first run).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "apps/web/out");
const SITE_FILE = path.join(ROOT, ".netlify-site.json");
const API = "https://api.netlify.com/api/v1";

function token() {
  if (process.env.NETLIFY_AUTH_TOKEN) return process.env.NETLIFY_AUTH_TOKEN;
  for (const file of [path.join(homedir(), "Library/Preferences/netlify/config.json"), path.join(homedir(), ".config/netlify/config.json")]) {
    if (existsSync(file)) {
      const config = JSON.parse(readFileSync(file, "utf8"));
      return config.users[config.userId].auth.token;
    }
  }
  throw new Error("Set NETLIFY_AUTH_TOKEN or log in with the Netlify CLI.");
}

async function call(method, url, body, contentType = "application/json") {
  const res = await fetch(url.startsWith("http") ? url : `${API}${url}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": contentType },
    body: body === undefined ? undefined : contentType === "application/json" ? JSON.stringify(body) : body,
  });
  if (!res.ok) throw Object.assign(new Error(`${method} ${url}: ${res.status} ${await res.text()}`), { status: res.status });
  return res.status === 204 ? {} : res.json();
}

async function site() {
  if (process.env.NETLIFY_SITE_ID) return { id: process.env.NETLIFY_SITE_ID };
  if (existsSync(SITE_FILE)) return JSON.parse(readFileSync(SITE_FILE, "utf8"));
  const name = process.argv[2];
  let created;
  try {
    created = await call("POST", "/sites", name ? { name } : {});
  } catch (error) {
    if (error.status !== 422 || !name) throw error;
    created = await call("POST", "/sites", {}); // name taken: let Netlify pick one
  }
  const saved = { id: created.id, url: created.ssl_url || created.url };
  writeFileSync(SITE_FILE, `${JSON.stringify(saved, null, 2)}\n`);
  return saved;
}

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const full = path.join(dir, f);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

if (process.argv.includes("--create-only")) {
  console.log(JSON.stringify(await site()));
  process.exit(0);
}
if (!existsSync(path.join(OUT, "index.html"))) throw new Error("Build the web app first (pnpm --filter web build).");

const target = await site();
const files = Object.fromEntries(
  walk(OUT).map((f) => [`/${path.relative(OUT, f).split(path.sep).join("/")}`, createHash("sha1").update(readFileSync(f)).digest("hex")]),
);
const deploy = await call("POST", `/sites/${target.id}/deploys`, { files });
const bySha = Object.fromEntries(Object.entries(files).map(([p, sha]) => [sha, p]));
for (const sha of deploy.required ?? []) {
  const file = bySha[sha];
  await call("PUT", `/deploys/${deploy.id}/files${encodeURI(file)}`, readFileSync(path.join(OUT, file)), "application/octet-stream");
}
for (let i = 0; i < 60; i++) {
  const { state } = await call("GET", `/deploys/${deploy.id}`);
  if (state === "ready") {
    console.log(`Deployed: ${target.url ?? deploy.ssl_url}`);
    process.exit(0);
  }
  if (state === "error") throw new Error("Netlify reported a failed deploy.");
  await new Promise((r) => setTimeout(r, 2000));
}
throw new Error("Timed out waiting for the deploy.");
