# gimble-dynamics-365-connector

The Dynamics 365 Sales connector of gimble, published to npm as `@gimble/dynamics-365`. It is the only code that knows the API of Dynamics 365 Sales. The core is
https://github.com/BlueRival/gimble, and the rules in its AGENTS.md hold here too.

## Rules

- The connector implements the contract in
  https://github.com/BlueRival/gimble/blob/main/.agents/connector-contract.md, with no additions.
- Retries, rate limiting, token refresh, paging and the check of the output are the work of the core, never of this package.
- Never guess a specific of the vendor's API: read the vendor's page first. A specific that no page states is settled by
  a call against a test account.
- The text that a client can read never names the CRM. `src/manifest.ts` and `src/setup.ts` may.
- No secrets, account ids or data of real people in code, fixtures or tests.
- The major and minor version are those of the core that the connector works with.

## Pull requests

- An AI agent directed by an owner or a release manager approves its own finished work and internal work with the label
  `release`, without asking anyone. It never approves, labels or merges a pull request from the public: that waits for an
  owner.
- Nobody bypasses a test. Only an owner approves skipping one, case by case.

## Checks

`npm run lint`, `npm test`, `npm run check:package`, `npm run metrics`.

## Read when

| Read                     | When                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `.agents/decisions.md`   | Before any work on the connector: the choices already made, and what is not settled         |
| `.agents/vendor.md`      | Before writing code against the vendor's API: research notes, with an address for each fact |
| `.agents/change-code.md` | Changing code                                                                               |
| `.agents/fix-bug.md`     | Fixing a bug                                                                                |
| `.agents/release.md`     | Making or checking a release                                                                |
