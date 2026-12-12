# Knut vandrar

Knut vandrar is a personal project that brings together two things I genuinely enjoy: hiking and software development.

![The Knut vandrar homepage hero with my portrait above a forested landscape](docs/showcase/home.png)

I wanted a place to share my hiking experiences through articles, photographs and films, but also to document the hikes themselves, from the routes I plan before leaving home to the places I sleep and the progress I make along the trail.

What started as a hiking website has grown into an ecosystem of applications and tools for planning, tracking, documenting and sharing my hikes.

It is a one-man hobby project. I take care of everything from designing and developing the software to maintaining its infrastructure and creating the content you see on the website.

[Website](https://knut.vandrar.se/) · [Instagram](https://www.instagram.com/knutvandrar/) · [YouTube](https://www.youtube.com/@knutvandrar)

## Exploring my hikes

There are several ways to explore my hikes, depending on whether you are looking for inspiration in a particular part of the Nordic countries or simply want to find something suitable for the amount of time you have available.

![The Hikes map, with individual walks and clusters across Scandinavia](docs/showcase/hikes-map.png)

![The 2026 archive with photographs, durations and distances for past hikes](docs/showcase/hikes-archive.png)

### A closer look at an individual hike

Each hike has its own page, bringing together the story, photographs, route and information about the hike itself.

![Sörmlandsleden, 600 km on my own terms, looking out over the water](docs/showcase/sormlandsleden.png)

The interactive map allows you to explore the route in more detail, including the individual stages that divide the trail into sections, places along the trail and where I spent my nights.

![The complete Sörmlandsleden route with Places, Stages and Nights switched on](docs/showcase/sormlandsleden-map.png)

<details>
<summary>Map credits</summary>

Maps and accommodation suggestions use data from [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Terrain © [Mapterhorn and its data providers](https://mapterhorn.com/attribution/), including © Kartverket and © National Land Survey of Finland 2025 ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

</details>

And since numbers and lines on a map can only tell you so much about a hike, there are photographs too.

![Photographs of the lakes, shelters and forest along Sörmlandsleden](docs/showcase/sormlandsleden-photos.png)

## From planning to publication

### Planning a hike

Even before I set off, there is quite a bit of information I can share about a hike. In this example, I've recreated the planning phase of my 2026 Sörmlandsleden thru-hike.

![Recreated 30 April–31 May 2026 plan from Svarvaretorp to Björkhagen, 589 km and 8,454 m of ascent](docs/showcase/planned-hike.png)

I use [Plotaroute](https://www.plotaroute.com/routecollection/18991) to plan my routes and have developed a [Chrome extension](https://chromewebstore.google.com/detail/plotaroute-downloader/lgmhbknajkakelejicdpgcephoeeppdg) that allows me to export entire collections of stages at once, rather than downloading them individually.

<p align="center">
  <a href="docs/showcase/plotaroute-review.png"><img src="docs/showcase/plotaroute-review.png" width="390" alt="Plotaroute review with all 62 Sörmlandsleden stages selected in reverse order, totalling 588.70 km"></a>
  <a href="docs/showcase/plotaroute-complete.png"><img src="docs/showcase/plotaroute-complete.png" width="390" alt="The Plotaroute collection export finished with 62 routes and no failures"></a>
</p>

<details>
<summary>Export options for all 62 stages</summary>

<p align="center">
  <a href="docs/showcase/plotaroute-options.png"><img src="docs/showcase/plotaroute-options.png" width="400" alt="Export settings with stage 62 first, numbered GPX files and optional JSON metadata enabled"></a>
</p>

</details>

The exported GPX files, which contain geographical information about the route, can then be imported into Knut vandrar to create reusable route templates.

![The first twelve of the 62 stages in my Sörmlandsleden template](docs/showcase/route-template.png)

When planning a hike, I can select the entire route or just a section of it, choose which direction to walk and let the application calculate the planned distance and elevation gain. The same route then becomes the basis for measuring my progress once I set off.

![Create hike with Plan a hike selected, ready to walk all Sörmlandsleden stages from Svarvaretorp to Björkhagen](docs/showcase/route-selection.png)

### Follow me on the trail

When I hike alone, particularly in remote areas, I carry a Garmin inReach, a small satellite communicator that allows me to send messages, share my location and call for emergency assistance independently of mobile phone coverage.

Satellite communication and location sharing have become increasingly common in modern long-distance hiking. [Gröna Bandet](https://www.vitagronabandet.se/en/before-the-trip/routes/), a roughly 1,300 km journey along the Scandinavian mountain range, even [requires participants to carry a satellite emergency transmitter and strongly encourages tracking their progress](https://www.vitagronabandet.se/en/before-the-trip/emergency-transmitter/).

My primary reason for sharing my location is safety, but since I am already transmitting my position at regular intervals, I thought it would be interesting to make better use of that information.

*The screenshots recreate a moment during my 2026 Sörmlandsleden hike using historical tracking data.*

![The homepage announcement for Sörmlandsleden during the historical replay](docs/showcase/live-home.png)

![The “I’m hiking!” link next to the logo during the replay](docs/showcase/live-navigation.png)

<p align="center">
  <a href="docs/showcase/live-hikes.png"><img src="docs/showcase/live-hikes.png" width="350" alt="The selected Sörmlandsleden hike card on the overview map with Ongoing and Live indicators"></a>
</p>

Rather than simply displaying my latest position on a map, Knut vandrar compares the positions received through Garmin's MapShare service with my planned route, allowing you to see how far I have got, how quickly I am progressing and approximately when I might reach my destination.

<p align="center">
  <a href="docs/showcase/live-map.png"><img src="docs/showcase/live-map.png" width="560" alt="Public replay view with a red position, completed route in orange and 407 of 588 km covered"></a>
  <a href="docs/showcase/field-progress.png"><img src="docs/showcase/field-progress.png" width="252" alt="Field at the same instant, on stage 19 after 21 days and 22 hours, with ten days left"></a>
</p>

While hiking, I use Field, a mobile workspace I developed specifically for managing my hikes directly from the trail. It allows me to monitor my progress, check that tracking is working and review the information the application constructs automatically.

### Completing stages

Long-distance hiking trails are often divided into stages, usually connecting places such as shelters, villages or trail junctions. A stage doesn't necessarily correspond to a day of hiking, and I frequently walk several of them in a single day.

As I progress along the trail, Knut vandrar uses my recorded positions to determine which stages I have completed and when I reached their endpoints.

<p align="center">
  <a href="docs/showcase/stage-completed.png"><img src="docs/showcase/stage-completed.png" width="400" alt="Stage 19 from Henaredalen to Ånhammar, completed on 22 May at 6:07 pm"></a>
  <a href="docs/showcase/stage-ahead.png"><img src="docs/showcase/stage-ahead.png" width="400" alt="Stage 18 from Ånhammar to Finnsjön, still unfinished on the evening of 22 May"></a>
</p>

The same information is available in administration, where I can inspect the source of a calculated value using the little magic wand beside it. If the automatically determined information is incorrect, I can correct it manually without having my correction overwritten during ordinary recalculation.

![The wand for stage 19 shows Live inReach as the source for 22 May at 18:07:30](docs/showcase/stage-source.png)

*The wand shows that the completion time for stage 19 comes from the positions my inReach sent as I walked.*

### Finding somewhere to sleep

One of the things I particularly enjoy about long-distance hiking is not having to decide in advance where I will spend each night. I can stop at a shelter or pitch my tent somewhere along the trail whenever I've had enough walking for the day.

Knut vandrar analyses my tracking data to detect when I might have stopped for the night and searches for nearby accommodation using OpenStreetMap data. A presumed overnight stay has a dashed orange outline on the public map. In Field, a yellow badge tells me it’s still unconfirmed.

<p align="center">
  <a href="docs/showcase/night-presumed.png"><img src="docs/showcase/night-presumed.png" width="400" alt="Night 23 at Härbärgssjön, presumed after arriving at 7:16 pm on 22 May"></a>
  <a href="docs/showcase/night-confirmed.png"><img src="docs/showcase/night-confirmed.png" width="400" alt="The same shelter after departure at 10:28 am on 23 May, with a stay of 15 hours and 11 minutes"></a>
</p>

In Field, I can review the suggested accommodation, correct its name, type or location if necessary, and confirm the stay directly from my phone. Once I continue walking, the application automatically determines my departure time and calculates how long I stayed there.

<p align="center">
  <a href="docs/showcase/field-shelter.png"><img src="docs/showcase/field-shelter.png" width="380" alt="Field suggests the Härbärgssjön shelter six metres away and offers to confirm night 23"></a>
</p>

Just as with stage completion, the wands in administration allow me to inspect the underlying data sources and correct individual values without preventing the remaining information from updating automatically.

![Historical Härbärgssjön stay showing arrival from recorded GPX, an alternative from imported inReach data and protected accommodation and coordinates](docs/showcase/night-source.png)

*For my stay at Härbärgssjön, the wand uses the arrival time from my recorded GPX track, 19:10:20. The imported inReach track puts it at 19:16. I’ve protected the accommodation and its coordinates, while the arrival and departure times can still update automatically.*

### Bringing old hikes back to life

Many of the hikes you can find on Knut vandrar took place long before I started developing the website. Fortunately, I had already been recording my activities with my Garmin watch, which gave me a considerable amount of historical data to work with.

![The published Treparksmötet hike in the Swedish mountains, 12–14 July 2022](docs/showcase/treparksmotet.png)

To make retrieving these recordings easier, I developed another Chrome extension, [Garmin Connect downloader](https://chromewebstore.google.com/detail/garmin-connect-downloader/alnidofbkenkiifblgdiklebkamfpiap), which allows me to export hiking activities within a selected period rather than downloading them one by one.

*Here I’m exporting the 34 activities I recorded on Sörmlandsleden in 2026.*

<p align="center">
  <a href="docs/showcase/garmin-review.png"><img src="docs/showcase/garmin-review.png" width="390" alt="Garmin Connect review of 34 selected Sörmlandsleden activities from 30 April to 31 May 2026"></a>
  <a href="docs/showcase/garmin-complete.png"><img src="docs/showcase/garmin-complete.png" width="390" alt="Garmin Connect exported all 34 Sörmlandsleden recordings without a failure"></a>
</p>

<details>
<summary>Export options for the 34 recordings</summary>

<p align="center">
  <a href="docs/showcase/garmin-options.png"><img src="docs/showcase/garmin-options.png" width="400" alt="Sörmlandsleden archive settings for the 34 selected Garmin activities with metadata turned off"></a>
</p>

</details>

By importing recordings like these into Knut vandrar, I can reconstruct much of the information about a hike, including its distance, elevation gain, stage completion and overnight stays.

*These are the route and stage details I have for Treparksmötet in July 2022.*

![The recorded route dataset for Treparksmötet with no imported inReach recording](docs/showcase/treparksmotet-tracks.png)

![Two stays and the recorded first stage completion on 12 July 2022 at 17:23](docs/showcase/treparksmotet-stage.png)

The distance of a planned route doesn't necessarily correspond to the distance I actually walked.

For Treparksmötet, the planned route measures 49.08 km, while the available GPX file contains only 24.48 km. Unlike most of my recordings, this one comes from historical Polarsteps data and covers only part of the hike.

With complete GPS recordings, the figures are usually much closer, although the less frequent positions transmitted by my inReach can produce considerably different results.

The wands allow me to compare the available sources and choose the information that best represents the hike, rather than automatically accepting a calculation based on incomplete data.

![The distance wand compares the protected 49.08 km with 24.48 km from recorded GPX](docs/showcase/treparksmotet-distance.png)

Not everything can be reconstructed from a GPS recording, however. This is where my photographs, recollections and manual corrections become particularly useful.

## Beyond the website

### Writing in three languages

I write my articles in English, but Knut vandrar is also available in Swedish and Czech. Maintaining three language versions involves considerably more than translating the articles themselves, as there are also photograph captions, hike descriptions and many other pieces of content.

*Here I’m working on a copy of my Sörmlandsleden gallery. When a photograph has no separate caption, the gallery displays its description instead.*

![The Sörmlandsleden gallery with a red ship photograph missing both its Czech and Swedish descriptions](docs/showcase/photo-translation.png)

The administration interface allows me to see the translation status of individual pieces of content, including whether a translation is missing, outdated or awaiting my review.

<p align="center">
  <a href="docs/showcase/language-indicator.png"><img src="docs/showcase/language-indicator.png" width="400" alt="The Swedish language indicator explains that the description is missing and identifies the General content configuration"></a>
</p>

I've integrated AI-assisted translation directly into the application. Different types of content can have their own translation configurations, including AI models, instructions and glossaries, although at the moment I use the same configuration for everything.

<p align="center">
  <a href="docs/showcase/translation-settings.png"><img src="docs/showcase/translation-settings.png" width="500" alt="General content, the one configuration assigned to all nine fields"></a>
</p>

I can request translations for the content that needs them and follow the progress directly in administration.

![The translation workspace with 15 eligible translations ready to submit together](docs/showcase/translation-count.png)

<p align="center">
  <a href="docs/showcase/translation-request.png"><img src="docs/showcase/translation-request.png" width="540" alt="A single confirmation for up to 15 paid translation requests using gpt-6.2-astra"></a>
</p>

![Of 15 translations, five have finished, one is running and nine are queued](docs/showcase/translation-progress.png)

Once the translations are available, I can review them, approve them or adjust the wording myself. My manual corrections are protected from automatic replacement.

![The first of 12 fields awaiting review, with the saved and proposed approval states for Czech and Swedish](docs/showcase/translation-review.png)

*These 15 translations cover 12 fields. I can review the Swedish and Czech versions together and use **Save and next** to move straight to the next field.*

![After Save and next, 11 fields remain and both the Czech and Swedish versions of the next title are ready for review](docs/showcase/translation-next.png)

<p align="center">
  <a href="docs/showcase/translation-approved.png"><img src="docs/showcase/translation-approved.png" width="480" alt="The Swedish description of the same red ship photograph now shows Current and Approved in the gallery"></a>
</p>

### Moving photographs around

With the number of photographs I publish, transferring the entire media library whenever I synchronize two environments would be rather impractical, particularly when all I've changed is a caption or the order of photographs in a gallery.

Knut vandrar stores photographs according to their content rather than their original filenames, allowing identical files to be reused without storing them multiple times.

I've developed a synchronization tool that compares the media inventories of two environments, identifies missing or damaged files and transfers only what is needed.

![Media inventory comparison identifies 119 missing files out of 1,285](docs/showcase/media-comparison.png)

![Transfer in progress at 50 percent, with 57 of the 119 files transferred](docs/showcase/media-progress.png)

The transferred files are verified using checksums, digital fingerprints that allow me to establish whether their contents are identical to the originals.

<p align="center">
  <a href="docs/showcase/media-verified.png"><img src="docs/showcase/media-verified.png" width="400" alt="The first pass transferred 376.4 MB and verified all 1,285 files"></a>
  <a href="docs/showcase/media-repeat.png"><img src="docs/showcase/media-repeat.png" width="400" alt="The second pass verified the same files and transferred zero bytes"></a>
</p>

*On the first pass, 119 files needed transferring. On the second, the tool verified all 1,285 files without transferring a single byte of media.*

### Replaying a hike

Testing an application designed to follow me on a month-long hike presents a rather obvious problem. As much as I would enjoy walking Sörmlandsleden again, it would make for a somewhat impractical development cycle.

I've therefore built a replay mechanism that allows me to simulate a historical hike using its original tracking data.

![Dev tools with the completed Sörmlandsleden hike selected as the replay source](docs/showcase/replay-setup.png)

Instead of receiving positions from my satellite communicator, the tracking engine receives them from a historical recording. I can accelerate time, pause the replay and inspect how the application responds to events such as completing a stage or stopping for the night.

<p align="center">
  <a href="docs/showcase/replay-controls.png"><img src="docs/showcase/replay-controls.png" width="355" alt="Field replay with live statistics, the replay clock and controls to slow down, pause or speed up"></a>
</p>

This is also how I recreated the live-tracking experience shown earlier in this README. Replays are private, so I used a local copy of the public interface to show the same progress I saw in Field.

## Engineering and architecture

### How it all fits together

Although Knut vandrar consists of several applications and tools, the public website, administration interface and Field all work with the same underlying hiking data.

![How route files, Garmin positions and photos enter the shared backend, reach readers and support Field and translation](docs/showcase/architecture.svg)

The frontend is built with Next.js, React and TypeScript, with SCSS Modules for the public website and Material UI for administration and Field. The backend is written in Python using FastAPI, with PostgreSQL for structured data and separate file storage for photographs and original GPS recordings.

FastAPI generates interactive API documentation using OpenAPI, a standard for describing how applications communicate with each other. I also generate the TypeScript API definitions from the same contract, keeping the frontend and backend in agreement.

<p align="center">
  <a href="docs/showcase/api-routes.png"><img src="docs/showcase/api-routes.png" width="680" alt="The FastAPI route groups with the tracking routes expanded, including the progress endpoint"></a>
</p>

<p align="center">
  <a href="docs/showcase/api-docs.png"><img src="docs/showcase/api-docs.png" width="650" alt="Interactive documentation for hiking progress with the hike identifier, locale and response schema"></a>
</p>

I run the project on my own Hetzner virtual server, with separate development and production environments managed through Docker Compose and Traefik.

![Homepage dashboard showing development, production and supporting services](docs/showcase/infrastructure.png)

Alongside the application itself, I run several supporting services for monitoring its availability, performance and resource consumption. I’ll show how I use them in [Quality and reliability](#quality-and-reliability).

### Engineering principles

One of my priorities is preserving the original hiking data independently of the information calculated from it. I want to be able to improve the way the application calculates distances, detects overnight stays or determines stage completion without losing the original recordings or my manual corrections.

I also want to keep the architecture reasonably simple. Although the application has grown considerably, I prefer a modular backend with clearly defined responsibilities over a collection of independently deployed microservices.

Maintainability is particularly important to me. Even though I use AI extensively during development, I want to be able to open the codebase, understand it and work on it myself.

### Designing for my own brain

Being neurodivergent has had a considerable influence on how I design the administration interface of Knut vandrar. I find most modern graphical interfaces harder to work with than a terminal, particularly when they involve step-by-step wizards, large monolithic forms or information that appears and disappears depending on the current context. My brain simply struggles to engage with these interfaces, even when they have been designed with simplicity in mind.

![Hikes grouped by year, with completion status and colour-coded links to trails, hiking areas and route templates](docs/showcase/admin-hikes.png)

Knut vandrar is an inherently data-heavy application, and designing an interface that I can comfortably work with has required a great deal of research, experimentation and, perhaps most importantly, understanding how my own brain processes information.

![The Jämtland Mountains location editor links to two hikes and a route template and explains why unpublishing and deletion are disabled](docs/showcase/admin-jamtland.png)

Rather than trying to simplify the application by hiding its complexity, I have tried to make that complexity easier to navigate:

* No simplified step-by-step wizards.
* Related information grouped into visually distinct, manageable sections.
* Consistent positioning of information and controls throughout the application.
* Consistent colour coding, iconography and visual language.
* Explicit relationships between entities, with direct navigation wherever those relationships are relevant.
* Clear, unambiguous labels and error messages.
* Explicit status indicators showing what has been saved, what is unsaved, what is calculated automatically, what is manually protected and what still requires my attention, without having to remember or infer the current state.
* Disabled controls with explanations of why they are unavailable, rather than controls that mysteriously disappear.

![The Waymarking group with three member tags and the Waymarked tag open for editing in English, Czech and Swedish](docs/showcase/admin-waymarking.png)

![The published English About page with separate panels for the introduction and Markdown body and a Ready indicator for each section](docs/showcase/admin-about.png)

Some of these decisions go against commonly recommended UX practices, and one of the things I particularly enjoy about developing a one-man project is the freedom to question those practices and design an interface that works for me.

![Garmin inReach settings showing idle tracking, a saved password and a successful MapShare connection test](docs/showcase/admin-inreach.png)

I don't expect this approach to suit every neurodivergent person, but I believe we as designers and developers still have a great deal to learn about accommodating different ways of processing information. Exploring this through Knut vandrar is something I am particularly looking forward to continuing.

### Quality and reliability

When I set off on a month-long hike, I want to concentrate on hiking rather than administering a server from the middle of a forest.

I've therefore designed the tracking system to recover automatically from temporary service outages, interrupted connections and server restarts. Incoming tracking positions are preserved independently of the calculations that use them, allowing the application to recover and resume its work without unnecessarily losing information about my hike.

Before setting off, I can simulate an entire expedition using Field replay. I also test how the application behaves when services become unavailable, when tracking positions arrive late and when the server restarts unexpectedly.

Alongside these operational tests, I use automated backend and frontend tests, visual regression testing and performance checks to identify problems before releasing changes.

<p align="center">
  <a href="docs/showcase/recovery.png"><img src="docs/showcase/recovery.png" width="730" alt="Five short tracking recovery scenarios in an isolated guest using simulated positions"></a>
</p>

*Five short recovery tests with simulated positions. Recovery depends on the positions I’ve already stored and those still available from MapShare.*

Once the application is running, I monitor its availability with Uptime Kuma and use my self-hosted Umami instance to understand how quickly and reliably the website responds for actual visitors.

![Uptime Kuma showing the four monitors and their recent availability history](docs/showcase/uptime.png)

![The Umami dashboard showing real visitor performance at the 95th percentile in December 2026](docs/showcase/performance.png)

*December 2026. At the 95th percentile, the largest visible content loaded in 1.30 seconds (LCP), interactions took 96 ms to show a response (INP) and the score for unexpected layout shifts was 0.081 (CLS).*

## Developer experience

### Running it locally

I want Knut vandrar to be straightforward to develop and maintain, without having to remember dozens of commands or manually configure individual services.

The local development environment runs in Docker and is managed through Make, providing a consistent interface for starting the application, running tests and performing maintenance.

With Docker Engine, Docker Compose, Make and the Node.js and Python versions specified in `.nvmrc` and `.python-version` installed, getting started with a fresh checkout requires just a few commands.

```bash
make setup
make up
make status
```

![The make help output for local development, quality checks and API contracts](docs/showcase/make-help.png)

The repository also contains a dedicated developer guide covering the architecture, local configuration, engineering conventions, testing and operational procedures.

[Developer documentation](docs/README.md)

### How I work with AI

Although I develop Knut vandrar on my own, I make extensive use of AI throughout the development process. I use ChatGPT to explore ideas, challenge architectural decisions and refine requirements, Pencil to design the interfaces, and Codex to implement and review changes.

I manage the project in Linear, where I keep track of everything from small improvements to larger architectural changes. Requirements and decisions are documented before implementation, giving both myself and the agents a consistent understanding of what needs to be done.

![The Knut vandrar board in Linear, with KV-47 in progress](docs/showcase/linear.png)

*In Pencil I work on the homepage at different screen sizes, then on the individual cards, badges and banners.*

![Pencil homepage layouts for phones, tablets and desktops during an ongoing hike](docs/showcase/pencil-home.png)

![Pencil hike card designs for different content, cover and publication states](docs/showcase/pencil-cards.png)

![Reusable public status badges and ongoing hike banners with their Pencil properties](docs/showcase/pencil-variants.png)

I distinguish between implementation and independent review, allowing different agents to challenge each other's work. Automated tests and continuous integration provide another layer of verification, while I retain responsibility for architectural decisions, product behaviour and releases.

![My KV-47 session in Codex showing changes, pull requests and 23 completed subagents](docs/showcase/codex.png)

![GitHub pull request 119 with five successful automated checks and both deployment checks skipped](docs/showcase/github.png)

*My KV-47 session in Codex shows 23 completed subagents. For internal pull request #119, five checks passed and both deployment checks were deliberately skipped. Independent review and my acceptance are separate decisions.*

I want the resulting codebase to remain understandable and maintainable by humans, including myself. Sometimes I prefer to implement something on my own and let AI review my work instead.

## Contributing and reuse

Knut vandrar is primarily a personal project, but I am happy to share the source code, engineering decisions and lessons I learn along the way.

If you are interested in exploring the code or contributing to the project, the developer documentation is a good place to start.

The software is licensed under GNU AGPL-3.0-only. My articles, photographs, films, hiking data and visual identity are not included in the software license. Third-party assets retain their respective licenses.

[Developer documentation](docs/README.md) · [Software license](LICENSE) · [Credits and attribution](docs/licensing.md)
