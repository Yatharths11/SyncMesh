/** General-purpose command connection (GET/SET/INCR/PUBLISH). */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
/**
 * Dedicated connection for SUBSCRIBE. A Redis connection in subscriber mode
 * can't issue normal commands, so pub/sub always needs its own socket.
 */
export const REDIS_SUBSCRIBER = Symbol('REDIS_SUBSCRIBER');
