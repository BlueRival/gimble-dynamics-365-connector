import { connect } from '@gimble/server';
import { dynamics365 as connector } from '@gimble/dynamics-365';

if (typeof connector.configure !== 'function') throw new Error('The connector has no configure function.');
if (typeof connect !== 'function') throw new Error('The core has no connect function.');
console.log('Loaded with import.');
