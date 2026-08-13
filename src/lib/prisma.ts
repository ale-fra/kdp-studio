import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pool?: Pool;
};

// Keep module evaluation build-safe. Runtime queries will surface a clear
// connection error when the deployment has not provided DATABASE_URL.
const connectionString = process.env.DATABASE_URL || 'postgresql://127.0.0.1:5432/kdp_image_studio?schema=kdp_image_studio';

const pool = globalForPrisma.pool ?? new Pool({ connectionString });
const adapter = new PrismaPg(pool);
export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.pool = pool;
  globalForPrisma.prisma = prisma;
}
