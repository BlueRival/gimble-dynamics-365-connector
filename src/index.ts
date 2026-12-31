import { type ConnectorVersion, type CrmConnector, UsageError } from '@gimble/core/connector';
import { allowedHosts, API_VERSION } from './api.js';
import { authFor } from './auth.js';
import { organizations, organizationFeatures } from './organization.js';
import { contactFeatures, contacts } from './contact.js';
import { dealFeatures, deals } from './deal.js';
import { taskFeatures, tasks } from './task.js';
import { callFeatures, calls } from './call.js';
import { meetingFeatures, meetings } from './meeting.js';
import { noteFeatures, notes } from './note.js';
import { emailFeatures, emails } from './email.js';
import { fields } from './fields.js';
import { leadFeatures, leads } from './lead.js';
import { type Dynamics365Options, Options } from './options.js';
import { pipelineFeatures, pipelines } from './pipeline.js';
import { displayName, limits } from './profile.js';
import { userFeatures, users } from './user.js';

export type { Dynamics365Options } from './options.js';

const version: ConnectorVersion = {
  features: {
    user: userFeatures,
    organization: organizationFeatures,
    contact: contactFeatures,
    lead: leadFeatures,
    deal: dealFeatures,
    task: taskFeatures,
    call: callFeatures,
    meeting: meetingFeatures,
    note: noteFeatures,
    email: emailFeatures,
    pipeline: pipelineFeatures,
  },
  objects: {
    user: users,
    organization: organizations,
    contact: contacts,
    lead: leads,
    deal: deals,
    pipeline: pipelines,
    task: tasks,
    call: calls,
    meeting: meetings,
    note: notes,
    email: emails,
  },
  fields,
};

function checked(given: Dynamics365Options): Options {
  const parsed = Options.safeParse(given);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map(({ path, message }) => `${path.join('.') || 'options'}: ${message}`);
  throw new UsageError(`The connector options are not valid. ${problems.join(' ')}`);
}

/** The Dynamics 365 Sales connector, for `connectors` of `createCore`. Options that are wrong throw a `UsageError`. */
export class Dynamics365 implements CrmConnector {
  readonly name = 'dynamics-365';
  readonly displayName = displayName;
  readonly allowedHosts = allowedHosts;
  readonly versions = { [API_VERSION]: version };
  readonly defaultVersion: string;
  readonly auth: CrmConnector['auth'];
  readonly limits: CrmConnector['limits'];
  readonly timeoutMs: number | undefined;

  constructor(options: Dynamics365Options) {
    const given = checked(options);
    this.auth = authFor(given);
    this.defaultVersion = given.defaultVersion ?? API_VERSION;
    this.limits = given.limits ?? limits;
    this.timeoutMs = given.timeoutMs;
  }
}
