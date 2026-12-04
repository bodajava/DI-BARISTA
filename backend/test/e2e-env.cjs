/**
 * Where the e2e tests keep their data: the local DATABASE_URL from .env with "_test" added to
 * the database name (or E2E_DATABASE_URL). Anything not on this computer is refused, so a test
 * can never touch the live database. Jest loads this file first (setupFiles) and the tests then
 * use DATABASE_URL as usual.
 */
const { existsSync, readFileSync } = require('fs');
const { join } = require('path');

function e2eDatabaseUrl() {
  let url = process.env.E2E_DATABASE_URL;
  if (!url) {
    const file = join(__dirname, '..', '.env');
    const env = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const base = (env.match(/^DATABASE_URL=(.+)$/m) || [])[1];
    if (!base) throw new Error('No DATABASE_URL in backend/.env and no E2E_DATABASE_URL');
    const u = new URL(base.trim().replace(/^["']|["']$/g, ''));
    u.pathname = `${u.pathname.replace(/\/+$/, '').replace(/_test$/, '')}_test`;
    url = u.toString();
  }
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`The e2e tests only run against a database on this computer, not ${host}`);
  }
  return url;
}

module.exports = { e2eDatabaseUrl };

if (process.env.JEST_WORKER_ID !== undefined) {
  const url = e2eDatabaseUrl();
  process.env.DATABASE_URL = url;
  process.env.DIRECT_DATABASE_URL = url;
}
