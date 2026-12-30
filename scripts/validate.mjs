// Checks this repository the way Jobak reads it (src/backend/modules/ai-tools/
// skills/ in jobak-net/jobak): every <skill>/skill.json is well formed, names
// its own folder, lists `latest`, and every listed version has its SKILL.md.
//
// With a base ref (`node scripts/validate.mjs origin/main`, as on a pull
// request) it also refuses changes to a released version: Jobak caches each
// version's SKILL.md for good, so an edit would never reach anyone.
//
// No dependencies: plain Node 20+.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IGNORED = new Set(["scripts", "node_modules"]);

const errors = [];
const fail = (message) => errors.push(message);

function readManifest(text, where) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    fail(`${where} isn't valid JSON`);
    return null;
  }
  return json;
}

function checkManifest(dir, m) {
  const where = `${dir}/skill.json`;
  if (typeof m !== "object" || m === null) return fail(`${where} must be an object`);
  if (m.name !== dir) fail(`${where}: "name" must be "${dir}" (got ${JSON.stringify(m.name)})`);
  if (typeof m.title !== "string" || m.title.length < 1 || m.title.length > 120) fail(`${where}: "title" must be 1 to 120 characters`);
  if (m.description !== undefined && (typeof m.description !== "string" || m.description.length > 500)) fail(`${where}: "description" must be at most 500 characters`);
  if (typeof m.latest !== "string" || !VERSION.test(m.latest)) fail(`${where}: "latest" must look like 1.2.3`);
  if (!Array.isArray(m.versions) || m.versions.length === 0) return fail(`${where}: "versions" must list at least one version`);

  const seen = new Set();
  for (const [i, v] of m.versions.entries()) {
    const at = `${where} versions[${i}]`;
    if (typeof v?.version !== "string" || !VERSION.test(v.version)) { fail(`${at}: "version" must look like 1.2.3`); continue; }
    if (seen.has(v.version)) fail(`${at}: ${v.version} is listed twice`);
    seen.add(v.version);
    if (typeof v.date !== "string" || !DATE.test(v.date)) fail(`${at}: "date" must be YYYY-MM-DD`);
    if (v.notes !== undefined && (typeof v.notes !== "string" || v.notes.length > 500)) fail(`${at}: "notes" must be at most 500 characters`);

    const skill = `${dir}/versions/${v.version}/SKILL.md`;
    if (!existsSync(skill)) fail(`${skill} is missing (listed in ${where})`);
    else if (readFileSync(skill, "utf8").trim() === "") fail(`${skill} is empty`);
  }
  if (typeof m.latest === "string" && !seen.has(m.latest)) fail(`${where}: "latest" (${m.latest}) isn't in "versions"`);
}

const skills = readdirSync(".").filter(
  (name) => !name.startsWith(".") && !IGNORED.has(name) && statSync(name).isDirectory(),
);
for (const dir of skills) {
  if (!NAME.test(dir)) { fail(`${dir}/: a skill folder's name is lowercase words joined by "-"`); continue; }
  if (!existsSync(join(dir, "skill.json"))) { fail(`${dir}/skill.json is missing`); continue; }
  const manifest = readManifest(readFileSync(join(dir, "skill.json"), "utf8"), `${dir}/skill.json`);
  if (manifest !== null) checkManifest(dir, manifest);
}

// Released versions never change.
const base = process.argv[2];
if (base) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  let changed = [];
  try {
    changed = git("diff", "--name-status", "--no-renames", `${base}...HEAD`).trim().split("\n").filter(Boolean);
  } catch {
    fail(`can't compare with ${base}: fetch it first (actions/checkout with fetch-depth: 0)`);
  }
  for (const line of changed) {
    const [status, path] = line.split("\t");
    const match = path.match(/^([^/]+)\/versions\/([^/]+)\/SKILL\.md$/);
    if (!match || status === "A") continue;
    const [, dir, version] = match;
    let released = false;
    try {
      const before = JSON.parse(git("show", `${base}:${dir}/skill.json`));
      released = Array.isArray(before.versions) && before.versions.some((v) => v?.version === version);
    } catch {
      // No skill.json on the base: nothing was released.
    }
    if (released) fail(`${path} is a released version (${status === "D" ? "deleted" : "edited"}): release a new version instead`);
  }
}

if (errors.length > 0) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${skills.length} skills valid${base ? `; no released version changed since ${base}` : ""}`);
