import { LimitRule } from '@gimble/core/connector';
import { z } from 'zod';
import { API_VERSION } from './api.js';

/** The settings of the operator, set once for every account. */
export const Options = z
  .strictObject({
    /** The application (client) id of the operator's Entra ID app registration, open to any organization. */
    clientId: z.string().min(1),
    /** A client secret of the same app registration. */
    clientSecret: z.string().min(1),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    /** The request limits, in place of the connector's own. For accounts on a plan that allows more. */
    limits: z.array(LimitRule).readonly().exactOptional(),
    /** How long one try of a request may take. The default is 30 seconds. */
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .readonly();
export type Options = z.infer<typeof Options>;
/** What `new Dynamics365()` takes. */
export type Dynamics365Options = z.input<typeof Options>;
