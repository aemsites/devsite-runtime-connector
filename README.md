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

The workflow uses these repository secrets from the Stage workspace:
- `DEVSITE_STAGE_RUNTIME_AUTH`
- `DEVSITE_STAGE_CLIENT_ID`
- `DEVSITE_STAGE_CLIENT_SECRET`

The OAuth Server-to-Server credential must have the I/O Management API. Non-secret
project and workspace identifiers are fixed in the workflow; no GitHub environment
or repository variables are required. The existing Stage technical-account ID and
email secrets are not needed for this token exchange. Repository secrets are not
branch-restricted.

Only the Stage runner prepares `app.config.yaml` from `.github/stage-app.config.yaml`,
embedding the Git commit in its annotation. It clears local deployment history and
deploys only `default/devsiteruntimeconnector`, without deleting other actions,
publishing extensions, or changing log forwarding. Verification compares the deployed
ZIP with the built ZIP and checks its commit annotation, then requests the FAQ with
`Authorization: main` to select the Stage paths map and the content repository's
`main` branch.

The default `app.config.yaml`, `main` release workflow and existing `AIO_RUNTIME_*`
secrets are unchanged. Stage pushes do not run semantic-release or deploy Production.
Promotion to `main` is separate: the existing release process can still deploy there.

### Notes
- `.plain.html` shows what `devsite-runtime-connector` + AEM sends to [`adp-devsite`](https://github.com/AdobeDocs/adp-devsite).
- Content must be redeployed for the latest `devsite-runtime-connector` changes to take effect, because EDS stores the HTML generated at deploy time and serves that copy. A normal content deploy only regenerates changed files, so use "Force deploy all files" to regenerate a whole repo.
- After a Stage connector deploy, run `dev-docs-reference`'s [Staging workflow](https://github.com/AdobeDocs/dev-docs-reference/actions/workflows/stage.yml) with "Force deploy all files", then check [the stage site](https://developer-stage.adobe.com/dev-docs-reference/). The connector workflow does not re-preview or publish EDS content.
- Private sites (`AdobeDocsPrivate`) don't use the Runtime action: every private deploy runs the connector from `main` and rebuilds all pages, so merges reach them on their next deploy. Test link or asset changes on a private repo's stage deploy too.
- Redocly API blocks include the complete fetched YAML/JSON OpenAPI document as escaped text in a `<noscript>` code block. `$ref` values remain as written; external referenced files are not expanded. The connector fetches specs from `raw.githubusercontent.com` and `api.redocly.com`; private specs use `DEVSITE_CONNECTOR_PUBLIC_ORIGIN`. Fetching is limited to 15 seconds and 20 documents per page, with a 2 MiB limit per document. Failed or unsupported fetches leave the interactive block unchanged.
- For a later Stage regression, revert the connector change on `stage` with the Stage workflow still present, then re-preview affected content. The first Stage deployment replaces a pre-existing artifact that was not built from `stage`; restoring it requires its saved Runtime action artifact and configuration. Reverting the workflow commit alone does not restore that action.
- For the existing manual deploy path, revert the commit, run `npm run deploy` again from an up-to-date `main`, and force-redeploy `dev-docs-reference` plus any repo deployed in between.

### TODO
- better test assertions for whitespace differences
