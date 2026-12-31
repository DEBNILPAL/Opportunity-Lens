'use strict';

// Vercel Serverless Function entrypoint for Opportunity Lens
// Exports the configured Express app without starting a blocking listener.
const app = require('../server');

module.exports = app;
