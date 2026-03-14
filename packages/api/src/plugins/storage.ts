/**
 * Fastify Storage Plugin
 *
 * Registers StorageService on the Fastify instance based on environment config.
 * Available as `app.storage` after registration.
 */

import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import type { StorageService } from '../storage/index.js';
import { createStorageService } from '../storage/index.js';
import type { Env } from '../config/env.js';

export interface StoragePluginOptions {
  env: Env;
}

declare module 'fastify' {
  interface FastifyInstance {
    storage: StorageService;
  }
}

const storagePlugin: FastifyPluginAsync<StoragePluginOptions> = async (fastify, options) => {
  const storage = createStorageService(options.env);

  await storage.init();

  fastify.decorate('storage', storage);

  fastify.log.info(`Storage provider: ${options.env.STORAGE_PROVIDER}`);
};

export default fp(storagePlugin, {
  name: 'storage',
});
