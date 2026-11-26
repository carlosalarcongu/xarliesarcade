# Repository Guidelines

## Project Structure

The arcade server is in `server.js`; game-specific Socket.IO logic lives in `games/`. EJS pages and shared partials are in `views/`, with game pages under `views/games/`. Browser JavaScript, CSS, fonts, images, and downloadable assets are in `public/`. The standalone Mus interface is a Vue 3 app in `mus-frontend/`, with components and utilities in `mus-frontend/src/` and its Vite public assets in `mus-frontend/public/`. Persistent local data includes `announcements.json` and the SQLite database created by the server.

## Build, Test, and Development

- `npm install` installs the server dependencies.
- `npm start` runs the Express and Socket.IO server (`node server.js`). Configure environment-specific values in a local `.env` file when needed.
- `npm test` runs the complete automated Node suite; `npm run test:contracts` runs the legacy module registration/payload contract suite.
- `npm run test:game -- <key>` runs focused suites for a game, for example `npm run test:game -- trivial` or `npm run test:game -- isoItilChallenge`.
- `npm run load:iso-smoke` runs the isolated ISO engine smoke benchmark; it does not open network sockets.
- `cd mus-frontend && npm install` installs frontend dependencies.
- `cd mus-frontend && npm run dev` starts the Vite development server.
- `cd mus-frontend && npm run build` builds the frontend; `npm run preview` serves that build locally.

Tests use Node's built-in `node:test` runner. Add deterministic tests for changed game behavior, and redirect DB-backed tests to disposable temporary databases. `npm test` does not replace browser testing; don't claim visual verification without running the UI in a browser.

## Coding Style and Naming

Follow the surrounding file's style: server-side JavaScript uses CommonJS, semicolons, and generally four-space indentation; the Vue frontend uses ES modules and Vue single-file components. Use descriptive camelCase for JavaScript variables and functions, PascalCase for Vue component filenames (for example, `MusMatchLog.vue`), and lowercase game module filenames (for example, `games/tierlist.js`). Keep game logic in its corresponding `games/` module and shared presentation in existing partials where practical.

## Testing Guidelines

The project uses Node.js built-in `node:test`.

- `npm test` executes the complete automated test suite.
- `npm run test:contracts` validates module registration and payload contracts.
- `npm run test:game -- <key>` executes game-specific tests.
- `npm run load:iso-smoke` benchmarks the isolated ISO engine.

Testing requirements:

- Every game must have dedicated automated tests.
- Shared infrastructure changes must trigger regression tests.
- Socket.IO behavior must be tested, including concurrent players.
- Database tests must use disposable temporary databases.
- Frontend changes must pass the Mus production build when applicable.
- Browser-level visual verification must be reported separately.

Never claim browser testing, load testing or complete coverage
unless those checks have actually been performed.

## Commits and Pull Requests

Recent history uses short, informal Spanish descriptions and occasional merge commits; keep commit subjects concise and specific to the change. A pull request should explain the user-visible behavior and affected game or module, link a related issue when available, and include screenshots for visual changes. Mention any manual checks performed and configuration or data-file changes reviewers should know about.

## Configuration and Data

Keep secrets and machine-specific settings out of tracked files; use `.env` locally. Treat JSON files and the SQLite database as persistent application data, and avoid overwriting user data during development or migrations.
