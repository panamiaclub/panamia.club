import { nativePlatform } from './native';
import type { KeyboardPlugin } from '@capacitor/keyboard';

let pendingAccessoryUpdate: Promise<void> = Promise.resolve();

export function trackNativeChatKeyboard(
  loadKeyboard: () => Promise<{
    Keyboard: Pick<KeyboardPlugin, 'setAccessoryBarVisible'>;
  }> = () => import('@capacitor/keyboard')
): () => void {
  if (
    nativePlatform() !== 'ios' ||
    !window.Capacitor?.isPluginAvailable?.('Keyboard')
  )
    return () => {};

  let stopped = false;
  let focusedComposer: Element | null = null;
  // Load inside the handled queue so a failed import cannot reject unobserved.
  let keyboard: ReturnType<typeof loadKeyboard> | undefined;
  const update = () => {
    focusedComposer = document.activeElement?.matches(
      'textarea[data-native-chat-composer]'
    )
      ? document.activeElement
      : null;
    const apply = async () => {
      const { Keyboard } = await (keyboard ??= loadKeyboard());
      // Re-read after loading/waiting: focus or the route may have changed.
      const isVisible =
        stopped ||
        !document.activeElement?.matches('textarea[data-native-chat-composer]');
      await Keyboard.setAccessoryBarVisible({ isVisible });
    };
    pendingAccessoryUpdate = pendingAccessoryUpdate
      .then(apply, apply)
      .catch((error: unknown) => {
        keyboard = undefined;
        console.error('[mobile] chat keyboard accessory update failed', error);
      });
  };
  const onFocusOut = () => queueMicrotask(update);
  // Removing a focused textarea need not dispatch focusout (e.g. route changes).
  const observer =
    typeof MutationObserver === 'undefined'
      ? undefined
      : new MutationObserver(() => {
          if (focusedComposer && !focusedComposer.isConnected) update();
        });
  observer?.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', onFocusOut);
  update();
  return () => {
    stopped = true;
    observer?.disconnect();
    document.removeEventListener('focusin', update);
    document.removeEventListener('focusout', onFocusOut);
    update();
  };
}
