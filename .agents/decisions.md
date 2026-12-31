# Decisions about Dynamics 365 Sales

What this connector does where Dynamics 365 Sales leaves a choice, and what is not settled yet. "The contract", "the spec" and section
numbers without a file name mean the documents in https://github.com/BlueRival/gimble/tree/main/.agents.

- Notes: `vendors/dynamics-365.md`.
- API: the Dataverse Web API (OData 4.0), version `v9.2` pinned in one constant. `apiBase` is
  `https://<org>.api.<region>.dynamics.com/api/data/v9.2`. Every request sends `Accept: application/json`,
  `OData-MaxVersion: 4.0` and `OData-Version: 4.0`.
- Sign-in: `oauth`, `clientCredentials` and `certificate`. For `oauth`, Microsoft sends `state` back with the code (its page on the code flow, read on 2026-12-30). The
  page shows `error` and `error_description` for a refusal and does not say whether `state` comes with them. It goes through Microsoft Entra ID (v2.0 endpoints at `login.microsoftonline.com`, authority
  `organizations`), as a confidential client with a client secret. `pkce: true` (S256; Entra recommends it for every
  client). Scopes: `<environment URL>/user_impersonation`, `offline_access`, `openid`. Access tokens last 60 to 90
  minutes. Refresh tokens last 90 days and are replaced on every use.
  There is no revoke endpoint, so `revoke` is absent.
- `clientCredentials` and `certificate` use an app that the customer registered in their own directory, so they need no
  options. Both ask the directory's own token address, with the scope `<environment URL>/.default`, and keep the answers
  in `credentials.attributes`, which core stores encrypted. There is no refresh token: each token is asked for again. The
  directory is its id only, the form Microsoft shows for the audience of the signed token. The certificate is asked for
  whole, because its SHA-256 thumbprint goes in the signed token (`x5t#S256`, PS256), and the key has to belong to it.
  Only RSA keys: the page names no other. A refusal of the token address is `auth_required`, also for a wrong secret,
  since the app is the customer's. What Dataverse answers when the application user is missing is not in its documentation.
  The connector takes 401 and 403 of `WhoAmI` to mean that.
- Environment: one access token reaches one environment, and the scope must name it before sign-in. It is the
  question `environmentUrl` of the sign-in. The connector accepts only
  `https://<org>.crm<N>.dynamics.com` (with `<N>` empty or a number) and derives the API host from it. Finding a user's
  environments through the Global Discovery Service comes later: the scope it needs and whether one refresh token
  serves several environments are unsettled.
- One organization per sign-in. `tenant.tenantId` is the organization id from `WhoAmI`. `credentials.attributes` holds
  `environmentUrl`, from which the API address is made.
- allowedHosts: `login.microsoftonline.com` and `*.dynamics.com`. Sovereign clouds (US government, China, the
  `microsoftdynamics.*` hosts) are not in version 1.
- Objects:
  - user: `systemusers`, read only. `isdisabled` sets `active`. Application users (`applicationid` set) are left out.
  - organization: `type` is always `company`, the one kind this connector gives. `accounts`. `domain` is read from `websiteurl` and written to it by core's `domainToWebsite`. contact: `contacts`; `organizationId` from `parentcustomerid` when it points to an account, and
    written with `parentcustomerid_account@odata.bind`.
  - lead: `leads`. `converted` is true when `statecode` is Qualified; the contact, organization and deal ids come from
    `parentcontactid`, `parentaccountid` and `qualifyingopportunityid`. A disqualified lead is archived. The required
    `subject` of a new lead is its organization name, else its own name, unless `customFields` gives it. `leadStatus` is
    `statuscode`, sent with its state as for a call. A new lead takes an open status only, so one with another is made
    first and changed after. Qualified set this way is `204` and makes no contact, account or opportunity (seen in a
    trial environment, 2026-12-31).
  - lead convert: declared, the `QualifyLead` action (`CreateAccount`, `CreateContact`, `CreateOpportunity` from
    `create` and `deal`). An `existing` contact or organization is first set on the lead. The name, stage, close date and
    owner of the deal, and the owner of the new contact and organization, are written after the action, with `partial` on
    failure.
  - deal: `opportunities`. `status` is always `active`: `statecode` is Open, Won or Lost, which is the `outcome`. `amount` is `estimatedvalue` in the record's currency; `closeDate` is
    `estimatedclosedate`; `organizationId` is `parentaccountid`; `contactIds` is `[parentcontactid]`. `outcome` from
    `statecode` (Open, Won, Lost). `closedAt` is `createdon` of the completed `opportunityclose` of the deal, which the
    vendor makes when a deal is closed and cancels when it is opened again
    (https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/opportunityclose). `actualclosedate` and
    `actualend` are dates without a time in the reference; in a trial environment `actualend` had a time. This costs one
    more request for each page with closed deals.
    `lostReason` is `statuscode` of a lost deal. `LoseOpportunity` takes it as `Status`, and a `PATCH` of `statuscode`
    alone changes it on a deal that is lost (seen in a trial environment, 2026-12-31). Its options are the statuses
    whose `State` is 2, in a field of their own, `statuscode.lost`, since `statuscode` also has the statuses of open and
    won deals and stays a custom field that is read. `source` is `leadsourcecode` of the lead in `originatingleadid`,
    read with `$expand`, since the opportunity has no source of its own. Its options are those of the lead, in the field
    `originatingleadid.leadsourcecode`, which costs one request more when the fields are read. A key with a dot is no
    column, and is never sent to the vendor.
  - pipeline: each business process flow on opportunities, or on leads with stages for opportunities, is one pipeline;
    one that is not in use is archived. Its process stages are the stages, by `stagecategory` (the docs state no
    order). Each pipeline also gets the synthetic stages `won:<processId>` and `lost:<processId>`. The pipeline `default`
    (`open`, `won:default`, `lost:default`) holds the deals in no flow. The default pipeline is the active opportunity
    flow with the lowest `processorder`. Stages have no probability (`closeprobability` belongs to the deal).
  - deal stage: read from the table of each flow, whose row for the deal holds `activestageid`; a running row counts
    before a finished one, then the one changed last. This costs three requests for each page of deals and one more for
    each flow, so a page holds at most 200 deals. A move goes through `RetrieveActivePath` and one `PATCH` of that row
    for each stage. A won stage calls `WinOpportunity`, a lost stage `LoseOpportunity` with the default lost status
    (Canceled), each with an `opportunityclose` record. A move of a won or lost deal to an
    open stage first moves its row, which the vendor allows while the deal is closed, and then opens the deal again with
    `statecode` 0 and `statuscode` 1. So a stage that is refused leaves the deal closed. A deal that ends the other way
    is opened first. The vendor cancels the `opportunityclose` of the earlier end (all seen in a trial environment,
    2026-12-31).
  - pipeline `default`: a move to it, or a create in it, deletes the rows of the deal at stages for deals
    (https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code, "Delete a business process
    flow table row"). A create needs it too, since the vendor puts a new deal in a flow by itself (seen in a trial
    environment, 2026-12-31). A row at a stage of the lead stays, since the deal is not in that pipeline yet.
  - pipelines that start with a lead: each row of such a flow needs its lead (`400`, `0x80040216`), and a deal created
    with its `processid` is in no flow, though the vendor answers `204` (both seen in a trial environment, 2026-12-31).
    So a deal gets into one only by converting a lead; a create or a move that names one is `validation_failed`.
  - task: `tasks`. call: `phonecalls`. meeting: `appointments`. email: `emails`;
    `body` is the text of `description`, which holds HTML. A new email is a draft with addresses that need no record
    (`addressused`), then completed with `partial` on failure: status Received (4) for one that came in, else Completed
    (2). Not Sent (3), since the vendor then sets `senton` to the moment of the write, and `senton` can't be written. So
    `at` is `senton`, else `actualend`, which is what is written, else `createdon`. Once completed, a change of the
    subject, the description or the people is refused (`405`, `0x8004023b`), so they are create only; the time, the
    direction, the owner and the record can change. None of this sends the email. All seen in a trial environment,
    2026-12-31. note:
    `annotations`, linked by `objectid`; attachment content is not read in version 1 (files come later).
  - activity links: one record, through `regardingobjectid_<table>_<activity>`. For calls and meetings, the contact
    parties also fill the contact links on reading.
  - task: `due` is an instant (`scheduledend`). A state cannot be set on create, so a task that starts done is created
    and then closed, with `partial` on failure. A `taskStatus` is sent with its state, as for a call, and has to fit
    `done`: only a completed task is done. call: created open, since the vendor refuses any other state on
    create, then brought to its `outcome`, which is `statuscode`. The vendor wants the state of a status beside it
    (`400`, `0x80048408`), so a write of an outcome first reads the state from the options of the column, which costs one
    request and also covers the statuses an administrator added. A call that has ended can still be changed. `at` is
    `scheduledstart`, else `actualstart`. meeting: attendees are records, all written as required ones; an update with
    attendees replaces them and keeps the organizer. All seen in a trial environment, 2026-12-31.
- Sync: `list` filters `modifiedon` at or after `modifiedSince`, ordered by `modifiedon` and the primary key, with
  `Prefer: odata.maxpagesize` (at most 5,000). Pages follow `@odata.nextLink` unchanged; the cursor holds it.
  `modifiedSince: reliable` (inferred: a plain filter on a system column; the docs give no sync recipe).
- Deletes: not declared in version 1. The vendor reports deletes only through change tracking, which works from a
  delta token, not from a time, and only on tables where an admin turned it on. A token-based delete feed is a
  contract change for later (roadmap). Merged accounts, contacts and leads are deactivated with `masterid` set, so
  they arrive through `list` as updates; `masterid` goes into `customFields`.
- Search: `$filter` equality on `emailaddress1`, `emailaddress2` and `emailaddress3`; on `telephone1`, `telephone2` and
  `mobilephone`; on `fullname` of contacts and leads, from which only the exact name is kept, because the filter ignores
  case (the vendor's page on filters has an example with `fullname`); on `name` of organizations and deals; on `internalemailaddress` of users; and `contains` on `websiteurl`, from which
  only organizations of exactly the domain are kept. `searchConsistency: immediate` (inferred: the filter reads the record store).
- Concurrency: `optimisticConcurrency: true`. `version` is the record's `@odata.etag`; `expectedVersion` is sent as
  `If-Match`, and `412` with `ConcurrencyVersionMismatch` is `conflict`. Clearing a field sends `null`.
- Duplicates: the vendor suppresses duplicate detection on API writes by default. The connector keeps that default,
  so the vendor never returns `duplicate` unless a later option turns detection on.
- Custom fields: `EntityDefinitions(LogicalName=...)/Attributes`, custom ones where `IsCustomAttribute` is true. The
  key is the column's logical name (it carries the publisher prefix, for example `new_`). Type mapping: `String`
  text (email, phone or url when `FormatName` says so); `Memo` textarea; `Integer`, `BigInt`, `Decimal`,
  `Double` number; `Money` money; `Boolean` boolean; `DateTime` date when its behavior is date only, otherwise
  datetime; `Picklist` enum and `MultiSelectPicklist` multi_enum, with the option's integer value as the key;
  `Lookup` and `Customer` reference, or user when a lookup points only to users; `Owner` user; `Status` enum; every
  other type unsupported. A lookup with several tables, or a table outside the unified model, is read only. Lookups are written with the
  navigation property named in the relationship metadata.
- Money: every record carries `transactioncurrencyid`; a read expands its `isocurrencycode`. Writes with a currency set `transactioncurrencyid` from that
  table; an unknown code is `validation_failed`.
- Limits: the vendor counts per user and per web server, over a 5-minute sliding window: 6,000 requests, 20 minutes
  of execution time, and 52 at once. Defaults: `rate` 6,000 per 300 seconds per grant and `concurrency` 50 per grant
  (one grant is one user). Execution time is not counted; its `429` is handled like any other. The 24-hour
  entitlement (40,000 requests per licensed user) is not enforced by the vendor today, so there is no `daily_quota`
  rule; a note says so.
- Errors: `{ error: { code, message } }` with a hex code. `400` is `validation_failed`, `401` is `auth_required`
  after one refresh, `403` is `permission_denied`, `404` is `not_found`, `405` is `rejected`, `412` is
  `conflict` (or `duplicate` with `DuplicateRecord`), `413` is `validation_failed`, `429` is `rate_limited` with
  `Retry-After` in seconds, `503` is `unavailable`. The code `0x80040333` is `duplicate` with any status.
- Many columns: an address has at most 32,768 characters. When the names of the columns take more than 28,000, a list and
  a get send no `$select`, and the answer then holds every column (stated in the docs, not seen against an environment).
- Unsettled: the Global Discovery Service scope; whether a test environment with the Sales tables is still free
  (unmanaged developer environments are suspended from 2026-12-15); whether `websiteurl` (format Url) takes a bare domain
  such as `example.com`, which the reference does not say; the link column of a flow an organization made.
- Settled in a trial environment, 2026-12-31: `QualifyLead` answers with the records it made, and the lead then names its
  contact, organization and deal; activities link to every table as `regardingobjectid_<table>_<activity>` and notes as
  `objectid_<table>`; `RetrieveActivePath` answers in the order of the stages, which is that of `stagecategory`; the
  vendor's flows link to the deal as `opportunityid` when read; an all-day appointment keeps midnight UTC; every filled
  lookup has `lookuplogicalname`; a duplicate is `412` with `0x80040333`; closed deals, calls and tasks can be changed.

- Webhooks are for version 2 of gimble (https://github.com/BlueRival/gimble/issues/80). The connector read them until
  0.0.14, whose `src/changes.ts` holds the working code. How it worked: one service endpoint of the kind webhook for each watch and one asynchronous step for each
  table and message (`Create`, `Update`, `Delete`; a user has no delete). The secret of the watch is the webhook key,
  which comes back as `code` in the address. A step needs the id of its message and message filter, so `start` reads those
  first. Deleting the endpoint deletes its steps. Pipelines have no changes, and a merge arrives as an update.
- Unsettled for webhooks: whether the address keeps its own query next to `code`; which other columns a service endpoint
  and a step need; whether a filter on `primaryobjecttypecode` takes the logical name; which security role may register
  them (Microsoft's pages for the two tables do not say); whether moving a deal in its flow sends an update of the deal.
