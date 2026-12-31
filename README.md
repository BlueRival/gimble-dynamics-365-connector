# @gimble/dynamics-365

<img src="https://bluerival.com/oss/gimble/_assets/_mascot/icon_center_300.png" alt="The gimble gibbon" width="180" align="right">

[![Release](https://github.com/BlueRival/gimble-dynamics-365-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/gimble-dynamics-365-connector/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/gimble-dynamics-365-connector/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/gimble-dynamics-365-connector)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_gimble-dynamics-365-connector&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_gimble-dynamics-365-connector)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/gimble-dynamics-365-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/gimble-dynamics-365-connector)
[![Socket Badge](https://badge.socket.dev/npm/package/@gimble/dynamics-365)](https://badge.socket.dev/npm/package/@gimble/dynamics-365)

**The Dynamics 365 Sales connector of [gimble](https://github.com/BlueRival/gimble), which puts one interface in front of many CRM systems.**

[Documentation](https://bluerival.com/oss/gimble/crms#dynamics-365) &middot; [Change log](https://github.com/BlueRival/gimble-dynamics-365-connector/blob/main/CHANGELOG.md)

<br clear="right">

## Setup

You need a Microsoft Entra ID tenant to register your app in, and the role Application Developer or a higher one there. The clouds
for the US government and China are not supported.

### 1. Install

```sh
npm install @gimble/core @gimble/dynamics-365 @gimble/express @gimble/storage-postgres
```

### 2. Register an application

From Microsoft: [Register an application](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app),
[add a redirect URI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri),
[add a client secret](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials) and
[register an app for Dataverse](https://learn.microsoft.com/en-us/power-apps/developer/data-platform/walkthrough-register-app-azure-active-directory).

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), open **Entra ID**, **App registrations**, and select
   **New registration**.
2. Enter a name. Under **Supported account types**, choose **Multiple Entra ID tenants**, so that customers can sign in. Select
   **Register**.
3. Copy the **Application (client) ID** from the overview page.
4. Open **Authentication**, select **Add Redirect URI**, choose **Web**, and enter the `publicUrl` of your transport, then
   `/dynamics-365/return`, such as `https://app.example.com/api/crm/dynamics-365/return`.
5. Open **API permissions**, select **Add a permission**, then the tab **APIs my organization uses**. Search for `Dataverse`,
   choose **Delegated permissions**, select `user_impersonation`, and add it.
6. Open **Certificates & secrets**, **Client secrets**, and select **New client secret**. Copy its **Value** at once: it is
   never shown again.

A client secret lasts at most 24 months. Make a new one and change `clientSecret` before it ends, or every link stops working.

### 3. Options

`new Dynamics365(options)` takes these.

| Option           | Required | What it is                                                                                        |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `clientId`       | yes      | The application (client) id.                                                                      |
| `clientSecret`   | yes      | The value of a client secret, not its id.                                                         |
| `defaultVersion` | no       | The version of Dynamics 365's API for new connections. There is one so far, which is the default. |
| `limits`         | no       | The request limits, in place of the ones under [Request limits](#request-limits).                 |
| `timeoutMs`      | no       | How long one try of a request may take, in milliseconds. The default is 30,000.                   |

### 4. Add it to the core

```js
import { createCore } from '@gimble/core';
import { ExpressTransport } from '@gimble/express';
import { Dynamics365 } from '@gimble/dynamics-365';
import { PostgresStorage } from '@gimble/storage-postgres';

const core = createCore({
  encryptionKey: process.env.GIMBLE_KEY,
  storage: new PostgresStorage({ url: process.env.DATABASE_URL }),
  transport: new ExpressTransport({
    app,
    publicUrl: 'https://app.example.com/api/crm',
    userId: (request) => request.session.userId,
  }),
  connectors: [new Dynamics365({ clientId: '...', clientSecret: '...' })],
});
await core.start();
const dynamics = core.connector('dynamics-365');
```

### 5. Link an account

One sign-in reaches one environment, so ask the person for its address first. Send the person to `url`, and keep `id` with your customer:

```js
const { id, url } = await dynamics.auth.oauth.create({
  userId: request.session.userId,
  successUrl: 'https://app.example.com/crm/linked',
  failureUrl: 'https://app.example.com/crm/not-linked',
  values: { environmentUrl: 'https://example.crm.dynamics.com' },
});
```

An address that is not one of a Dynamics 365 environment starts no sign-in: `create` throws a `UsageError` that says so.

Then read and write:

```js
const crm = await dynamics.connect(id);
const page = await crm.contacts.list({ pageSize: 50 });
```

What each of these does is in the [README of `@gimble/core`](https://github.com/BlueRival/gimble#readme).

### 6. What your customer does

They enter the address that their browser shows when Dynamics 365 Sales is open, sign in with their work account, and approve
the app. In an organization that does not let users approve apps, an admin has to approve it. The link has the rights of the
user who signed in.

Microsoft replaces the refresh token on every refresh, and has no address that revokes one.

## Request limits

The connector paces requests to Microsoft's limits for one user: 6,000 in five minutes, and 50 at a time of the 52
allowed. Microsoft also limits the time that requests take to run. The connector does not pace that; it waits as long as
Microsoft asks and tries again. The option `limits` replaces both limits.

## Objects

- Users: list, get and search by exact email address (active users only), read only. A disabled user is an archived user. Users that stand for an application are left out.
- The `type` of every organization is `company`.
- Organizations (accounts): list, get, create, update, delete, and search by exact name or by domain.
  The domain is that of the website, and a domain that is written becomes the website: Dynamics 365 has one field for
  both.
- Contacts: the same operations, with search by exact email, phone or full name. A last name is required. A contact holds three
  email addresses and one phone number of each kind.
- Leads: the same as contacts, and convert. A disqualified lead is an archived one. Microsoft requires a topic on a lead;
  a new lead gets its organization name as topic, or else its own name, unless `customFields.subject` gives one.
- Deals (opportunities): list, get, create, update, delete, and search by exact name. A deal links to one contact.
  - The lost reason of a deal is the status it was lost with: Canceled or Out-Sold, and any that an administrator added.
    It is written together with a lost stage, or later on a lost deal. Without one a deal is lost as Canceled.
  - The source of a deal is the source of the lead it came from, and can only be read. The user who signs in needs to be
    allowed to read leads.
- Pipelines: list and get, read only. Each business process flow that a deal can be in is one pipeline, with two more
  stages to win and to lose a deal. Deals that are in no flow are in the pipeline `default`.
  Moving a deal to `default` takes it out of its flows.
  A flow that starts with a lead holds only deals that came from a converted lead. No other deal can be put in it.
- The stage of a deal: moving a deal goes through every stage on the way, one request each, as Microsoft requires. A deal
  that is won or lost is opened again when it is moved to an open stage, or ended the other way. Reading deals takes up to three requests more for each
  page, and one more for each flow, and a page holds at most 200 deals.
- The status of a lead can be any that the account has, and brings the lead into the state it belongs to: Lost
  disqualifies the lead, and New opens it again. Qualified marks the lead as converted and makes no contact, organization
  or deal. To make those, convert the lead.
- Tasks, calls and meetings (appointments): list, get, create, update and delete. Each is linked to one organization, contact,
  deal or lead. The contacts on a call or a meeting are also in its links when it is read.
  - A task's due date has a time. A task that is done without a named status gets the status Completed.
  - The length of a call is written in whole minutes. The `outcome` of a call is its status: Open, Made, Canceled or
    Received, and any that an administrator added. A call without an outcome is left open.
  - The attendees of a meeting are contacts, leads, users or organizations. Each one that is written becomes a required
    attendee.
- Notes: list, get, create, update and delete. A note belongs to one record, which cannot change.
- Emails: list, get, create, update and delete. Creating one logs it and never sends it. One that went out gets the status
  Completed, and one that came in Received. Its subject, text and addresses can't change after, and its time, direction,
  owner and record can.
- Every other column, standard or custom, is in `customFields`. A lookup can be written when it points to one kind of
  record that Gimble has.
- Deleted records are not listed, since Microsoft reports them only to a client that keeps a token between calls.
- Settings: the base currency of the organization. A record keeps all its amounts in one currency.

## Not yet checked against a Dynamics 365 Sales environment

These are inferred from the documentation, or are not stated in it, and no call to the CRM has confirmed them:

- The sign-in, and how a connection is kept.
- The name under which a flow that an organization made itself links to the deal.

Home page: https://bluerival.com/oss/gimble/crms#dynamics-365

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/gimble-dynamics-365-connector/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/gimble-dynamics-365-connector/blob/main/NOTICE). Versions up to 0.0.15 keep the MIT license
they were released under.
