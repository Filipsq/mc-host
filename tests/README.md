# Tests

`npm test` runs the site's own code from `src/` with Node's test runner. The tests of the Help chat and the players' chat need an empty Postgres database whose name ends in `test` (they delete every user in it), and are skipped without one:

```
docker run -d --name mc-test -p 5433:5432 -e POSTGRES_PASSWORD=test -e POSTGRES_DB=mc_test postgres:16
TEST_DATABASE_URL=postgresql://postgres:test@localhost:5433/mc_test npm test
```

- `support.test.mjs` applies the migrations and starts them. They see no other settings than theirs, so nothing real gets an email or a question.
- `support/cases.ts` is the Help chat's tests, `support/lobby.ts` the players' chat's, `support/mail.ts` those of the daily email limit.
- `support/setup.mjs` lets Node load `src/` without Next: the `@/` paths, and stand-ins for `server-only` and `next/server`.
- `support/chat.ts` has people who write and look, a clock that moves only when told to, and stand-ins for the mail service and OpenBot.
