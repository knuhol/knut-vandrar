# Production analytics

The public production website uses self-hosted Umami at `https://umami.vandrar.se`. Set
`UMAMI_SCRIPT_URL` and `UMAMI_WEBSITE_ID` in the selected
[deployment configuration](configuration.md). Both values are public. An empty website ID disables
collection. Analytics is limited to the public frontend with `DEPLOYMENT_ENVIRONMENT=prod`.

## Collection and privacy

The tracker initializes after hydration. The localized privacy policy is editorial content and
describes the collection. Preserve existing published policy records when changing defaults.

Sign in to Admin on the same origin, then open `/analytics/opt-out` to exclude visits in the
current browser profile. The unlisted page requires a valid Admin session, serves `noindex`, and
never loads the tracker. The page saves Umami's `umami.disabled` flag in local storage, where it
persists after signing out. Use the button on that page while signed in to clear the flag and
turn collection back on for the current browser profile.

Umami processes connection and browser information, derives session identifiers with a rotating
salt, and writes to its own database. Manage analytics retention and backups separately from
application data. This integration collects pageviews, explicit interaction events, and native
performance metrics.

## Pageviews and events

The application sends one pageview when the tracker becomes ready and one per subsequent path
navigation, including locale switches and browser history. Query-only changes and fragments are
ignored. Page URLs retain only the five standard UTM fields. Referrers omit queries and fragments.
Keep personal information out of public paths, titles, and UTM values.

| Event                 | Trigger                         |
| --------------------- | ------------------------------- |
| `hike_resource_click` | Opening a linked hike resource. |
| `video_open`          | Opening a video player.         |
| `homepage_action`     | Activating a homepage control.  |
| `gallery_open`        | Opening a photo gallery.        |

Homepage events include the locale and a placement-specific action. A single capture listener
covers links and buttons, including nested icons. Dropdown triggers report opening directly so
keyboard and pointer activation produce the same event. Keep URLs and editorial text out of event data.

Hike events include the stable hike ID, page locale, sanitized page location, and the English
title when available. Resource events also include the resource type. Use `hike_id` for counts
across title edits and `hike_title` for readable breakdowns. Event data excludes resource URLs,
captions, video titles, and credentials.

## Performance monitoring

Use Umami’s Performance screen for LCP, INP, CLS, FCP, and TTFB. Keep automatic pageviews disabled
with `data-auto-pageview=false` and native performance enabled with `data-performance=true`. Leave
auto-track enabled so the native collector initializes. Manual pageviews with native performance
require Umami 3.2.0 or later. Performance requests use the same URL sanitization as events. Browser
support, page visibility, and blocking affect delivery.

## Verify changes

Run the [frontend checks](../frontend/README.md#tests). After an authorized production deployment,
verify a single pageview per path change, the interaction events, native metrics in
Performance, and localized footer privacy links. Verify that admin, preview, and local/development
pages send no analytics.
