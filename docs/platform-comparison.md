# Platform comparison and offline-first design

Researched December 2026 from public web pages, mostly through search summaries. Vendor claims are marked as such. "Not confirmed" means no usable source was found. Prices change and sources disagree, so check with the vendor before buying. Statements without a link are general product knowledge and were not checked against a source.

## Main findings

1. **The strongest analysis tools can run offline, but they are built and priced for agencies.** Palantir and ArgonOS document air-gapped deployment. Published prices for this class start in the hundreds of thousands of dollars.
2. **The cheap or free tools each do one part.** Gephi draws graphs, Gramps does family trees, Hunchly keeps web evidence. None covers graph, cases, archive and approvals together.
3. **Legal, diagram and data-cloud products depend on a vendor's cloud.** That rules them out for a system that must never connect.
4. **SIERRA is the closest in spirit:** a local-first desktop app with cases, entities and timelines in one graph.
5. **No source confirmed good Arabic or right-to-left support** in the graph and diagram tools. Test it before relying on any of them.

## Link analysis

| Platform | How it works | Strengths | Weaknesses and limits | Offline |
|---|---|---|---|---|
| **Palantir Gotham / Foundry** | Maps many sources into one "ontology" of objects and links | Broad integration, strong access control and audit | [Often $1M+ a year; needs vendor services for setup](https://www.modern-datatools.com/tools/palantir) (third-party review) | Yes, [air-gapped through Apollo](https://www.palantir.com/docs/apollo/core/introduction/index.html) (vendor) |
| **i2 Analyst's Notebook / i2 Analyze** | Desktop link, timeline and network charts; i2 Analyze adds a shared server store. [Sold by IBM to Harris in 2022](https://www.ibm.com/support/pages/node/6513733) | Mature charting, long used in policing | [Windows](https://en.wikipedia.org/wiki/Analyst%27s_Notebook); [about $7,160 a year](https://www.selecthub.com/p/data-visualization-tools/i2-analyst-s-notebook/) (third-party estimate); team features need the server | Desktop yes |
| **DataWalk** | Loads sources into [one store with a knowledge graph](https://datawalk.com/product/), then search, charts and maps | No-code queries; [4.7/5, from about 12 reviews](https://www.g2.com/products/datawalk/reviews) | [Starts from $200,000](https://www.capterra.com/p/172477/DataWalk/), while G2 shows a much lower entry price | Not confirmed |
| **ChapsVision ArgonOS** | Fuses text, images, sensors and open sources with AI | [Role and attribute access control](https://www.chapsvision.com/industry/security-defense/) (vendor) | No public price or independent review found | [Yes, including air-gapped](https://www.chapsvision.com/?p=32740) (vendor) |
| **Maltego** | Graph that grows by running "transforms" against outside data services | Fast open-source research | Value depends on online sources; [free plan has monthly credits](https://www.maltego.com/pricing-plans/); [reported cap of 12 results per transform](https://ethicalhacking.ai/pricing/maltego-pricing) (third party) | Partly |
| **Linkurious Enterprise** | Web interface over an existing graph database, [with alerts that open cases](https://doc.linkurious.com/admin-manual/latest/page.html) | Good alert-to-case flow | [Needs Neo4j, Neptune or Memgraph](https://linkurious.com/blog/linkurious-enterprise-4-0/) and people to run it | Self-hosted server |
| **Gephi** | Imports node and edge tables, applies layouts and metrics | [Free; up to 1M nodes and 5M edges](https://gephi.org/desktop) (project claim) | No cases, profiles, roles or archive; large graphs need more memory | Yes |

## Case management

| Platform | How it works | Strengths | Weaknesses and limits | Offline |
|---|---|---|---|---|
| **CaseFile** | Maltego's manual, offline graph | Simple, no online lookups needed | [No longer a separate product since Maltego Graph 4.8.0](https://docs.maltego.com/support/solutions/articles/15000036759-maltego-products-and-plans); its features moved to the free plan | Yes |
| **SIERRA** | [Evidence, entities, notes and timelines in one case graph](https://phantomhelix.com/product/sierra), saved in local files | Local by default, free for local use (vendor) | Small, young vendor; no independent review found; roles and approvals not confirmed | Yes |
| **Hunchly** | Browser add-on that records each page visited in a case | [Local storage](https://bellingcat.gitbook.io/toolkit/more/all-tools/hunchly), SHA-256 hashes and signatures | Web evidence only; [a hash does not prove that a page was unchanged before capture](https://hunch.ly/resources/Hunchly%20Evidence%20Guide.pdf); videos kept as screenshots | Review yes, capture no |
| **Clio** | Cloud practice management: matters, billing, documents | Broad features and integrations | [Per-user subscription, reported from $49 a month](https://dev.to/zachariahm1/clio-vs-mycase-2026-best-legal-software-for-law-firms-4jlp); no relationship graph | No full offline mode confirmed |
| **MyCase** | Cloud practice management with a client portal | Simpler than Clio | [Per-user subscription](https://www.capterra.com/compare/105428-115613/Clio-vs-MyCase); no relationship graph | No full offline mode confirmed |

## Genealogy

| Platform | How it works | Strengths | Weaknesses and limits | Offline |
|---|---|---|---|---|
| **Gramps** | Desktop database of people, families, events and sources | [Free, private records, GEDCOM, Arabic listed as a language](https://sourceforge.net/projects/gramps) | Family model only; no cases or approvals | Yes |
| **MyHeritage Family Tree Builder** | Desktop tree that syncs with an online account | [Offline tree with no size limit](https://familytreemagazine.com/resources/software/family-tree-builder/) | The same review lists a 250-person online limit on the free tier; matching needs the internet | Partly |
| **Ancestry** | Online tree joined to a very large record collection | Record hints | [Most records need an active subscription](https://www.cancelmanual.com/services/ancestrycom) (third party); trees are kept by the vendor | No offline mode confirmed |

## Presentation and org charts

| Platform | How it works | Strengths | Weaknesses and limits | Offline |
|---|---|---|---|---|
| **Prezi** | Zooms around one large canvas | Holds attention, shows the whole and the detail | No data behind the shapes | [Desktop app, Plus plan or higher](https://support.prezi.com/hc/en-us/articles/360003498653) |
| **Lucidchart** | Diagram editor with data linking | Precise diagrams, org charts | [Free plan: 3 documents, 60 objects each](https://technologyadvice.com/blog/information-technology/lucidchart-alternatives/); advanced data features on higher plans | [Claimed by the vendor](https://www.lucidchart.com/pages/de/lucidchart-vs-miro) |
| **Miro** | Shared online whiteboard | Live teamwork | [Users report that boards do not open without a connection](https://community.miro.com/ideas/offline-mode-925) | No |
| **OrgChart Now** | Builds org charts from HR data | [HR system integrations](https://softwarefinder.com/hr/orgchart) | One hierarchy type; [priced by number of employees](https://g2.com/products/orgchart/pricing); reviewers call administration clunky | Cloud product |

## Data integration and knowledge graphs

| Platform | How it works | Strengths | Weaknesses and limits | Offline |
|---|---|---|---|---|
| **Stardog** | Graph database that can [query other databases in place](https://docs.stardog.com/virtual-graphs/) | Reasoning over linked data | Needs ontology and SPARQL skills; [free cloud tier: 1M edges](https://www.stardog.com/get-started/) | Self-hosting offered |
| **Denodo** | Virtual layer that queries sources without copying them | Less copying, central security | [Speed depends on the sources](https://origin.peerspot.com/products/denodo-pros-and-cons); [one listing is $315,000 for 12 months](https://aws.amazon.com/marketplace/pp/prodview-72jjdrtodig6o) | Self-hosting offered |
| **Snowflake** | Cloud warehouse with separate storage and compute | Easy SQL at scale | [Mainly cloud; on-premises support is new and limited](https://bigdataboutique.com/blog/databricks-vs-snowflake-2026-comparison-d731b5); usage-based cost | No |
| **Databricks** | Lakehouse on cloud object storage | [Any data type, schema evolution, machine learning](https://lakefs.io/blog/snowflake-vs-databricks/) | Needs data engineers; usage-based cost | No |

## Common flaws, and how Mihwar avoids them

| Flaw | Rule in this design |
|---|---|
| **High complexity:** a model must be designed before the first record | One Custom Mode. Records keep whatever columns they arrive with; the user only marks fields as primary or secondary |
| **High cost:** licences, servers, specialists | One browser app on one computer, open libraries, no server to run |
| **Fragmented tools:** graph, cases and archive kept apart | One encrypted store behind every screen |
| **Vendor holds the data** | Data never leaves the machine; the browser blocks outside connections |
| **Automatic matches treated as facts** | Shared values are shown as suggestions; the admin decides what becomes a link |

## The design

```
Files (CSV, JSON, Excel, SQLite, Access, SQL, XML)
   │
   ├── import ──> records with free columns ──> suggested links ──> map and tree
   └── search in place (big files, never copied) ──> attach a row to a person

Data entry form ──encrypted to the admin──> approval queue ──> records
Cases ──archive──> read-only snapshot ──> deep search
```

| Requirement | State | Where it lives |
|---|---|---|
| Single flexible Custom Mode | Done. The program finds the main and secondary fields in the data itself | `utils/mainFields.ts`, `OnboardingWizard`, `SettingsView` |
| Schema-less import and auto-linking | Done for CSV, JSON, Excel, SQLite and Access, up to 1,000,000 rows per table (200,000 per Excel sheet). Larger text files stay on the disk as an encrypted, indexed database (tested with 1,000,000,000 rows of three columns). Parents, children and partners are linked from the name columns | `utils/parser.ts`, `utils/bigDbFormats.ts`, `utils/autoLinker.ts` |
| Interactive map and tree | Done. Tested with 1,000,000 people; it draws at most 150 at a time, around a chosen person, with a choice of family levels | `RelationshipMap` |
| Focus Mode: photo left in Arabic, right in English, details 75% | Done | `FocusDetailView` |
| Full case archive | Done. Reopening a case keeps its snapshot | `ArchiveVaultView` |
| Deep search over live and archived data, with saved history | Done. History keeps the latest 50 searches | `GlobalSearch`, `SearchHistoryView` |
| Admin-only access, isolated entry form, approval queue | Done. Admin only by encryption, not just by hidden screens | `utils/vault.ts`, `DataEntryView`, `ApprovalsView` |
| Offline, no other machines | Done | `vite.config.ts` |

### Deliberate limits

- One admin and one computer. Several admins, or staff on other computers, would need a server, which the local-only rule excludes.
- Staff names on submissions are typed by hand. They are a claim, not proof of identity.
- All workspace data is held in memory while unlocked; a save writes only the parts that changed. One million people were tested and took about 1.5 GB. Larger sets stay on the disk as large databases, and only the people you choose come into memory.
