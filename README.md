# LifeTech

[LifeTech.fyi](https://lifetech.fyi/) is the public landing page for Baltimore’s
LifeTech community. The LifeTech organization, event listings, newsletter
signup, and member sign-in live on [OrgPortal](https://orgportal.cc/orgs/lifetech).
[Baltimore MedTech](https://medtech.social/) hosts the medical datasets, clinical
taxonomy, strategy analysis, and medical event filtering.

```sh
npm ci
npm run build:lifetech
npm run dev:worker -- --env lifetech
```

For the Baltimore MedTech site, use `npm run build` or `npm run dev`.

For the Docker local stack, `python run.py` defaults to `start`. The full stack
requires the sibling PIdP checkout's `pidp_editme.py` configuration. To run only
the MedTech site and Selenium harness:

```sh
python run.py start --medtech-only
```

Select the local build and browser-test brand with `--site-brand medtech` (default)
or `--site-brand lifetech`. The launcher uses the matching build directory and runs
both regression and click-through checks with `python run.py test`. Local display
regressions use synthetic GIS and regional-event fixtures; pass `--public-data live`
to require the external public feeds. Portal, identity, tenant, and account requests
always use their real interfaces. Fixtures never enter the site build.

Local portal branding comes from OrgPortal's domain registry. The selected brand's
registered hostname is the default. Override it with `--tenant-host`,
`PORTAL_TENANT_HOST`, or a single line in
`.local/tenant-host` (kept outside Git). The launcher forwards it for the
portal tenant lookup and the public photo-carousel read; OrgPortal remains
responsible for branding and permissions. Authenticated API requests retain their
original account and host context.

## Link Inventory

The repository intentionally does not generate an exhaustive click-through
hierarchy. Static pages, in-page anchors, runtime-populated dataset links,
portal handoffs, and map share URLs do not form a useful complete tree.

Use the bounded link inventory check instead:

```sh
npm run test:links
npm run build:links
node scripts/validate-link-inventory.mjs --json
```

For a running local LifeTech preview, audit rendered pages and their links:

```sh
npm run audit:links:local -- https://localhost:8770
```

This uses headless Chrome and the sibling OrgPortal browser tooling. It opens all
built HTML variants and non-parameter portal routes, checks rendered internal
links and anchors, and records failed modules, API responses and blank pages.
The report and screenshots are in `.local/link-audit/`. Automatic writes are
suppressed. Authenticated actions, arbitrary dynamic IDs and external websites
are outside this crawl; the Worker route-contract test checks every registered
portal route template. Upstream dataset failures remain visible in the report.

The check verifies LifeTech checked-in HTML links, same-page and cross-page
anchors, known external handoffs, and the small set of runtime-populated
placeholder links. The generated visualization also includes bounded link
surfaces from the sibling OrgPortal and PIdP checkouts. Run the site and open
`/clickthrough.html` to visualize `/link-inventory.json` as a source-page graph.

The Worker uses shared routing and metadata helpers from the sibling
`../OrgPortal` checkout. Release each site using its own Cloudflare environment.

See [deployment](DEPLOYMENT.md) for the LifeTech and MedTech release commands.

## Ownership

| Capability | Owner |
| --- | --- |
| Credentials, social sign-in, sessions, core identity profiles, account security, and OAuth consent/tokens | PIdP, consumed through shared portal interfaces |
| Organizations, membership, domain permissions, member profiles, governance, chat, personal calendars, and event administration/provider integrations including gallery storage | OrgPortal |
| Medical datasets and APIs, clinical taxonomy, workforce/strategy analysis, branding, and medical filtering/presentation of the public event feed | Baltimore MedTech |
| LifeTech static build and local site/Selenium harness | Baltimore MedTech |

Reuse the existing portal for shared capabilities. Implement shared behavior in
OrgPortal; do not copy its services or build another provider
adapter here.

OrgPortal owns branded sign-in entry points and application routing; reusable
authentication and account-security behavior belongs in PIdP. Neither an OAuth
grant nor a successful login creates organization membership or event-management
permission. Preserve the existing portal account context, permission checks, and
preview/apply workflow for image uploads. LifeTech must not implement another
login, token issuer, membership service, or event-media store.

See the [OrgPortal account boundary](../OrgPortal/README.md#account-and-service-boundaries)
and [PIdP account boundary](../pidp/README.md#account-boundaries).

See [event administration and draft migration](docs/events-platform.md).

### Separate MedTech and LifeTech sites

The two sites share presentation code here, but use separate static builds and
Cloudflare Workers. OrgPortal still owns each organization's branding, membership,
and permissions; PIdP owns authentication. No accounts or memberships are copied
between organizations by this build.

`sites.json` configures each site's name, canonical origin, original imagery, and
local theme preference key. The default `npm run build` produces MedTech in `dist`;
`npm run build:lifetech` produces LifeTech in `dist-lifetech`. Build both after shared
changes. Deploy MedTech with `npm run deploy`, and LifeTech with
`npm run deploy:lifetech`. The domain assignments live in `wrangler.jsonc`.

LifeTech's homepage reads its tagline from the public OrgPortal branding response
on each request, alongside the existing theme and imagery. Marked tagline slots
are rendered as escaped text before HTML is served; the browser uses the same
public response if server-side branding is unavailable. Successful dynamic HTML
is not cached, and saved tagline changes appear on the next page load without a
new static build. The shared LifeTech brand supplies the offline fallback.

A separate LifeTech repository is unnecessary unless the sites need independent
code ownership or release workflows. Their deployments are already separate.

LifeTech SEO copy for its principal public pages is configured in `lib/site-seo.js`. The shared OrgPortal SEO module renders metadata, canonical paths, and structured data. LifeTech serves `/robots.txt` and `/sitemap.xml` from the Worker; the sitemap includes only the configured public pages. Login, account, search, chat, and onboarding pages are marked `noindex`, and missing static pages return HTTP 404.

## Ubuntu app

Build the LifeTech Ubuntu installer with `npm run build:ubuntu`. See
[Ubuntu installation and requirements](desktop/ubuntu/README.md).

## Manual releases

Pushes do not deploy or run remote tests. The GitHub deployment workflow is
manual-only. Validate the selected commit locally, build the affected brand
(`npm run build:lifetech` or `npx vite build`), then explicitly run
`npm run deploy:lifetech` or `npm run deploy`. Keep the matching shared OrgPortal
commit pinned while building. Do not dispatch remote checks merely to deploy.
