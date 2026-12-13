import assert from 'node:assert/strict';
import test from 'node:test';
import { stopSpeech, toggleSpeech } from '../static/js/speech.js';

function speechFixture(t) {
  const spoken = [];
  const errors = [];
  const button = {
    classList: { add() {}, remove() {}, contains: () => false },
    hasAttribute: () => true,
    setAttribute(name, value) { this[name] = value; }
  };
  globalThis.window = {
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speak: entry => spoken.push(entry), cancel: t.mock.fn() }
  };
  t.after(() => { stopSpeech(); delete globalThis.window; });
  return { button, errors, spoken, read: () => toggleSpeech('**海大**', button, e => errors.push(e)) };
}

test('speech uses the Chinese browser voice if synthesis is unavailable, and can be stopped', async t => {
  const { button, spoken, errors, read } = speechFixture(t);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 502 }));
  await read();
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, '海大');
  assert.equal(spoken[0].lang, 'zh-CN');
  assert.equal(button['aria-pressed'], 'true');
  await read();
  assert.equal(window.speechSynthesis.cancel.mock.callCount(), 1);
  assert.equal(button['aria-pressed'], 'false');
  spoken[0].onerror();
  assert.deepEqual(errors, []);
});

test('a late error after leaving a page never starts a browser voice', async t => {
  const { read, spoken, errors } = speechFixture(t);
  const gate = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', () => gate.promise);
  const pending = read();
  stopSpeech();
  gate.reject(new Error('aborted'));
  await pending;
  assert.deepEqual(spoken, []);
  assert.deepEqual(errors, []);
});

test('failed playback with no browser voice resets the button and reports one error', async t => {
  const { button, read, errors } = speechFixture(t);
  delete window.speechSynthesis;
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await read();
  assert.equal(button['aria-pressed'], 'false');
  assert.equal(errors.length, 1);
});
