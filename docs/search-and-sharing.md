# Search, indexing, and sharing

## URLs and indexing

Public routes use `/sv`, `/en`, or `/cs`. The root route uses the saved locale or a supported
browser language and defaults to Swedish. Explicit locale URLs take precedence. Configure the
canonical website origin through `SITE_URL`. [Runtime settings](configuration.md)

Indexing and discovery are enabled for `DEPLOYMENT_ENVIRONMENT=prod`. Local, development, and
preview pages use `noindex`. Admin pages and frontend API responses use `X-Robots-Tag`. The backend
marks JSON responses `noindex`, and public media remains crawlable. Authentication controls access
to protected content. [VPS routing](vps-deployment.md)

## Metadata and discovery

The frontend’s `src/seo` module owns canonical URLs, language alternates, metadata, structured data,
and sitemap sources. Public pages use their own canonical locale URL without a fragment. Section
fragments are stable across languages. Hike alternates and sitemaps include available translations
only. Outdated or unreviewed translations remain eligible for publication under the applicable field
policy.

| Endpoint                | Content                                                               |
| ----------------------- | --------------------------------------------------------------------- |
| `/sitemap.xml`          | Production sitemap index.                                             |
| `/sitemaps/pages-0.xml` | Localized homepages, hike collections, and indexable authored pages.  |
| `/sitemaps/locations-0.xml` | Localized location collections and published locations with reciprocal alternates. |
| `/sitemaps/hikes-N.xml` | Localized URLs for up to 1,000 published hikes per file.              |
| `/api/discovery/hikes`  | Paginated hike URL records for sitemap generation.                    |
| `/llms.txt`             | Supplementary directory of localized collections and author profiles. |

Sitemaps use a five-minute shared cache. Publication dates and `lastmod` require authoritative
editorial timestamps and are currently omitted. Development preview disallows crawling and returns
404 for discovery files.

The Locations collection keeps its localized title, description, canonical URL and sharing
image in editor sessions. The editor view stays `noindex, nofollow`. Only published locations
appear in collection structured data and sitemaps. Private draft pages omit public sharing
metadata. An anonymous draft request returns 404 before slug correction.

## Authored pages

About, translation notes, and privacy pages have independently authored and published locales stored
in PostgreSQL. The Pages resource edits a single logical page and locale, with separate publication
and production-indexing settings. Use the template that matches the page definition. New locale
records start as drafts with indexing disabled.

The public page endpoint requires the requested published locale and returns 404 if it is
unavailable. Language navigation uses the available published locales. CRUD on `/api/page-locales`
is private. Adding a logical page requires a backend page key and definition migration, updated
OpenAPI, and a frontend route and template. About content can use `[current_age]` and
`[years_in_sweden]`; the frontend resolves them in Stockholm time. Birth and move dates stay out of
structured data.

## Add a public page type

1. Register the localized route and language-switch destinations in `frontend/src/i18n`.
2. Add translations and public links to the new route.
3. Use `pageMetadata` and structured data that match the rendered content.
4. Register indexable URLs in the sitemap source registry.

## Sharing images

A hike with a cover uses a 1200 × 630 image from `/brand/hikes/{locale}/{slug}`, with a five-minute
cache. The endpoint crops the cover for sharing. Location details use their cover. Collections use the matching locale’s default sharing image. Keep the 125-character social description limit independent of search descriptions.

The homepage and pages without a dedicated cover use the approved Muddus postcards in
`frontend/public/brand/sharing/{en,sv,cs}.png` for Open Graph and Twitter. Copy each 1200 × 630 PNG
unchanged from `public/features/images/kv-19/sharing/` in the design repository. Keep the production
wordmark in every environment. Verify the three served files against the originals and check the
localized metadata, including a hike and a location with dedicated covers.

## Crawler policy and webmaster tools

The robots policy permits search and user-requested retrieval and excludes the named training
crawlers listed in `frontend/src/seo`. Revisit named rules when providers change their crawler
behavior.

The owner manages [Google Search Console](https://search.google.com/search-console/) and
[Bing Webmaster Tools](https://www.bing.com/webmasters/). Verify the production property, set the
canonical origin and production environment, and submit `https://knut.vandrar.se/sitemap.xml`. After
routing or metadata changes, verify representative localized home and hike URLs, canonicals, sharing
images, redirects, and missing routes.
