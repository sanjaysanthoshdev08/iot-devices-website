#!/usr/bin/env node
/*
 * Saves your mail-sending (SMTP) settings into the git-ignored ".env" file, asking for the SMTP key
 * privately (typing is hidden, nothing is printed or sent anywhere).
 *
 *   node scripts/set-mail.js
 *
 * Works with Brevo (smtp-relay.brevo.com, port 587) or any other SMTP service.
 * Optional:  --out <file>   write somewhere else (used by the tests)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const root = path.resolve(__dirname, '..');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Replace or add KEY=value lines (and un-comment them if they were commented examples). */
function applySettings(text, values) {
  const lines = text.split(/\r?\n/);
  const done = new Set();
  const result = lines.map((line) => {
    const m = /^#?\s*([A-Z0-9_]+)=/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(values, m[1]) && !done.has(m[1])) {
      done.add(m[1]);
      return `${m[1]}=${values[m[1]]}`;
    }
    return line;
  });
  for (const key of Object.keys(values)) {
    if (!done.has(key)) result.push(`${key}=${values[key]}`);
  }
  return result.join('\n');
}

const looksLikeEmail = (text) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

let piped = null; // answers read up front when the input is not a keyboard (used by tests)

function ask(rl, question, { hidden = false, fallback = '' } = {}) {
  if (piped) {
    const answer = (piped.shift() || '').trim();
    return Promise.resolve(answer || fallback);
  }
  return new Promise((resolve) => {
    if (hidden) {
      const original = rl._writeToOutput;
      rl._writeToOutput = function (s) { if (s.includes(question)) original.call(rl, s); };
      rl.question(question, (answer) => {
        rl._writeToOutput = original;
        process.stdout.write('\n');
        resolve(answer.trim());
      });
    } else {
      rl.question(question + (fallback ? ` [${fallback}]` : '') + ': ', (answer) => resolve(answer.trim() || fallback));
    }
  });
}

async function main() {
  const out = path.resolve(arg('--out') || path.join(root, '.env'));
  if (!process.stdin.isTTY) piped = fs.readFileSync(0, 'utf8').split(/\r?\n/);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });

  console.log('Mail settings (for alert emails, password-reset emails and contact-form emails).');
  console.log('Brevo: Settings > SMTP & API > SMTP tab. Your SMTP key is typed hidden and saved only in ' + out);
  console.log('Never paste the key anywhere else (not in chat, not in another question here).');
  console.log('');

  const host = await ask(rl, 'SMTP server', { fallback: 'smtp-relay.brevo.com' });
  const port = await ask(rl, 'SMTP port', { fallback: '587' });
  const username = await ask(rl, 'SMTP login (Brevo: ends with @smtp-brevo.com)');
  const key = await ask(rl, 'SMTP key (hidden): ', { hidden: true });
  console.log(key ? `  -> key received (${key.length} characters, not shown)` : '  -> nothing received for the key');
  const fromAddress = await ask(rl, 'Sender email address you verified in Brevo (e.g. noreply@yourdomain.com)');
  const fromName = await ask(rl, 'Sender name', { fallback: 'HYKON' });
  const notify = await ask(rl, 'Who should get contact-form messages (email, optional)');
  rl.close();

  if (!looksLikeEmail(fromAddress) || /^xsmtpsib-/i.test(fromAddress)) {
    console.error('');
    console.error('The sender address must be an email address like noreply@yourdomain.com - nothing was saved.');
    console.error('If you pasted your SMTP key there by mistake, delete that key in Brevo and make a new one.');
    process.exit(1);
  }
  if (!host || !port || !username || key.length < 20 || looksLikeEmail(key)) {
    console.error('');
    console.error('Something is empty or looks wrong (the SMTP key is a long text, not an email) - nothing was saved. Run it again.');
    process.exit(1);
  }

  const values = {
    SPRING_MAIL_HOST: host,
    SPRING_MAIL_PORT: port,
    SPRING_MAIL_USERNAME: username,
    SPRING_MAIL_PASSWORD: key,
    MAIL_FROM: `${fromName} <${fromAddress}>`,
  };
  if (notify) values.ENQUIRY_NOTIFY_TO = notify;

  const example = path.join(root, '.env.example');
  const base = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : fs.readFileSync(example, 'utf8');
  fs.writeFileSync(out, applySettings(base, values), { mode: 0o600 });

  console.log('');
  console.log('Saved to ' + out + ' (the key is not shown). Tell Claude "mail settings saved" and the test email will be sent.');
}

if (require.main === module) main();
module.exports = { applySettings };
