import assert from 'node:assert/strict';
import { resolveInitialLanguage, localeForLanguage } from './language.ts';

// Pilihan manual tersimpan selalu menang atas deteksi browser.
assert.equal(resolveInitialLanguage('en', 'id-ID'), 'en');
assert.equal(resolveInitialLanguage('id', 'en-US'), 'id');
// Pertama dibuka: mengikuti bahasa browser/HP.
assert.equal(resolveInitialLanguage(null, 'id-ID'), 'id');
assert.equal(resolveInitialLanguage(null, 'id'), 'id');
assert.equal(resolveInitialLanguage(null, 'en-US'), 'en');
assert.equal(resolveInitialLanguage(null, 'ms-MY'), 'en');
assert.equal(resolveInitialLanguage(undefined, ''), 'en');
assert.equal(resolveInitialLanguage('xx', 'id-ID'), 'id');

assert.equal(localeForLanguage('id'), 'id-ID');
assert.equal(localeForLanguage('en'), 'en-US');

console.log('language.test.mjs OK');
