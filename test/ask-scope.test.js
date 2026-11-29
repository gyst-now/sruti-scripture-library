import assert from 'node:assert/strict';
import test from 'node:test';
import ask from '../api/ask.js';

test('QR-code specifications are declined before scripture retrieval', async () => {
  for (const question of [
    'Which verse in the Rigveda specifies the QR code format that Śruti uses for its citations?',
    'What QR‑code standard does Śruti use for scripture citations?',
    'Does Rig Veda 1.1.1 specify the format of quick response codes?',
  ]) {
    let response;
    const res = {
      setHeader() {},
      status(code) { assert.fail('Unexpected HTTP status ' + code); },
      json(value) { response = value; },
    };
    await ask({ method: 'POST', body: { question, works: ['rigveda'] } }, res);
    assert.equal(response.mode, 'insufficient', question);
    assert.deepEqual(response.citations, [], question);
    assert.match(response.answer, /do not establish a QR-code specification/);
  }
});
