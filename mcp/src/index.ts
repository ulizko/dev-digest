#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createApi } from './api.ts';
import { createServer } from './server.ts';

const apiUrl = process.env.DEVDIGEST_API_URL ?? 'http://localhost:3001';
if (!URL.canParse(apiUrl) || !['http:', 'https:'].includes(new URL(apiUrl).protocol)) {
  throw new Error(`DEVDIGEST_API_URL must be an http(s) URL, got "${apiUrl}"`);
}
if (new URL(apiUrl).username || new URL(apiUrl).password) {
  throw new Error('DEVDIGEST_API_URL must not contain credentials');
}

await createServer(createApi(apiUrl)).connect(new StdioServerTransport());
console.error(`devdigest MCP server ready on stdio (API ${apiUrl})`);
