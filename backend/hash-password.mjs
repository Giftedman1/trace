import { hashPassword } from './security.mjs';

// Read the secret from standard input so it stays out of shell arguments.
process.stdin.setEncoding('utf8');
let password = '';
for await (const part of process.stdin) {
  password += part;
  if (password.length > 258) throw new Error('Password input exceeds 256 characters.');
}
process.stdout.write(`${hashPassword(password.replace(/\r?\n$/, ''))}\n`);
