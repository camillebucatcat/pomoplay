import { resolve } from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { config } from './config.js'
import { registerAuthRoutes } from './auth.js'
import { initializeDatabase, pool } from './database.js'
import { PushDispatcher, registerPushRoutes } from './push.js'

export async function createServer() {
  const app = Fastify({
    logger: true,
    bodyLimit: 16 * 1024,
    trustProxy: config.trustedProxy?.length ? config.trustedProxy : false,
  })

  await initializeDatabase()
  registerAuthRoutes(app, pool)
  registerPushRoutes(app, pool)

  const dispatcher = new PushDispatcher(pool, app.log)
  dispatcher.start()
  app.addHook('onClose', async () => {
    dispatcher.stop()
    await pool.end()
  })

  if (config.isProduction) {
    await app.register(fastifyStatic, {
      root: resolve(process.cwd(), 'dist-web'),
      prefix: '/',
      index: false,
      wildcard: false,
      setHeaders: (reply, filepath) => {
        if (filepath.endsWith('/service-worker.js')) {
          reply.header('Cache-Control', 'no-cache, no-store, must-revalidate')
          reply.header('Service-Worker-Allowed', '/')
        }
      },
    })
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API route not found.' })
      }
      return reply.type('text/html').sendFile('index.html')
    })
  }

  return app
}
