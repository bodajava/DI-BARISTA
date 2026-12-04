/**
 * Creates the local e2e test database if needed and brings its schema up to date.
 *   node test/e2e-db.mjs      (npm run test:e2e runs it first)
 */
import { execFileSync } from 'child_process';
import { createRequire } from 'module';

const { e2eDatabaseUrl } = createRequire(import.meta.url)('./e2e-env.cjs');
const url = e2eDatabaseUrl();
execFileSync('npx', ['prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url },
});
