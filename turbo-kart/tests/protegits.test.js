// Regla sagrada: els fitxers del joc original han de quedar idèntics.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const lines = fs.readFileSync(path.join(__dirname, 'protegits.sha256'), 'utf8').trim().split('\n');

for (const line of lines) {
  const [hash, file] = line.trim().split(/\s+\*?/);
  test(`protegit: ${file}`, () => {
    // CRLF -> LF perquè un checkout a Windows no doni fals positiu
    const data = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    assert.strictEqual(crypto.createHash('sha256').update(data, 'utf8').digest('hex'), hash, `${file} ha canviat`);
  });
}
