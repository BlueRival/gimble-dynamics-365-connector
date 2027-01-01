# Change log

## 0.1.9 - 2027-01-01

- SECURITY.md says that version 0 is strictly for non-production use, and that all our software is used at your own risk and has no warranty.
- SECURITY.md no longer promises a time for an answer or a fix for version 0.

## 0.1.8 - 2026-12-31

- A customer can link an environment with an app of their own, with a client secret or a certificate.
- `clientId` and `clientSecret` are optional. Without them, there is no sign-in in the browser.

## 0.1.7 - 2026-12-31

- Emails can be logged, changed and deleted.

## 0.1.6 - 2026-12-31

- Leads and tasks: a status that belongs to another state than the record is in can be written.

## 0.1.5 - 2026-12-31

- Deals: `lostReason` can be read and written, and `source` can be read.

## 0.1.4 - 2026-12-31

- Deals: a move to the pipeline `default`, or a create in it, takes the deal out of its flows.

## 0.1.3 - 2026-12-31

- Deals: a won or lost deal can be moved to an open stage, or ended the other way.

## 0.1.2 - 2026-12-31

- Calls: `outcome` can be read and written.
- Meetings: an update can change the attendees.

## 0.1.1 - 2026-12-31

- Deals: a pipeline that starts with a lead refuses deals that did not come from one, and a deal enters a pipeline at its first stage.

## 0.1.0 - 2026-12-31

- `companies` are now `organizations`, and every name with company in it follows, such as `organizationId`.
- Every organization has the type `company`.
- Needs `@gimble/core` 0.1.

## 0.0.16 - 2026-12-30

- Changed: the license is now the Apache License 2.0, which includes a patent grant. It was MIT. Versions up to 0.0.15 keep the MIT license.

## 0.0.15 - 2026-12-30

- Breaking: `Dynamics365` replaces the earlier exports, and needs `@gimble/core` 0.0.208 or later.
- Breaking: reports of changes are gone until version 2 of gimble.
- Added: the `limits` option.
- Fixed: the `timeoutMs` option.

## 0.0.14 - 2026-12-29

- Added: `closedAt` of a deal, the moment it was won or lost.

## 0.0.13 - 2026-12-29

- Added: `body` of an email, the text of its HTML.

## 0.0.12 - 2026-12-29

- README: the section "Status" is gone.

## 0.0.11 - 2026-12-29

- The package now needs `@gimble/core`, the new name of `@gimble/server`. Install `@gimble/core` and change your imports to it.

## 0.0.10 - 2026-12-28

- Companies: the domain can be written. It is kept in the website.

## 0.0.9 - 2026-12-28

- Deals report their status.

## 0.0.8 - 2026-12-28

- Contacts and leads are found by their exact full name.

## 0.0.7 - 2026-12-27

- Internal: the live test is removed. Every test runs against mocked answers.

## 0.0.6 - 2026-12-27

- Internal: coverage has a floor of 90 percent of each kind, and the number of tests is no longer recorded.

## 0.0.5 - 2026-12-27

- Fixed: records can be read in an environment with very many columns.

## 0.0.4 - 2026-12-26

- Internal: the live test keeps its connection for later runs.

## 0.0.3 - 2026-12-26

- Internal: the install test installs exactly what the lock file names.

## 0.0.2 - 2026-12-26

- Fixed: the README gives a command for the live tests that works. `npm run test:live` takes no package name anymore.

## 0.0.1 - 2026-12-24

- Added: the Dynamics 365 Sales connector of gimble. It is not yet tested against a real Dynamics 365 Sales environment.
