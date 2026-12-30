import { createCore } from '@gimble/core';
import { Dynamics365 } from '@gimble/dynamics-365';

if (new Dynamics365({ clientId: 'client-1', clientSecret: 'secret-1' }).name !== 'dynamics-365')
  throw new Error('The connector has no name.');
if (typeof createCore !== 'function') throw new Error('The core has no createCore function.');
console.log('Loaded with import.');
