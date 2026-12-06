import { makeHash } from './password.mjs';

if (process.stdin.isTTY) {
  console.error('Read a password from stdin. See README.md for a hidden-input command.');
  process.exit(1);
}
let input = '';
for await (const chunk of process.stdin.setEncoding('utf8')) input += chunk;
const password = input.replace(/\r?\n$/, '');
if (password.length < 16 || password.length > 256) {
  console.error('Use a password between 16 and 256 characters.');
  process.exit(1);
}
console.log(await makeHash(password));
