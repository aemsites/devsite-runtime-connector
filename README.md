# devsite-runtime-connector
Runtime function to convert the developer website documentation content from custom MDX to Franklin HTML.

### Install
```sh
npm i
```

### Test
```sh
npm test
```

### Develop
```sh
npm run dev
```

### Deploy
```sh
npm run deploy
```

> Note: deploying requires the env vars `AIO_RUNTIME_NAMESPACE` and `AIO_RUNTIME_AUTH` - they can be set in a `.env` file

> After deploying, check that `npx aio rt action list md2markup` shows a new version and date. If it doesn't, rerun with `npm run deploy -- --force-deploy`: aio marks the action as deployed before uploading it, so a plain rerun can skip it.

#### Stage CI
On a push to `stage`, `.github/workflows/deploy-stage.yml` runs the tests and, only
if they pass, deploys to **Devsite Project / Stage** (`53444-devsiteapp-stage`).
It replaces the existing action at:

`https://53444-devsiteapp-stage.adobeioruntime.net/api/v1/web/default/devsiteruntimeconnector`

The deploy job uses the GitHub `stage` environment, which allows only the `stage`
branch. It uses these repository secrets from the Stage workspace:
- `DEVSITE_STAGE_RUNTIME_AUTH`
- `DEVSITE_STAGE_CLIENT_ID`
- `DEVSITE_STAGE_CLIENT_SECRET`

The OAuth Server-to-Server credential must have the I/O Management API. The existing
Stage technical-account ID and email secrets are not needed for this token exchange.
Repository secrets are not branch-restricted.

The Stage runner prepares `app.config.yaml` from `.github/deploy-app.config.yaml`,
embedding the Git commit in its annotation. It clears local deployment history and
deploys only `default/devsiteruntimeconnector`, without deleting other actions,
publishing extensions, or changing log forwarding. Verification compares the deployed
ZIP with the built ZIP and checks its commit annotation, then requests the FAQ with
`Authorization: main` to select the Stage paths map and the content repository's
`main` branch.

Stage pushes do not deploy Production.

#### Production CI
After verifying a change on `stage`, promote it through a PR to `main`.
On a push to `main`, `.github/workflows/deploy.yml` runs tests and deploys directly
to **Devsite Project / Production** (`53444-devsiteapp`). The deploy job uses the
GitHub `production` environment, which allows only the `main` branch and has no
manual approval gate.
The existing action is:

`https://53444-devsiteapp.adobeioruntime.net/api/v1/web/default/devsiteruntimeconnector`

Before promoting this workflow to `main`, configure these secrets on the GitHub
`production` environment using the **Production** workspace credentials, not
Stage or the legacy project:
- `DEVSITE_PROD_RUNTIME_AUTH`
- `DEVSITE_PROD_CLIENT_ID`
- `DEVSITE_PROD_CLIENT_SECRET`

The OAuth Server-to-Server credential needs the I/O Management API. Do not add
these as repository secrets. The workflow never falls back to the legacy
`AIO_RUNTIME_*` secrets.

#### Deployment variables
Non-secret Devsite Project settings are GitHub Actions variables, not workflow code.
Set all of them on each of the `stage` and `production` environments, not as
repository variables:
- `DEVSITE_PROJECT_ID`, `DEVSITE_PROJECT_NAME`
- `DEVSITE_ORG_ID`, `DEVSITE_IMS_ORG_ID`
- `DEVSITE_RUNTIME_NAMESPACE`
- `DEVSITE_WORKSPACE_ID`
- `DEVSITE_WORKSPACE_NAME` (`Stage` or `Production`)

Before deploying, `.github/scripts/check-config.js` fails if a variable or secret is
missing, an ID is not numeric, or the workspace name does not match the branch.
`.github/scripts/deploy-targets.js` keeps the only fixed values: `stage` may deploy
only to `53444-devsiteapp-stage` and `main` only to `53444-devsiteapp`.

Both workflows use the same manifest preparation, OAuth and verification scripts.
Production clears local deployment history, deploys only
`default/devsiteruntimeconnector`, verifies the uploaded ZIP and commit annotation,
and smoke-tests the FAQ **without** an Authorization header to exercise Production
content routing. Other Runtime actions are not deleted.

Semantic-release is not used. The connector is not published as a package, and
each deployment is identified by the `devsite-git-sha` annotation on the Runtime
action. `CHANGELOG.md` and the `package.json` version are kept for history only.

Deploying the new action does not switch the `adp-devsite` EDS overlay or regenerate
stored content. After the first verified Production CI deployment, switch that
overlay separately and re-preview/publish affected pages. Keep the legacy
`md2markup/main` action running for consumers that still use it. The default local
`app.config.yaml` and old `AIO_RUNTIME_*` secrets remain unchanged; `npm run deploy`
is still the legacy manual path, not this new CI deployment.

### Notes
- `.plain.html` shows what `devsite-runtime-connector` + AEM sends to [`adp-devsite`](https://github.com/AdobeDocs/adp-devsite).
- Content must be redeployed for the latest `devsite-runtime-connector` changes to take effect, because EDS stores the HTML generated at deploy time and serves that copy. A normal content deploy only regenerates changed files, so use "Force deploy all files" to regenerate a whole repo.
- After a Stage connector deploy, run `dev-docs-reference`'s [Staging workflow](https://github.com/AdobeDocs/dev-docs-reference/actions/workflows/stage.yml) with "Force deploy all files", then check [the stage site](https://developer-stage.adobe.com/dev-docs-reference/). The connector workflow does not re-preview or publish EDS content.
- Private sites (`AdobeDocsPrivate`) don't use the Runtime action: every private deploy runs the connector from `main` and rebuilds all pages, so merges reach them on their next deploy. Test link or asset changes on a private repo's stage deploy too.
- For a later Stage regression, revert the connector change on `stage` with the Stage workflow still present, then re-preview affected content. The first Stage deployment replaces a pre-existing artifact that was not built from `stage`; restoring it requires its saved Runtime action artifact and configuration. Reverting the workflow commit alone does not restore that action.
- For a later Production regression, revert the connector change through a PR to `main`, let Production CI deploy and verify the reverted code, then re-preview/publish affected content. The first CI deployment overwrites a manually copied action; preserve its artifact and configuration before that rollout.
- For the existing manual deploy path, revert the commit, run `npm run deploy` again from an up-to-date `main`, and force-redeploy `dev-docs-reference` plus any repo deployed in between.
- Redocly API blocks include the complete fetched YAML/JSON OpenAPI document as escaped text in an extra block row (`<pre><code>`), so it survives EDS conversion and appears in `.plain.html`. EDS drops `<noscript>`, classes and scripts, and trims trailing spaces at line ends. The `adp-devsite` Redocly block removes this row before rendering. `$ref` values remain as written; external referenced files are not expanded. The connector fetches specs from `raw.githubusercontent.com` and `api.redocly.com`; private specs use `DEVSITE_CONNECTOR_PUBLIC_ORIGIN`. Fetching is limited to 15 seconds and 20 documents per page. EDS rejects source HTML over 1 MB, so the page HTML is kept under 900,000 bytes: larger documents are not embedded, and if the page is still too big, the largest specs are dropped first. Failed, unsupported or dropped specs leave the interactive block loading from `data-src` as before.

### TODO
- better test assertions for whitespace differences
