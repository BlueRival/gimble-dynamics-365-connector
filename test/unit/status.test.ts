import { type JsonObject, LeadUpdate, RemoteId, TaskUpdate } from '@gimble/core';
import type { HttpRequest } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { leads } from '../../src/lead.js';
import { tasks } from '../../src/task.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('00000000-0000-4000-8000-000000000001');
const links = [{ objectType: 'contact', id: RemoteId.parse('00000000-0000-4000-8000-000000000002') } as const];
const statuses = (...options: readonly (readonly [number, number])[]) => ({
  OptionSet: { Options: options.map(([Value, State]) => ({ Value, State })) },
});
const bodyOf = (request: HttpRequest | undefined) => (request?.body?.kind === 'json' ? request.body.value : undefined);
const added = 200_000;

describe('the status of a lead', () => {
  const column = statuses([1, 0], [2, 0], [4, 2], [added, 2]);
  const lead = { leadid: id, lastname: 'Example' };
  const update = async (changes: JsonObject, answers: readonly (object | null)[]) => {
    const { http, sent } = fakeHttp(answers);
    return {
      got: await leads.update?.(callContext(http), id, { changes: LeadUpdate.parse(changes), options: {} }),
      sent,
    };
  };

  it('is sent with the state the CRM names for it, both ways', async () => {
    const closed = await update({ leadStatus: String(added) }, [column, null, lead]);
    expect(bodyOf(closed.sent[1])).toEqual({ statecode: 2, statuscode: added });
    const opened = await update({ leadStatus: '1' }, [column, null, lead]);
    expect(bodyOf(opened.sent[1])).toEqual({ statecode: 0, statuscode: 1 });
    expect((await update({ title: 'Buyer' }, [null, lead])).sent).toHaveLength(2);
  });

  it('is part of a new lead when it is open, and is set after when it is not', async () => {
    const input = { lastName: 'Example' };
    const open = fakeHttp([column, lead, lead]);
    await leads.create?.(callContext(open.http), { ...input, leadStatus: '2' });
    expect(bodyOf(open.sent[1])).toEqual({ lastname: 'Example', subject: 'Example', statuscode: 2 });
    const ended = fakeHttp([column, lead, null, []]);
    const got = await leads.create?.(callContext(ended.http), { ...input, leadStatus: '4' });
    expect(bodyOf(ended.sent[1])).toEqual({ lastname: 'Example', subject: 'Example' });
    expect(bodyOf(ended.sent[2])).toEqual({ statecode: 2, statuscode: 4 });
    expect(got?.ok === false ? got.error.partial : undefined).toEqual([{ objectType: 'lead', id }]);
  });

  it('makes no lead when the account has no such status', async () => {
    const { http, sent } = fakeHttp([column]);
    const got = await leads.create?.(callContext(http), { lastName: 'Example', leadStatus: 'New' });
    expect(got?.ok === false ? got.error.issues?.[0]?.path : undefined).toBe('leadStatus');
    expect(sent).toHaveLength(1);
  });
});

describe('the status of a task', () => {
  const column = statuses([2, 0], [5, 1], [6, 2], [added, 1]);
  const update = async (changes: JsonObject, answers: readonly (object | null)[]) => {
    const { http, sent } = fakeHttp(answers);
    return {
      got: await tasks.update(callContext(http), id, { changes: TaskUpdate.parse(changes), options: {} }),
      sent,
    };
  };

  it('is sent with the state the CRM names for it, also one an administrator added', async () => {
    for (const [status, statecode] of [
      [added, 1],
      [6, 2],
      [2, 0],
    ] as const) {
      const { sent } = await update({ taskStatus: String(status) }, [column, null, { activityid: id }]);
      expect(bodyOf(sent[1])).toEqual({ statecode, statuscode: status });
    }
  });

  it('follows from done when it is not named, without a lookup', async () => {
    const [done, open] = [
      await update({ done: true }, [null, { activityid: id }]),
      await update({ done: false }, [null, { activityid: id }]),
    ];
    expect(bodyOf(done.sent[0])).toEqual({ statecode: 1, statuscode: 5 });
    expect(bodyOf(open.sent[0])).toEqual({ statecode: 0, statuscode: 2 });
  });

  it('is refused against done, before a task is made or changed', async () => {
    const changed = await update({ done: true, taskStatus: '6' }, [column]);
    const { http, sent } = fakeHttp([column]);
    const made = await tasks.create(callContext(http), { subject: 'x', done: false, taskStatus: String(added), links });
    for (const got of [changed.got, made]) expect(got.ok ? undefined : got.error.issues?.[0]?.path).toBe('taskStatus');
    expect([changed.sent.length, sent.length]).toEqual([1, 1]);
  });
});
