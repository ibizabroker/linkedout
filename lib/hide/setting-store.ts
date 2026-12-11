import { browser } from 'wxt/browser';

export type Setting<Value, Read, Document> = {
  readonly key: string;
  readonly replaceType: string;
  readonly rejection: string;
  readonly parseStored: (raw: unknown) => Read;
  readonly parseDocument: (raw: unknown) => Value | undefined;
  readonly serialize: (value: Value) => Document;
  readonly unreadable: Read;
};

export type SettingStore<Value, Read> = {
  readonly watch: (onRead: (read: Read) => void) => () => void;
  readonly request: (value: Value) => Promise<Value>;
  readonly startOwner: () => void;
};

export function createSettingStore<Value, Read, Document>(
  setting: Setting<Value, Read, Document>,
): SettingStore<Value, Read> {
  function watch(onRead: (read: Read) => void): () => void {
    let stopped = false;

    void browser.storage.local.get(setting.key).then(
      (stored) => {
        if (!stopped) {
          onRead(setting.parseStored(stored[setting.key]));
        }
      },
      () => {
        if (!stopped) {
          onRead(setting.unreadable);
        }
      },
    );

    const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (
      changes,
      areaName,
    ) => {
      const change = areaName === 'local' ? changes[setting.key] : undefined;
      if (change !== undefined) {
        onRead(setting.parseStored(change.newValue));
      }
    };
    browser.storage.onChanged.addListener(onChanged);

    return () => {
      stopped = true;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }

  function request(value: Value): Promise<Value> {
    return browser.runtime
      .sendMessage({ type: setting.replaceType, document: setting.serialize(value) })
      .then((reply: unknown) => {
        const stored = setting.parseDocument(reply);
        if (stored === undefined) {
          throw new Error(setting.rejection);
        }
        return stored;
      });
  }

  function startOwner(): void {
    browser.runtime.onMessage.addListener((message, sender) => {
      if (!isReplaceMessage(message, setting.replaceType)) {
        return;
      }
      if (sender.id !== browser.runtime.id || !extensionSender(sender)) {
        return Promise.reject(new Error(setting.rejection));
      }
      const next = setting.parseDocument(message.document);
      if (next === undefined) {
        return Promise.reject(new Error(setting.rejection));
      }
      return browser.storage.local
        .set({ [setting.key]: setting.serialize(next) })
        .then(() => setting.serialize(next));
    });
  }

  return { watch, request, startOwner };
}

function extensionSender(sender: { readonly tab?: unknown; readonly url?: string }): boolean {
  return sender.tab === undefined || sender.url?.startsWith(browser.runtime.getURL('')) === true;
}

function isReplaceMessage(
  message: unknown,
  type: string,
): message is { readonly type: string; readonly document: unknown } {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Record<string, unknown>).type === type &&
    'document' in message
  );
}
