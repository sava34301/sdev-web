import assert from 'node:assert/strict';
import { emptyDialect } from '../src/lang/dialect/spec';
import { upsertInstalledDialect } from '../src/lib/dialect-install';

const first = emptyDialect({ name: 'First', slug: 'first' });
const second = emptyDialect({ name: 'Second', slug: 'second' });
const replacement = emptyDialect({ name: 'First updated', slug: 'first' });

const added = upsertInstalledDialect([first], second);
assert.deepEqual(added.map((item) => item.meta.slug), ['first', 'second']);

const replaced = upsertInstalledDialect(added, replacement);
assert.deepEqual(replaced.map((item) => item.meta.slug), ['second', 'first']);
assert.equal(replaced[1].meta.name, 'First updated');
assert.equal(replaced.length, 2);

assert.deepEqual(added.map((item) => item.meta.slug), ['first', 'second'], 'install must not mutate the previous shared list');

console.log('Dialect install state checks passed (3).');
