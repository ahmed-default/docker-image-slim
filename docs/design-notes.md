# Design notes

- Notes live in memory. The point of this repo is the image, not storage, so a
  database would only add noise.
- `src/app.js` exports a factory so tests can build a fresh app per test.
- `src/server.js` is the only file that opens a port, and it shuts down on
  SIGTERM so a container stop is clean.

Things deliberately kept out of the image: the tests, the docs, the CI
workflow and the README. See `.dockerignore`.
