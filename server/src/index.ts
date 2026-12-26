import 'dotenv/config'
import { createServer } from './app.js'
import { config } from './config.js'

const app = await createServer()
await app.listen({
  port: config.port,
  host: process.env.HOST ?? '0.0.0.0',
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0))
  })
}
