// Emails as unified emails. Written from:
// reference/entities/email
// Nothing here sends an email. Seen in a trial environment: an email can only be made as a draft. Once it is completed,
// its text and its people can't change, and its time, direction, owner and record can.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate } from '@gimble/core';
import type { FeatureOf, ObjectHandler } from '@gimble/core/connector';
import { common, createOnly, kept, maxLinks } from './features.js';
import { makeThenEnd } from './making.js';
import { emailOf, emailSent, type EmailWrite } from './map/email.js';
import { editOf, recordHandlers } from './records.js';
import { partiesOf } from './vendor/party.js';

const handlers = recordHandlers<LoggedEmail, EmailWrite>({
  objectType: 'email',
  read: emailOf,
  sent: emailSent,
  columns: [
    'subject',
    'description',
    'directioncode',
    'senton',
    'actualend',
    'sender',
    '_regardingobjectid_value',
    '_ownerid_value',
  ],
  expand: partiesOf('email'),
  fields: false,
});

export const emails: ObjectHandler<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate> = {
  list: handlers.list,
  get: handlers.get,
  create: (ctx, input) =>
    makeThenEnd(ctx, { objectType: 'email', handlers, open: input, after: { ended: input.direction } }),
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
};

export const emailFeatures: FeatureOf<'email'> = {
  ...common,
  searchFields: [],
  customFields: false,
  maxLinks,
  fields: {
    subject: createOnly,
    body: createOnly,
    bodyHtml: createOnly,
    ownerId: kept,
    at: kept,
    direction: kept,
    from: createOnly,
    to: createOnly,
    cc: createOnly,
    links: kept,
  },
};
