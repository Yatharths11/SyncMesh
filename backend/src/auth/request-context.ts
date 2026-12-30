import type { Request } from 'express';
import type { RequestContext } from './sessions.service.js';

export function requestContext(req: Request): RequestContext {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.headers['user-agent'] ?? null,
  };
}
