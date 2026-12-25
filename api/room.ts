import { metric } from '@vercel/functions';
import { createRoomRequestHandlers, createVercelRoomStore } from './_lib/roomStore.js';

const handlers = createRoomRequestHandlers(createVercelRoomStore());

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const result = await handlers.handleGet(request);
  metric('room.request', 1, { action: result.action, outcome: result.outcome });
  metric('room.duration_ms', Math.round(performance.now() - startedAt), {
    action: result.action,
    outcome: result.outcome,
  });
  return result.response;
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const result = await handlers.handlePost(request);
  metric('room.request', 1, { action: result.action, outcome: result.outcome });
  metric('room.duration_ms', Math.round(performance.now() - startedAt), {
    action: result.action,
    outcome: result.outcome,
  });
  return result.response;
}
