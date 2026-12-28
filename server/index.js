import { createApp } from './app.js';

const {
  PORT = '3000', HOST = '127.0.0.1', DATABASE_PATH = './data/focusflow.db',
  NODE_ENV, TRUST_PROXY, ALLOW_SIGNUP,
} = process.env;

const app = createApp({
  databasePath: DATABASE_PATH,
  secureCookies: NODE_ENV === 'production',
  trustProxy: TRUST_PROXY === 'true',
  allowSignup: ALLOW_SIGNUP !== 'false',
});

app.listen(Number(PORT), HOST, () => console.log(`FocusFlow is running at http://${HOST}:${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    app.closeAllConnections();
    app.close(() => process.exit(0));
  });
}
