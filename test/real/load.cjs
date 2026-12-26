const { connect } = require('@gimble/server');
const { dynamics365: connector } = require('@gimble/dynamics-365');

if (typeof connector.configure !== 'function') throw new Error('The connector has no configure function.');
if (typeof connect !== 'function') throw new Error('The core has no connect function.');
console.log('Loaded with require.');
