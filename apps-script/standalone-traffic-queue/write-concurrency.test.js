'use strict';
/*
 * Model only: no network, real sheets, user data, credentials, or Apps Script calls.
 * Run with node write-concurrency.test.js. Demonstrates why a unique writer is a release gate.
 */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, 'Code.gs'), 'utf8');
const storeFn = source.match(/^function eliStore_\([\s\S]*?^}/m)?.[0];
assert.ok(storeFn, 'update this model if the production writer is refactored');

function check(caseName, initialRows) {
  const rows = initialRows.slice();
  const sh = {
    getLastRow: () => rows.length,
    getRange(index) {
      return { setNumberFormat() { return this; }, setValues([[value]]) { rows[index - 1] = value; } };
    }
  };
  const oldSelectRow = () => rows.length + 1;
  const oldWrite = (index, row) => { rows[index - 1] = row; };
  const newWrite = value => runInNewContext(storeFn + '\neliStore_(null, {sh}, null, null, [value]);', {
    sh, value, SpreadsheetApp:{flush(){}}
  });
  const append = value => rows.push(value); // model of one server-side atomic append

  if (caseName === 'separate-projects') {
    const chosen = oldSelectRow();
    newWrite('approved-new');
    oldWrite(chosen, 'legacy');
    assert.deepEqual(rows, [...initialRows, 'legacy']);
  } else if (caseName === 'append-only-new-project') {
    const chosen = oldSelectRow();
    append('approved-new');
    oldWrite(chosen, 'legacy');
    assert.deepEqual(rows, [...initialRows, 'legacy']);
  } else if (caseName === 'serialized-writer') {
    oldWrite(oldSelectRow(), 'legacy');
    newWrite('approved-new');
    assert.deepEqual(rows, [...initialRows, 'legacy', 'approved-new']);
  } else if (caseName === 'all-paths-atomic-append') {
    append('approved-new');
    append('legacy');
    assert.deepEqual(rows, [...initialRows, 'approved-new', 'legacy']);
  } else throw Error(caseName);
}
const cases = ['separate-projects', 'append-only-new-project', 'serialized-writer', 'all-paths-atomic-append'];
for (const tab of ['register', 'history']) {
  for (const name of cases) check(name, [tab + ':header', tab + ':existing-record']);
}
console.log('8/8 model checks passed; reproduces a row overwrite under a stale positional writer.');
