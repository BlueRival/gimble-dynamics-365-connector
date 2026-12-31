import { fileURLToPath } from 'node:url';
import {
  type ContractReport,
  contractChecks,
  type Fixtures,
  loadFixtures,
  runConnectorContract,
} from '@gimble/core/testkit';
import { expect, test } from 'vitest';
import { Dynamics365 } from '../../src/index.js';
import { certificatePem, privatePem } from '../unit/rsa.js';

/** Gives the sign-in with a certificate a certificate and a key made for this run. */
function withKey(fixtures: Fixtures): Fixtures {
  return Object.fromEntries(
    Object.entries(fixtures).map(([version, own]) => {
      const { certificate, ...signIn } = own.signIn;
      if (certificate === undefined) return [version, own];
      const values = { ...certificate.values, certificate: certificatePem, privateKey: privatePem };
      return [version, { ...own, signIn: { ...signIn, certificate: { ...certificate, values } } }];
    }),
  );
}

const fixtures = withKey(await loadFixtures(fileURLToPath(new URL('../fixtures', import.meta.url))));
const connector = new Dynamics365({ clientId: 'client-1', clientSecret: 'secret-1' });

// One run of the suite, shared by the tests of its checks. The first test to ask pays for the run.
let ran: Promise<ContractReport> | undefined;
const report = () => (ran ??= runConnectorContract({ connector, fixtures }));

test.each(contractChecks)(
  'the Dynamics 365 Sales connector passes the %s check of the connector contract',
  async (check) => {
    const failed = (await report()).filter((result) => result.check === check && !result.passed);
    expect(failed).toEqual([]);
  },
);
