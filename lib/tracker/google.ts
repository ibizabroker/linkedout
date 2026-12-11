import { browser } from 'wxt/browser';
import {
  classifyAppend,
  classifyCheck,
  classifySignInError,
  sheetFromId,
  type AppendResult,
  type SheetCheck,
  type SignInFailure,
  type TrackerSheet,
} from './domain.ts';
import type { EditReply, RowsFailure } from './messages.ts';
import { parseAppliedTimes } from '../stats/sheet-values.ts';
import type { SheetRow } from './row.ts';
import {
  dayText,
  editableFields,
  parseGrid,
  planEdit,
  toRows,
  type EditField,
  type Grid,
  type RowEdit,
  type TrackerRow,
} from './sheet-grid.ts';
import {
  WEB_AUTH_TOKEN_KEY,
  buildGoogleAuthUrl,
  signsInWithWebAuthFlow,
  webAuthClientId,
  parseCachedToken,
  parseGoogleAuthRedirect,
} from './oauth.ts';
import {
  appendCellsBody,
  appliedOnUrl,
  batchUpdateUrl,
  createFileBody,
  createFileUrl,
  findTrackerUrl,
  fileUrl,
  formatBody,
  parseFileId,
  parseFirstSheetId,
  parseFoundFile,
  parseApplicationsSheetId,
  parseApplicationsTab,
  editCellsBody,
  rowsUrl,
  sheetPropertiesUrl,
  sheetTabsUrl,
} from './sheet-requests.ts';

const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export class SignInError extends Error {
  readonly failure: SignInFailure;

  constructor(failure: SignInFailure, message: string) {
    super(message);
    this.failure = failure;
  }
}

export class GoogleApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Google API responded ${status}`);
    this.status = status;
  }
}

const SIGN_IN_TIMEOUT_MS = 120_000;
const SILENT_RENEWAL_TIMEOUT_MS = 30_000;

function signInTimeout(ms: number): {
  readonly promise: Promise<never>;
  readonly stop: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new SignInError('cancelled', 'Sign-in timed out'));
    }, ms);
  });
  return { promise, stop: () => clearTimeout(timer) };
}

async function getToken(interactive: boolean): Promise<string> {
  if (signsInWithWebAuthFlow) {
    return getWebAuthToken(interactive);
  }
  const timeout = interactive ? signInTimeout(SIGN_IN_TIMEOUT_MS) : undefined;
  try {
    const request = browser.identity.getAuthToken({ interactive });
    const { token } = await (timeout === undefined
      ? request
      : Promise.race([request, timeout.promise]));
    if (token === undefined || token.length === 0) {
      throw new SignInError('failed', 'No token returned');
    }
    return token;
  } catch (error) {
    if (error instanceof SignInError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'Sign-in failed';
    throw new SignInError(classifySignInError(message), message);
  } finally {
    timeout?.stop();
  }
}

async function getWebAuthToken(interactive: boolean): Promise<string> {
  if (!interactive) {
    const stored = await browser.storage.local.get(WEB_AUTH_TOKEN_KEY);
    const cached = parseCachedToken(stored[WEB_AUTH_TOKEN_KEY]);
    if (cached !== undefined) {
      return cached;
    }
  }

  const clientId = webAuthClientId();
  if (clientId === undefined) {
    throw new SignInError('failed', 'Google client ID is not configured');
  }

  const state = crypto.randomUUID();
  const url = buildGoogleAuthUrl({
    clientId,
    redirectUri: browser.identity.getRedirectURL(),
    state,
  });

  const timeout = signInTimeout(interactive ? SIGN_IN_TIMEOUT_MS : SILENT_RENEWAL_TIMEOUT_MS);
  try {
    const request = browser.identity.launchWebAuthFlow({ url, interactive });
    const redirectUrl = await Promise.race([request, timeout.promise]);
    if (redirectUrl === undefined) {
      throw new SignInError('failed', 'No redirect URL returned');
    }
    const result = parseGoogleAuthRedirect(redirectUrl, state);
    if (!result.ok) {
      throw new SignInError(result.failure, result.message);
    }
    await browser.storage.local.set({ [WEB_AUTH_TOKEN_KEY]: result.cached });
    return result.cached.token;
  } catch (error) {
    if (error instanceof SignInError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'Sign-in failed';
    throw new SignInError(classifySignInError(message), message);
  } finally {
    timeout.stop();
  }
}

async function removeCachedToken(token: string): Promise<void> {
  if (signsInWithWebAuthFlow) {
    await browser.storage.local.remove(WEB_AUTH_TOKEN_KEY);
    return;
  }
  await browser.identity.removeCachedAuthToken({ token });
}

async function send(interactive: boolean, url: string, init: RequestInit = {}): Promise<Response> {
  const attempt = async (token: string): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  const token = await getToken(interactive);
  const response = await attempt(token);
  if (response.status !== 401) {
    return response;
  }
  await removeCachedToken(token);
  return attempt(await getToken(interactive));
}

async function sendJson(interactive: boolean, url: string, body?: unknown): Promise<unknown> {
  const response = await send(
    interactive,
    url,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  if (!response.ok) {
    throw new GoogleApiError(response.status);
  }
  return response.json();
}

async function findSheet(interactive: boolean): Promise<TrackerSheet | undefined> {
  const found = parseFoundFile(await sendJson(interactive, findTrackerUrl()));
  return found === undefined ? undefined : sheetFromId(found.id, found.name);
}

async function createSheet(interactive: boolean): Promise<TrackerSheet> {
  const id = parseFileId(await sendJson(interactive, createFileUrl(), createFileBody()));
  if (id === undefined) {
    throw new Error('Drive did not return a file id');
  }
  try {
    const sheetId = parseFirstSheetId(await sendJson(interactive, sheetPropertiesUrl(id)));
    if (sheetId === undefined) {
      throw new Error('The new spreadsheet has no sheet');
    }
    await sendJson(interactive, batchUpdateUrl(id), formatBody(sheetId));
  } catch (error) {
    await send(interactive, fileUrl(id), { method: 'DELETE' }).catch(() => undefined);
    throw error;
  }
  return sheetFromId(id);
}

export async function connectSheet(): Promise<TrackerSheet> {
  return (await findSheet(true)) ?? createSheet(true);
}

export function recreateSheet(): Promise<TrackerSheet> {
  return createSheet(true);
}

export async function checkSheet(sheet: TrackerSheet): Promise<SheetCheck> {
  try {
    const response = await send(false, fileUrl(sheet.spreadsheetId, 'trashed,name'));
    const file =
      response.status === 200
        ? ((await response.json()) as { trashed?: unknown; name?: unknown })
        : {};
    return {
      result: classifyCheck(
        response.status,
        response.status === 200 ? file.trashed === true : undefined,
      ),
      ...(typeof file.name === 'string' ? { name: file.name } : {}),
    };
  } catch {
    return { result: 'error' };
  }
}

export async function appendRow(sheet: TrackerSheet, row: SheetRow): Promise<AppendResult> {
  try {
    const tabs = await send(false, sheetTabsUrl(sheet.spreadsheetId));
    if (!tabs.ok) {
      console.warn('[linkedout] reading the sheet tabs failed', tabs.status, await tabs.text());
      return classifyAppend(tabs.status);
    }
    const sheetId = parseApplicationsSheetId(await tabs.json());
    if (sheetId === undefined) {
      return 'error';
    }
    const response = await send(false, batchUpdateUrl(sheet.spreadsheetId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(appendCellsBody(sheetId, row)),
    });
    if (!response.ok) {
      console.warn('[linkedout] append failed', response.status, await response.text());
    }
    return classifyAppend(response.status);
  } catch (error) {
    console.warn('[linkedout] append failed', error);
    return error instanceof SignInError ? 'auth-expired' : 'error';
  }
}

export type AppliedTimesResult =
  | { readonly result: 'ok'; readonly times: readonly number[] }
  | { readonly result: Exclude<AppendResult, 'ok'> };

export async function readAppliedTimes(sheet: TrackerSheet): Promise<AppliedTimesResult> {
  try {
    const response = await send(false, appliedOnUrl(sheet.spreadsheetId));
    const result = classifyAppend(response.status);
    return result === 'ok'
      ? { result, times: parseAppliedTimes(await response.json()) }
      : { result };
  } catch (error) {
    return { result: error instanceof SignInError ? 'auth-expired' : 'error' };
  }
}

export async function renewSignIn(): Promise<void> {
  await getToken(true);
}

export async function signOut(): Promise<void> {
  if (signsInWithWebAuthFlow) {
    const stored = await browser.storage.local.get(WEB_AUTH_TOKEN_KEY);
    const token = parseCachedToken(stored[WEB_AUTH_TOKEN_KEY], 0);
    await browser.storage.local.remove(WEB_AUTH_TOKEN_KEY).catch(() => undefined);
    if (token !== undefined) {
      await fetch(`${REVOKE_URL}?${new URLSearchParams({ token })}`, { method: 'POST' }).catch(
        () => undefined,
      );
    }
    return;
  }
  let token: string | undefined;
  try {
    token = (await browser.identity.getAuthToken({ interactive: false })).token;
  } catch {
    return;
  }
  if (token === undefined) {
    return;
  }
  await fetch(`${REVOKE_URL}?${new URLSearchParams({ token })}`, { method: 'POST' }).catch(
    () => undefined,
  );
  await browser.identity.removeCachedAuthToken({ token }).catch(() => undefined);
}

type GridResult =
  | { readonly result: 'ok'; readonly sheetId: number; readonly grid: Grid }
  | { readonly result: RowsFailure };

async function loadGrid(sheet: TrackerSheet): Promise<GridResult> {
  try {
    const tabs = await send(false, sheetTabsUrl(sheet.spreadsheetId));
    const tabsResult = classifyAppend(tabs.status);
    if (tabsResult !== 'ok') {
      return { result: tabsResult };
    }
    const tab = parseApplicationsTab(await tabs.json());
    if (tab === undefined) {
      return { result: 'no-table' };
    }
    const values = await send(false, rowsUrl(sheet.spreadsheetId, tab.title));
    const valuesResult = classifyAppend(values.status);
    if (valuesResult !== 'ok') {
      return { result: valuesResult };
    }
    const grid = parseGrid(await values.json());
    return grid === undefined
      ? { result: 'no-table' }
      : { result: 'ok', sheetId: tab.sheetId, grid };
  } catch (error) {
    return { result: error instanceof SignInError ? 'auth-expired' : 'error' };
  }
}

export type TrackerRowsResult =
  | {
      readonly result: 'ok';
      readonly rows: readonly TrackerRow[];
      readonly editable: readonly EditField[];
    }
  | { readonly result: RowsFailure };

export async function readTrackerRows(sheet: TrackerSheet): Promise<TrackerRowsResult> {
  const loaded = await loadGrid(sheet);
  return loaded.result === 'ok'
    ? { result: 'ok', rows: toRows(loaded.grid), editable: editableFields(loaded.grid) }
    : { result: loaded.result };
}

function todaySerial(now: Date): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000 + 25569;
}

export async function editTrackerRow(
  sheet: TrackerSheet,
  edit: RowEdit,
  now: Date,
): Promise<EditReply> {
  const loaded = await loadGrid(sheet);
  if (loaded.result === 'no-table') {
    return { status: 'refused', reason: 'no-column' };
  }
  if (loaded.result !== 'ok') {
    return { status: 'failed', reason: loaded.result };
  }
  const plan = planEdit(loaded.grid, edit, todaySerial(now));
  if (plan.kind === 'conflict') {
    return { status: 'conflict', current: plan.current };
  }
  if (plan.kind === 'refused') {
    return { status: 'refused', reason: plan.reason };
  }
  try {
    const response = await send(false, batchUpdateUrl(sheet.spreadsheetId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editCellsBody(loaded.sheetId, plan)),
    });
    const result = classifyAppend(response.status);
    if (result !== 'ok') {
      console.warn('[linkedout] edit failed', response.status);
      return { status: 'failed', reason: result };
    }
    return {
      status: 'done',
      value: plan.value,
      lastUpdate: plan.lastUpdate === undefined ? undefined : dayText(now.getTime()),
    };
  } catch (error) {
    return { status: 'failed', reason: error instanceof SignInError ? 'auth-expired' : 'error' };
  }
}
