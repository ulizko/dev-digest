import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/llm/openrouter.js';
import { StructuredOutputError } from '../src/llm/structured.js';

let reply: unknown;
let server: Server;
let provider: OpenRouterProvider;

beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  provider = new OpenRouterProvider('key', {
    baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    estimateCost: () => 0,
  });
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const completion = (content: string, usage?: object) => ({
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
  usage,
});
const ask = () =>
  provider.completeStructured({
    model: 'm',
    schema: z.object({ ok: z.boolean() }),
    schemaName: 'Ok',
    messages: [{ role: 'user', content: 'q' }],
    maxRetries: 0,
  });

describe('OpenRouterProvider.completeStructured', () => {
  it('throws a typed error for an answer that fails the schema', async () => {
    reply = completion('not json');
    await expect(ask()).rejects.toBeInstanceOf(StructuredOutputError);
  });

  it('throws a plain error when there are no choices', async () => {
    reply = { error: { message: 'overloaded' } };
    const error = await ask().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(StructuredOutputError);
  });

  it('estimates no cost without token counts', async () => {
    reply = completion('{"ok":true}');
    expect((await ask()).costUsd).toBeNull();
    reply = completion('{"ok":true}', { prompt_tokens: 1, completion_tokens: 1 });
    expect((await ask()).costUsd).toBe(0);
  });
});
