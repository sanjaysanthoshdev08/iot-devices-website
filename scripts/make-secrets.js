#!/usr/bin/env node
/*
 * Creates a ".env" file with STRONG random secrets for the real server (database password, login key,
 * first administrator passwords). Run once on the server machine:   npm run make-secrets
 *
 *  - never overwrites an existing .env (pass --force to replace it, a backup copy is kept)
 *  - writes the secrets ONLY into the .env file (never printed on screen)
 *  - the .env file is git-ignored, so it is never uploaded to GitHub
 *
 * Optional:  --out <file>   write somewhere else (used by the tests)
 *            --origin https://your-site.example   website address (CORS), default http://localhost
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** random text from an alphabet, using the secure random generator */
function pick(alphabet, length) {
  let out = '';
  while (out.length < length) {
    const byte = crypto.randomBytes(1)[0];
    if (byte < 256 - (256 % alphabet.length)) out += alphabet[byte % alphabet.length];
  }
  return out;
}

/** a password that satisfies the site's rules: upper + lower + digit + special, no spaces */
function strongPassword(length = 22) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digit = '23456789';
  const special = '!@#$%^*-_+=';
  const all = upper + lower + digit + special;
  const chars = [pick(upper, 1), pick(lower, 1), pick(digit, 1), pick(special, 1), ...pick(all, length - 4)];
  for (let i = chars.length - 1; i > 0; i--) { // shuffle
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** database password: letters and digits only (safe inside connection settings) */
function databasePassword() {
  return pick('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', 32);
}

/** login key: Base64 of 48 random bytes (the backend needs Base64, at least 32 bytes) */
function jwtSecret() {
  return crypto.randomBytes(48).toString('base64');
}

function build(example, origin) {
  const values = {
    POSTGRES_PASSWORD: databasePassword(),
    JWT_SECRET: jwtSecret(),
    HYKON_ADMIN_PASSWORD: strongPassword(),
    OVERSEER_PASSWORD: strongPassword(),
    APP_CORS_ALLOWED_ORIGINS: origin,
  };
  const seen = new Set();
  const lines = example.split(/\r?\n/).map((line) => {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(values, m[1])) {
      seen.add(m[1]);
      return `${m[1]}=${values[m[1]]}`;
    }
    return line;
  });
  for (const key of Object.keys(values)) {
    if (!seen.has(key)) lines.push(`${key}=${values[key]}`);
  }
  return lines.join('\n');
}

function main() {
  const out = path.resolve(arg('--out') || path.join(root, '.env'));
  const force = process.argv.includes('--force');
  const origin = arg('--origin') || 'http://localhost';

  if (fs.existsSync(out) && !force) {
    console.error(`${out} already exists - not changed. Use --force to replace it (a backup copy is kept).`);
    process.exit(1);
  }
  if (fs.existsSync(out) && force) {
    fs.copyFileSync(out, `${out}.backup-${Date.now()}`);
  }

  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  fs.writeFileSync(out, build(example, origin), { mode: 0o600 });

  console.log(`Created ${out} with new strong secrets (not shown here for safety).`);
  console.log('Open that file to read the administrator emails and passwords, keep a safe copy, and never share or commit it.');
}

if (require.main === module) main();
module.exports = { strongPassword, databasePassword, jwtSecret, build };
