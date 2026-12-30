// The facts about Dynamics 365 Sales that do not depend on the options, from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (PKCE, for every app)
// https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens (a refresh token is replaced on every use)
// api-limits (for each user: 6,000 requests in
// five minutes, and 52 at once)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { InputField, LimitRule } from '@gimble/core/connector';

export const displayName = 'Dynamics 365 Sales';

/** What to ask before the sign-in: a token is for one environment, which the sign-in has to name. */
export const environmentUrl: InputField = {
  key: 'environmentUrl',
  label: 'Dynamics 365 address',
  help: 'The address in the browser when Dynamics 365 Sales is open, such as https://example.crm.dynamics.com.',
  type: 'url',
  required: true,
};

/**
 * One grant is one user. The third limit, on the time requests take to run, is not counted here: its 429 is retried.
 */
export const limits: readonly LimitRule[] = [
  { kind: 'rate', scope: 'grant', limit: 6000, windowMs: 300_000 },
  { kind: 'concurrency', scope: 'grant', limit: 50 },
];
