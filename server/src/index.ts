import { buildApp } from './app.ts';
import { loadConfig, loadEnvFile } from './config.ts';

loadEnvFile();

const config = loadConfig();
const app = await buildApp(config);

const configured = (['gemini', 'openai', 'xai', 'mock'] as const).filter((id) => config.keys[id]);
if (configured.length === 0) {
  app.log.warn(
    'No provider API keys found. Set GEMINI_API_KEY, OPENAI_API_KEY or XAI_API_KEY in .env, or MOCK_IMAGES=1 to try the app offline — nothing can be generated until then.',
  );
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(`pages are saved to ${config.dataDir}`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
