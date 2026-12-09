// Fails if anything secret-looking (or any server-only code) ended up in the built site.
// Plan §13: "No Printify token / Stripe secret in frontend bundle (search the built output)".
// Also checks the literal values of secret env vars when they are set (e.g. on Netlify builds).
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
if (!fs.existsSync(dist)) {
  console.error(`No build output at ${dist}. Run npm run build first.`);
  process.exit(2);
}

const PATTERNS = [
  [/sk_(live|test)_[A-Za-z0-9]{8,}/, 'Stripe secret key'],
  [/rk_(live|test)_[A-Za-z0-9]{8,}/, 'Stripe restricted key'],
  [/whsec_[A-Za-z0-9]{8,}/, 'Stripe webhook secret'],
  [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./, 'JWT (Printify tokens are JWTs)'],
  [/re_[A-Za-z0-9]{16,}/, 'Resend API key'],
  [/PRINTIFY_API_TOKEN|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|SMTP_PASS|RESEND_API_KEY/, 'secret env var name'],
  [/api\.printify\.com/, 'Printify API host (server-only code leaked)'],
  [/printifyProductCents|contributionFloorCents/, 'server-only cost model leaked'],
];
const SECRET_ENV = ['PRINTIFY_API_TOKEN', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'PRINTIFY_WEBHOOK_SECRET', 'SMTP_PASS', 'RESEND_API_KEY'];
const literals = SECRET_ENV.map((k) => [process.env[k], k]).filter(([v]) => v && v.length >= 8);

const problems = [];
let files = 0;
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|js|mjs|css|json|txt|xml|svg|map)$/.test(e.name)) {
      files++;
      const text = fs.readFileSync(p, 'utf8');
      for (const [re, label] of PATTERNS) if (re.test(text)) problems.push(`${path.relative(dist, p)}: ${label}`);
      for (const [value, name] of literals) if (text.includes(value)) problems.push(`${path.relative(dist, p)}: value of ${name}`);
    }
  }
})(dist);

if (problems.length) {
  console.error('SECRET CHECK FAILED:\n' + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
console.log(`Secret check passed: ${files} files in ${path.relative(process.cwd(), dist) || dist} scanned, ${literals.length} env values checked.`);
