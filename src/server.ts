import app from './app';
import { env } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { startScheduler, stopScheduler } from './infrastructure/queue/scheduler';

const port = env.PORT;

const server = app.listen(port, () => {
  console.log(`🚀 PaySplit API running on http://localhost:${port}`);
  console.log(`   Environment: ${env.NODE_ENV}`);
  console.log(`   Health: http://localhost:${port}/health`);
  console.log(`   API Docs: http://localhost:${port}/docs`);
  startScheduler();
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  stopScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
