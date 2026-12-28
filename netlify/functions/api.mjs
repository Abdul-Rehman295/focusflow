import { getDatabase } from '@netlify/database';
import { createApi } from '../../server/app.js';

let api;

function setup() {
  const { pool } = getDatabase();
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message));
  return createApi({ pool, allowSignup: Netlify.env.get('ALLOW_SIGNUP') !== 'false' });
}

export default (request, context) => {
  api ??= setup();
  return api(request, { ip: context.ip });
};

export const config = { path: '/api/*' };
