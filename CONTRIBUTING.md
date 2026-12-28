# Contributing

1. Fork the repository and create a branch.
2. Run `npm test` before and after your change.
3. Add a test for new behaviour: `tests/logic.test.js` for calculations, `tests/api.test.js` for the server.
4. Keep the app free of runtime dependencies unless there is a clear reason, and explain it in the pull request.

## Conventions

- Escape anything a user typed with `esc()` before putting it in HTML.
- Every new record field needs a rule in `server/schema.js`, or the server drops it.
- Every database query on user data must filter by the signed-in user's id.
- Never commit `.env` or anything in `data/`.

Please report security problems privately to the repository owner, not in a public issue.
