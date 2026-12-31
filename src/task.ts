// Tasks as unified tasks. Written from:
// reference/entities/task (subject is required)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Task, TaskCreate, TaskUpdate } from '@gimble/core';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/core/connector';
import { common, kept, maxLinks, readOnly, readWrite, required, unreadable } from './features.js';
import { makeThenEnd } from './making.js';
import { invalid, type Stated } from './map/record.js';
import { completed, taskOf, taskSent } from './map/task.js';
import { editOf, recordHandlers } from './records.js';
import { withState } from './status.js';
import { tables } from './tables.js';

const handlers = recordHandlers<Task, Stated<TaskUpdate>>({
  objectType: 'task',
  read: taskOf,
  sent: taskSent,
  columns: ['statecode', 'actualend'],
});

/** Adds to a write the state that goes with the status it names, which has to fit `done`. */
async function ending(ctx: CallContext, operation: string, changes: TaskUpdate): Promise<Outcome<Stated<TaskUpdate>>> {
  const { done, taskStatus: status } = changes;
  const got = await withState(ctx, operation, { table: tables.task, field: 'taskStatus', status, changes });
  if (!got.ok || status === undefined || done === undefined) return got;
  if (done === (got.value.state === completed.statecode)) return got;
  return invalid('taskStatus', 'A finished task has a status of finished tasks, and an open or canceled one has not.');
}

export const tasks = {
  list: handlers.list,
  get: handlers.get,
  create: async (ctx, { done, taskStatus, ...open }): Promise<Outcome<Task>> => {
    const status = { done, ...(taskStatus === undefined ? {} : { taskStatus }) };
    if (!done && taskStatus === undefined) return handlers.create(ctx, open);
    const after = await ending(ctx, 'task.create', status);
    return after.ok ? makeThenEnd(ctx, { objectType: 'task', handlers, open, after: after.value }) : after;
  },
  update: async (ctx, id, edit) => {
    const changes = await ending(ctx, 'task.update', edit.changes);
    return changes.ok ? handlers.update(ctx, id, { ...editOf(edit), changes: changes.value }) : changes;
  },
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Task, TaskCreate, TaskUpdate>;

/** What tasks support. The state of a task goes with its status, so `done` is written through `taskStatus`. */
export const taskFeatures: FeatureOf<'task'> = {
  ...common,
  searchFields: [],
  customFields: true,
  dueKinds: ['instant'],
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    due: readWrite,
    done: { ...kept, writtenThrough: 'taskStatus' },
    completedAt: readOnly,
    priority: kept,
    taskStatus: kept,
    links: kept,
  },
};
