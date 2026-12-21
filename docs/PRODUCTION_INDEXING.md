# Production indexing recovery

## Cause and scope

The production Worker for main at 9e51e16 served a global noindex, nofollow
header and matching HTML metadata. The Cloudflare production build field
VITE_SITE_URL contained a Markdown link. The URL parser rejected the value
and the preview policy generated the global directives. A local build with
that value reproduced the behavior. A plain URL produced indexable public
HTML and headers.

## Owner action

In Cloudflare Workers Builds for Framely, set the production build variable
VITE_SITE_URL to the literal https://framely.works. Check that
PREVIEW_NOINDEX is unset for production and that no CF_PAGES_URL overrides
the intended URL. Keep preview and staging restrictions enabled. Review the
resulting main build and authorize a production deployment separately.
This change has not been applied to Cloudflare.

The build now fails on an invalid site URL when the build branch is main.
Other ambiguous builds retain preview restrictions. The Studio and recording
views add a noindex directive while open, and restore the landing metadata
on exit. The static 404 retains noindex.

## Verification

The indexing policy tests cover local defaults, Workers and Pages main,
pull-request and other branch previews, explicit flags, production and
preview hostnames, missing and malformed values, canonical metadata and
generated headers. Chromium checks the private view and return navigation.
Local Cloudflare asset serving verified the public routes and error pages.
The preview build retains noindex in all generated HTML and headers.

After an authorized deployment, check apex and www redirects, public HTML
and HTTP headers, robots.txt, sitemap.xml, 404 status, private Studio views
and a non-main preview. Check a cache-busting URL alongside normal requests.
Use Search Console read-only to assess indexing. Submission and indexing
requests require separate owner authorization.

## Release sequence

Keep PR 6 and the Studio branch intact. The 2.2.1 integration branch already
contains both. Verify this fix against the integration branch in a separate
candidate, then use one consolidated release PR to main after owner approval.
Keep the previous Worker version available for rollback. Creative rights and
physical-device acceptance remain separate release decisions.
