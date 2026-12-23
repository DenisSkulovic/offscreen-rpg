# Study and try the API

**Type:** guide. **Task:** Find out what the API offers, read one route's exact contract, and call a route. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

[`apps/api/openapi.json`](../../apps/api/openapi.json) describes every route: what it is for, what it takes and answers, each refusal, and whether it needs a session. It is generated from the routes, and a test fails when it differs from them, so it can be trusted instead of reading the controllers. The endpoints of Web's own server are not in it. What it must hold is in the [API requirements](../../apps/api/REQUIREMENTS.md) (API-80 to API-82).

## Prerequisites

- To read it in the terminal: [`jq`](https://jqlang.org/). Nothing needs to run.
- To browse and try it: `pnpm dev` running, and a signed-in browser.

## Steps

**In the browser: browse and try.**

1. Open `/api/docs` under the Web application's address: `http://127.0.0.1:<web-port>/api/docs`, where `<web-port>` is this checkout's Web port. Under that origin the browser sends your session cookie and the origin check passes.
2. Routes on a user's data also need the owner tag: run `GET /api/me`, then enter its `ownerTag` under **Authorize**.
3. Choose a route, **Try it out**, **Execute**. A command you try really runs: a live story spends allowance.

**In the terminal: look up.** Coding agents use this one. The file is over 200 KB, so ask it a question rather than opening it.

Every route, one line each:

```sh
jq -r '.paths | to_entries[] | .key as $p | .value | to_entries[] | "\(.key) \($p)  \(.value.summary)"' apps/api/openapi.json
```

One route's parameters, body, answer and refusals:

```sh
jq '.paths["/api/stories/{storyId}/passages"].get' apps/api/openapi.json
```

A refusal is a reference named after its codes, such as `maximum_changed-start_conflict-web_owner_changed`; the text of each is under `.components.responses`.

**After you change a route,** rewrite the file:

```sh
pnpm --filter @offscreen/api openapi
```

## Result

- The page lists the routes the running API serves, by area, and shows the answer of one you executed. The released API serves no such page.
- The first `jq` command prints one line for each route, the second one JSON object.
- After a change, `git diff apps/api/openapi.json` shows what the change does to the API.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `403` with `invalid_origin` in the page | The page was opened on the API's own port | Open it under the Web address |
| `web_owner_required` | The owner tag is not entered | Step 2 above |
| A story route is missing from the page | Story writing is not set up, so the API does not serve it | [Write stories locally](story-play.md); the file always has every route |
| A unit test says the document differs | A route changed and the file did not | Run the last command and commit the file |
