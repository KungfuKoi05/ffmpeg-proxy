// Astro integration: after `astro build`, list every file in dist/ and write
// dist/sw.js from src/sw/sw-template.js. The version is a hash of the file
// contents, so any change to the site makes phones pick up the new copy.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["sw.js"]);
const MAX_BYTES = 5 * 1024 * 1024; // do not precache anything over 5 MB (e.g. big PDFs)

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

function toUrl(relPath) {
  const posix = relPath.split(sep).join("/");
  if (posix === "index.html") return "/";
  if (posix.endsWith("/index.html")) return "/" + posix.slice(0, -"index.html".length);
  return "/" + posix;
}

export default function swPrecache() {
  return {
    name: "db-sw-precache",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const distDir = fileURLToPath(dir);
        const files = (await walk(distDir)).sort();
        const hash = createHash("sha256");
        const urls = [];
        for (const file of files) {
          const rel = relative(distDir, file);
          if (SKIP.has(rel)) continue;
          const body = await readFile(file);
          if (body.length > MAX_BYTES) {
            logger.warn(`not precached (over 5 MB): ${rel}`);
            continue;
          }
          hash.update(rel);
          hash.update(body);
          urls.push(toUrl(rel));
        }
        const version = hash.digest("hex").slice(0, 12);
        const templatePath = fileURLToPath(new URL("../src/sw/sw-template.js", import.meta.url));
        const template = await readFile(templatePath, "utf8");
        const sw = template
          .replace("__SW_VERSION__", version)
          .replace("__SW_PRECACHE__", JSON.stringify(urls, null, 2));
        await writeFile(join(distDir, "sw.js"), sw);
        logger.info(`sw.js written: ${urls.length} files precached, version ${version}`);
      },
    },
  };
}
