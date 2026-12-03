import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { trackNativeChatKeyboard } from '@/lib/mobile/chat-keyboard';

function install(t: TestContext, platform = 'ios', available = true) {
  const descriptors = new Map(
    ['window', 'document'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ])
  );
  t.after(() => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  let chatFocused = false;
  const dom = Object.assign(new EventTarget(), {
    activeElement: {
      isConnected: true,
      matches: (selector: string) =>
        selector === 'textarea[data-native-chat-composer]' && chatFocused,
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: dom,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      Capacitor: {
        isNativePlatform: () => platform !== 'web',
        getPlatform: () => platform,
        isPluginAvailable: (name: string) => name === 'Keyboard' && available,
      },
    },
  });
  return {
    detach() {
      chatFocused = false;
      dom.activeElement.isConnected = false;
    },
    focus(chat: boolean) {
      chatFocused = chat;
      dom.dispatchEvent(new Event('focusin'));
    },
    blur() {
      chatFocused = false;
      dom.dispatchEvent(new Event('focusout'));
    },
  };
}

test('only focused chat hides the toolbar; other fields, blur and teardown restore it', async (t) => {
  const dom = install(t);
  const calls: boolean[] = [];
  const stop = trackNativeChatKeyboard(async () => ({
    Keyboard: {
      async setAccessoryBarVisible({ isVisible }) {
        calls.push(isVisible);
      },
    },
  }));
  await setImmediate();
  assert.deepEqual(calls, [true]);
  dom.focus(true);
  await setImmediate();
  assert.equal(calls.at(-1), false);
  dom.focus(false); // GIF search or a normal account form
  await setImmediate();
  assert.equal(calls.at(-1), true);
  dom.focus(true);
  await setImmediate();
  dom.blur();
  await setImmediate();
  assert.equal(calls.at(-1), true);
  dom.focus(true);
  await setImmediate();
  stop();
  await setImmediate();
  assert.equal(calls.at(-1), true);
  const count = calls.length;
  dom.focus(true);
  await setImmediate();
  assert.equal(calls.length, count);
});

test('removing the focused composer without focusout restores the toolbar', async (t) => {
  const dom = install(t);
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'MutationObserver'
  );
  let mutated = () => {};
  let disconnected = false;
  Object.defineProperty(globalThis, 'MutationObserver', {
    configurable: true,
    value: class {
      constructor(callback: () => void) {
        mutated = callback;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    },
  });
  t.after(() => {
    if (descriptor)
      Object.defineProperty(globalThis, 'MutationObserver', descriptor);
    else Reflect.deleteProperty(globalThis, 'MutationObserver');
  });
  const calls: boolean[] = [];
  const stop = trackNativeChatKeyboard(async () => ({
    Keyboard: {
      async setAccessoryBarVisible({ isVisible }) {
        calls.push(isVisible);
      },
    },
  }));
  dom.focus(true);
  await setImmediate();
  assert.equal(calls.at(-1), false);
  dom.detach();
  mutated();
  await setImmediate();
  assert.equal(calls.at(-1), true);
  stop();
  await setImmediate();
  assert.equal(disconnected, true);
});

test('late plugin loading cannot hide a form after navigation or teardown', async (t) => {
  const dom = install(t);
  const calls: boolean[] = [];
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const stop = trackNativeChatKeyboard(async () => {
    await blocked;
    return {
      Keyboard: {
        async setAccessoryBarVisible({ isVisible }) {
          calls.push(isVisible);
        },
      },
    };
  });
  dom.focus(true);
  await setImmediate();
  stop();
  release();
  await setImmediate();
  assert.ok(calls.length > 0);
  assert.ok(calls.every(Boolean));
});

test('overlapping mounts serialize restoration before hiding the current chat', async (t) => {
  const dom = install(t);
  const calls: boolean[] = [];
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = trackNativeChatKeyboard(async () => {
    await blocked;
    return {
      Keyboard: {
        async setAccessoryBarVisible({ isVisible }) {
          calls.push(isVisible);
        },
      },
    };
  });
  await setImmediate();
  first();
  dom.focus(true);
  const second = trackNativeChatKeyboard(async () => ({
    Keyboard: {
      async setAccessoryBarVisible({ isVisible }) {
        calls.push(isVisible);
      },
    },
  }));
  release();
  await setImmediate();
  assert.deepEqual(calls, [true, true, false]);
  second();
  await setImmediate();
  assert.equal(calls.at(-1), true);
});

for (const [platform, available] of [
  ['android', true],
  ['web', true],
  ['ios', false],
] as const) {
  test(`${platform} with Keyboard available=${available} never loads an unsupported plugin`, async (t) => {
    const dom = install(t, platform, available);
    let loaded = false;
    const stop = trackNativeChatKeyboard(async () => {
      loaded = true;
      throw new Error('Must not load');
    });
    dom.focus(true);
    stop();
    await setImmediate();
    assert.equal(loaded, false);
  });
}

test('bridge failures are reported and do not poison later focus updates', async (t) => {
  const dom = install(t);
  const log = t.mock.method(console, 'error', () => {});
  const calls: boolean[] = [];
  let fail = true;
  const stop = trackNativeChatKeyboard(async () => ({
    Keyboard: {
      async setAccessoryBarVisible({ isVisible }) {
        if (fail) throw new Error('Bridge unavailable');
        calls.push(isVisible);
      },
    },
  }));
  await setImmediate();
  assert.equal(log.mock.callCount(), 1);
  fail = false;
  dom.focus(true);
  await setImmediate();
  assert.deepEqual(calls, [false]);
  stop();
  await setImmediate();
  assert.deepEqual(calls, [false, true]);
});
