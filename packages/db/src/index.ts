import { Prisma, PrismaClient, type AgentTaskStatus } from '@prisma/client';

export { Prisma, PrismaClient, type AgentTaskStatus };

export function createPrismaClient(): PrismaClient {
  return new PrismaClient();
}
