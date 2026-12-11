import { describe, expect, test } from 'bun:test';
import { sheetFromId } from './domain.ts';
import {
  parseActionReply,
  parseCheckReply,
  parseEditReply,
  parseRequest,
  parseRowsReply,
  parseStatsReply,
} from './messages.ts';
import { jobRow } from './test-rows.ts';

describe('tracker requests', () => {
  test('a known action in a tracker message parses', () => {
    expect(parseRequest({ type: 'linkedout/tracker', action: 'recreate' })).toEqual({
      action: 'recreate',
    });
  });

  test('other messages and unknown actions are ignored', () => {
    expect(parseRequest({ type: 'linkedout/tracker', action: 'wipe' })).toBeUndefined();
    expect(parseRequest({ type: 'other', action: 'connect' })).toBeUndefined();
    expect(parseRequest(null)).toBeUndefined();
    expect(parseRequest('connect')).toBeUndefined();
  });
});

describe('tracker replies', () => {
  test('an action that finished carries the stored sheet or null', () => {
    const sheet = sheetFromId('abc');
    expect(parseActionReply({ status: 'done', sheet })).toEqual({ status: 'done', sheet });
    expect(parseActionReply({ status: 'done', sheet: null })).toEqual({
      status: 'done',
      sheet: null,
    });
  });

  test('cancel and failure replies parse', () => {
    expect(parseActionReply({ status: 'cancelled' })).toEqual({ status: 'cancelled' });
    expect(parseActionReply({ status: 'failed' })).toEqual({ status: 'failed' });
  });

  test('a done reply with a malformed sheet is rejected', () => {
    expect(
      parseActionReply({ status: 'done', sheet: { spreadsheetId: 'a', url: 'x' } }),
    ).toBeUndefined();
    expect(parseActionReply({ status: 'done' })).toBeUndefined();
    expect(parseActionReply(undefined)).toBeUndefined();
  });

  test('check replies parse to their result', () => {
    expect(parseCheckReply({ status: 'missing' })).toBe('missing');
    expect(parseCheckReply({ status: 'ok' })).toBe('ok');
    expect(parseCheckReply({ status: 'done' })).toBeUndefined();
  });
});

describe('stats refresh', () => {
  test('the refresh request parses', () => {
    expect(parseRequest({ type: 'linkedout/tracker', action: 'refresh-stats' })).toEqual({
      action: 'refresh-stats',
    });
  });

  test('a done reply carries the cache, a failed reply nothing', () => {
    const stats = { version: 1, times: [1, 2], readAt: 3 };
    expect(parseStatsReply({ status: 'done', stats })).toEqual({ status: 'done', stats });
    expect(parseStatsReply({ status: 'failed' })).toEqual({ status: 'failed' });
  });

  test('a done reply without a valid cache is rejected', () => {
    expect(parseStatsReply({ status: 'done' })).toBeUndefined();
    expect(parseStatsReply({ status: 'done', stats: { times: [] } })).toBeUndefined();
    expect(parseStatsReply(undefined)).toBeUndefined();
  });
});

describe('row requests', () => {
  const edit = {
    identity: { jobId: '1', appliedOn: '46000', company: 'Acme', title: 'Engineer' },
    field: 'Notes',
    expected: '',
    value: 'hello',
  };
  const message = (body: unknown) => ({
    type: 'linkedout/tracker',
    action: 'edit-row',
    edit: body,
  });

  test('reading rows needs no payload', () => {
    expect(parseRequest({ type: 'linkedout/tracker', action: 'read-rows' })).toEqual({
      action: 'read-rows',
    });
  });

  test('a well formed edit parses', () => {
    expect(parseRequest(message(edit))).toEqual({ action: 'edit-row', edit });
  });

  test('edits to other fields, bad statuses and oversized notes are rejected', () => {
    expect(parseRequest(message({ ...edit, field: 'Company' }))).toBeUndefined();
    expect(parseRequest(message({ ...edit, field: 'Status', value: 'Hired!!' }))).toBeUndefined();
    expect(parseRequest(message({ ...edit, field: 'Status', value: 'Offer' }))).not.toBeUndefined();
    expect(parseRequest(message({ ...edit, value: 'x'.repeat(5001) }))).toBeUndefined();
    expect(parseRequest(message({ ...edit, identity: { jobId: 1 } }))).toBeUndefined();
    expect(parseRequest(message(null))).toBeUndefined();
  });
});

describe('row replies', () => {
  test('rows survive the round trip and a bad row rejects the reply', () => {
    const row = jobRow({ jobId: '5', notes: '=1+1' });
    const reply = { status: 'done', rows: [row], editable: ['Status'], readAt: 5 };
    expect(parseRowsReply(JSON.parse(JSON.stringify(reply)))).toEqual(reply);
    expect(parseRowsReply({ ...reply, rows: [{ ...row, status: 3 }] })).toBeUndefined();
    expect(
      parseRowsReply({ ...reply, rows: [{ ...row, link: 'http://insecure' }] }),
    ).toBeUndefined();
    expect(parseRowsReply({ ...reply, editable: ['Company'] })).toBeUndefined();
    expect(parseRowsReply({ status: 'failed', reason: 'auth-expired' })).toEqual({
      status: 'failed',
      reason: 'auth-expired',
    });
    expect(parseRowsReply({ status: 'failed', reason: 'nope' })).toBeUndefined();
  });

  test('edit replies parse by status', () => {
    expect(parseEditReply({ status: 'done', value: 'x' })).toEqual({
      status: 'done',
      value: 'x',
      lastUpdate: undefined,
    });
    expect(parseEditReply({ status: 'conflict', current: 'y' })).toEqual({
      status: 'conflict',
      current: 'y',
    });
    expect(parseEditReply({ status: 'refused', reason: 'ambiguous' })).not.toBeUndefined();
    expect(parseEditReply({ status: 'failed', reason: 'consent' })).not.toBeUndefined();
    expect(parseEditReply({ status: 'failed', reason: 'else' })).toBeUndefined();
    expect(parseEditReply({ status: 'done' })).toBeUndefined();
  });
});
