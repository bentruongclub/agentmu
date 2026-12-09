#!/usr/bin/env node
// Pointer skills in skills/ copy their install block from the canonical
// repo's README. Copies went stale (e29777a fixed one that still said
// "once it lands"). This script checks that every line of each pointer's
// install block appears in the first ```bash block under "## Install" in the
// canonical README. Trailing "  # ..." comments and spacing are ignored, and a
// pointer may leave lines out.
//
// Usage:
//   node scripts/pointer-skills.mjs [--write] [--ref repo=REF ...] [file.md ...]
//
//   (default)        exit 1 if a pointer's install block has a line the README lacks
//   --write          replace those install blocks with the canonical one
//   --ref repo=REF   read that repo's README at REF instead of main
//   file.md ...      check these files instead of skills/*.md
//
// Needs network: README files are read from raw.githubusercontent.com.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const write = args.includes("--write");
const refs = new Map();
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--write") continue;
  if (args[i] === "--ref") {
    const [repo, ref] = (args[++i] ?? "").split("=");
    if (!repo || !ref) throw new Error("--ref needs repo=REF");
    refs.set(repo, ref);
    continue;
  }
  files.push(args[i]);
}
if (files.length === 0) {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "skills");
  for (const f of fs.readdirSync(dir).sort()) {
    if (f.endsWith(".md") && f.toLowerCase() !== "readme.md") files.push(path.join(dir, f));
  }
}

// Returns { start, end } line indexes of the first ```bash fence under "## Install".
function installFence(lines) {
  const heading = lines.findIndex((l) => /^## Install\b/.test(l));
  if (heading === -1) return null;
  for (let i = heading + 1; i < lines.length && !/^## /.test(lines[i]); i++) {
    if (lines[i].trim() !== "```bash") continue;
    const close = lines.findIndex((l, j) => j > i && l.trim() === "```");
    if (close !== -1) return { start: i + 1, end: close };
  }
  return null;
}

// "./install.sh   # → ~/x" and "./install.sh # → ~/y" both become "./install.sh".
const norm = (l) => l.replace(/\s{2,}#.*$/, "").replace(/\s+/g, " ").trim();

let failed = 0;
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const link = text.match(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?=[\s/)]|$)/m);
  if (!link) continue;
  const [, owner, repo] = link;
  const ref = refs.get(repo) ?? "main";
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/README.md`;
  const res = await fetch(url);
  if (!res.ok) {
    console.log(`FAIL  ${file}: could not read ${url} (HTTP ${res.status})`);
    failed++;
    continue;
  }
  const readme = (await res.text()).split("\n");
  const want = installFence(readme);
  if (!want) {
    console.log(`FAIL  ${file}: ${url} has no \`\`\`bash block under "## Install"`);
    failed++;
    continue;
  }
  const lines = text.split("\n");
  const have = installFence(lines);
  if (!have) {
    console.log(`FAIL  ${file}: no \`\`\`bash block under "## Install"`);
    failed++;
    continue;
  }
  const wantBlock = readme.slice(want.start, want.end);
  const haveBlock = lines.slice(have.start, have.end);
  const known = new Set(wantBlock.map(norm));
  const extra = haveBlock.filter((l) => norm(l) && !known.has(norm(l)));
  if (extra.length === 0) {
    console.log(`PASS  ${file}: install lines found in ${owner}/${repo}@${ref} README`);
    continue;
  }
  if (write) {
    lines.splice(have.start, have.end - have.start, ...wantBlock);
    fs.writeFileSync(file, lines.join("\n"));
    console.log(`SYNC  ${file} <- ${owner}/${repo}@${ref}`);
    continue;
  }
  console.log(`FAIL  ${file}: install lines not in ${owner}/${repo}@${ref} README:`);
  for (const l of extra) console.log(`      ${l}`);
  failed++;
}
process.exit(failed ? 1 : 0);
