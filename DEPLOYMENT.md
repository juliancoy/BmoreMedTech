# Cloudflare deployments

LifeTech’s public landing page is served by the `lifetech` Worker on
`lifetech.fyi`. OrgPortal serves the organization at
`https://orgportal.cc/orgs/lifetech`, including the Events tab, newsletter signup,
and member sign-in. Links to shared portal pages redirect to OrgPortal.
Recognized medical dataset and analysis page URLs redirect to `medtech.social`.

The existing LifeTech API hostname still serves OrgPortal tenant API requests,
public media, MCP discovery, and issued email links. These requests use the
shared upstream proxy and retain the original tenant hostname.

## Release LifeTech

From this checkout with the sibling OrgPortal and CodeCollective sources present.
The landing Worker uses CodeCollective’s calendar sector mapping to filter the live
Baltimore event feed.

```sh
npm ci
npm run build:lifetech
npm run deploy:lifetech -- --dry-run
npm run deploy:lifetech
```

Verify the landing page, its stylesheet and images, and the login and event
links. Verify the tenant API health and MCP discovery endpoints after release.
Retain the preceding Worker version for rollback.

## Release Baltimore MedTech

Run `./deploy.sh` for the independent `baltimore-medtech` Worker on
`medtech.social`. OrgPortal, PIdP, and chat are released from their owning
checkouts. See [OrgPortal releases](../OrgPortal/docs/deployment/RELEASE.md).
