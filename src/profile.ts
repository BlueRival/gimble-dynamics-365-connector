// The facts about Dynamics 365 Sales that do not depend on the options, from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (PKCE, for every app)
// https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens (a refresh token is replaced on every use)
// api-limits (for each user: 6,000 requests in
// five minutes, and 52 at once)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { InputField, LimitRule } from '@gimble/core/connector';

export const displayName = 'Dynamics 365 Sales';

/** What to ask in every sign-in: a token is for one environment, which the sign-in has to name. */
export const environmentUrl: InputField = {
  key: 'environmentUrl',
  label: 'Dynamics 365 address',
  help: 'The address in the browser when Dynamics 365 Sales is open, such as https://example.crm.dynamics.com.',
  type: 'url',
  required: true,
};

export const environmentHelp = 'Enter an address that ends in dynamics.com, such as https://example.crm.dynamics.com.';

/** What an application of the customer is asked for, from the overview page of its registration. */
export const directoryId: InputField = {
  key: 'directoryId',
  label: 'Directory (tenant) ID',
  help: 'From the overview page of the app registration.',
  type: 'text',
  required: true,
};
export const directoryHelp = 'Enter the ID as the overview page shows it, 32 letters and digits with four hyphens.';

export const clientId: InputField = {
  key: 'clientId',
  label: 'Application (client) ID',
  help: 'From the same page.',
  type: 'text',
  required: true,
};

export const clientSecret: InputField = {
  key: 'clientSecret',
  label: 'Client secret',
  help: 'The value of a client secret of the app registration, not its ID.',
  type: 'secret',
  required: true,
};

export const certificate: InputField = {
  key: 'certificate',
  label: 'Certificate',
  help: 'The certificate that was uploaded to the app registration, in PEM form.',
  type: 'text',
  required: true,
};

export const privateKey: InputField = {
  key: 'privateKey',
  label: 'Private key',
  help: 'The RSA private key of the certificate, in PEM form, without a passphrase.',
  type: 'secret',
  required: true,
};

export const refusedApp =
  'The CRM refused these values. Check the directory and application IDs, and that the secret or certificate is valid.';
export const noApplicationUser =
  'The CRM gives the application no access. Add an application user with a security role in this environment.';

/**
 * One grant is one user. The third limit, on the time requests take to run, is not counted here: its 429 is retried.
 */
export const limits: readonly LimitRule[] = [
  { kind: 'rate', scope: 'grant', limit: 6000, windowMs: 300_000 },
  { kind: 'concurrency', scope: 'grant', limit: 50 },
];
