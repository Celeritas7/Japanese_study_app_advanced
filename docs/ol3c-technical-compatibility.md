# OL-3C Technical compatibility preparation

Status: repository-only candidate. Deployment, activation and hosted authorization remain on HOLD.
Base: `9dc3ecf44371d26891ee4e883eada84140fbf3e4`.

## Reachable source

`index.html` mounts `js/app.js?v=37`, which imports `js/data.js` → `js/data/index.js` and the entity modules in `js/data/`. Its render/event modules and `js/handlers/` use the same SDK client passed by the application. `anime-reader.html`, `script-reader.html`, `data-manager.html` and `kanji-stories.html` are separate linked entrypoints. The last now loads the existing `js/kanji-stories.js` as a module, removing a duplicate reference to a nonexistent root-level file.

All five entrypoints use the same Technical project and the verified client adapter. Their SDK CDN version is pinned to 2.120.0. Existing project-specific Auth storage and Google sign-in are retained. No account ID, admin mapping, enrollment or public-content decision is introduced. The former hardcoded guest identity is removed; it cannot be used as an authorization substitute.

| Exact Technical objects | Reachable callers and existing use |
| --- | --- |
| `japanese_user_markings`, `japanese_marking_categories` | `js/data/markings.js`; markings/category reads and updates; script-reader marking reads |
| `japanese_self_study_topics`, `japanese_self_study_words` | `js/data/self-study.js`; own-topic/word reads and additions |
| `japanese_daily_activity`, `japanese_user_reviews` | `js/data/activity.js`, `js/data/srs.js`; activity mirror/read and review read |
| `japanese_unified_words`, `japanese_unified_word_books` | `js/data/words.js`, main app, script-reader, story panel, data-manager; words/book reads and existing editor writes |
| `japanese_unified_sentences`, `japanese_unified_word_sentences` | `js/data/sentences.js`, main handlers, data-manager; reads, ratings, links and existing editing/deletion flows |
| `japanese_word_groups`, `japanese_word_group_members`, `japanese_group_study_log` | `js/data/relations.js`, main app, data-manager; reads, groups/membership editing and user study-log writes |
| `japanese_kanji_story_groups`, `japanese_kanji_stories`, `japanese_kanji_similar_groups` | `js/data/stories.js`, `js/data/similar.js`, story panel, data-manager; reads and existing editing flows |
| `japanese_story_alerts`, `japanese_word_alerts` | `js/data/stories.js`, main alert handlers, story panel and data-manager; submission/read/resolution |
| `japanese_scripts`, `japanese_script_words` | script-reader; own scripts and script-word links |
| `japanese_anime_subtitles`, `japanese_anime_scenes`, `japanese_anime_words`, `japanese_kana_exceptions` | anime-reader; subtitle/scene reads and existing corrections, own saved words and kana exceptions; data-manager consumes/promotes anime words |
| `japanese_vocabulary` | anime-reader and story panel vocabulary lookup |
| `japanese_kanji_story_drafts`, `japanese_kanji_group_proposals`, `japanese_kanji_components` | story panel; reads, draft/proposal review and component editing |
| `japanese_sentence_attempts` | data-manager review history read/insert |

This is a source dependency inventory, not a hosted schema/grant inventory. Joined tables, exact policies, sequences/default privileges and any server dependencies require consolidated server review.

## Client fencing and preservation

The adapter verifies the current confirmed non-anonymous Technical user with `getUser(token)`; cached `getSession()` is not authorization. SDK builders capture a private session-generation marker at creation, before asynchronous bearer selection. Japanese additionally requires an active explicit mutation lease; both private markers are removed before transport. Explicit logical leases pin the initial/paginated loaders across awaits. Buffered responses are checked before exposing data. Auth events fence A→B→A changes, and a silent token/account change is detected at the next session check.

A verification failure or HTTP 401/403 closes private presentation even if the SDK does not emit an Auth event. Sign-out holds presentation before the remote acknowledgement. The pending hold requires deliberate sign-in/resume. The adapter never falls back to anonymous credentials, switches projects, retries mutations, clears local storage or enrolls a user. `db.retry: false` also disables the pinned SDK's idempotent read retries.

Legacy `relationsStudied`, `study_session`, `srs_session`, `practice_DATE` and the old unowned story-master cache remain unchanged in storage. They are not assigned to the next signed-in user or automatically mirrored to a server. New study/SRS/practice keys and new story-master cache use the exact verified UID in a separate namespace. The former automatic deletion of older practice keys is removed. Unknown legacy ownership remains a separate owner decision; this candidate does not import those records. Account-local session expiry/reset applies only to the new account namespace.

At an identity boundary the main app captures actual unsynced form inputs and both live handwriting canvases before replacing its DOM. These snapshots remain in memory under the departing verified UID; repeated boundaries append snapshots instead of replacing earlier work. Active draft strings, drawings, private selections and results are cleared before another account can render, and body-appended word/group previews are removed. SRS restoration also clears cached drawing data. These held draft snapshots are not uploaded or automatically restored and do not yet have a reconciliation UI; keep the tab open for their review. This limitation is separate from the durable write receipts below.

## Explicit remaining holds

This candidate is not a release attestation. Main Study markings, personal topics/words, group study-log changes and activity mirrors are prepared as bounded writes: each captures the original verified owner, retains exact intent, uses one logical lease, and requires returned rows matching that owner, target and written values. Marking/group timestamps are checked as the same instant; inserted topics/words also require a returned record ID. Deletion requires a matching returned deleted row; an empty array does not establish absence or a successful change. A missing representation, wrong row, lost acknowledgement or zero-row mutation is not shown as saved. Known local state and the original receipt remain held when a deletion is unconfirmed. UI changes occur in the same continuation as the final lease assertion.

Before dispatch each attempt is persisted under its own `ol3c:japanese-study:pending-write:v1:` key with the exact original UID, target and payload. Unresolved receipts are loaded after reload and before subsequent writes; another proposal for an unresolved owner/target is retained and held. No automatic replay or account reassignment occurs. Missing, corrupt or quota-blocked retention prevents dispatch and leaves the proposed edit in memory. Corrupt receipts and all legacy keys remain unchanged. A receipt is removed only after semantic confirmation and the final identity check. Reconciliation remains a pre-activation gate; this local receipt journal does not claim server idempotency or atomic coordination of simultaneous cross-tab writes.

All other content editing is explicitly held in this candidate. This includes main content hints/sentence edits/alerts/group additions, data-manager imports/promotion/link/delete/provider flows, story-panel draft/group approvals, anime corrections and saved-word edits, and script-reader mutations. A visible notice explains the hold. Capture-phase guards stop their mutation controls before old callbacks can clear forms, spend provider credits, dispatch or show success; main method entrypoints also return a hold before changing state. Read/navigation and local draft input remain available. A transport gate independently refuses every mutation lacking an active explicit operation lease. Reopening these controls requires conversion and adversarial tests for each bounded workflow within OL-3C; it is an explicit compatibility gate before activation, not an assumption that the old callbacks are safe. Existing client-side admin checks remain presentation rules, not server authorization.

`js/ghost_test.js` contains a separate bare REST Japanese-source reader but is not imported or mounted by the current entrypoints. Archived `Temp/` and numbered/historical `js/` copies are not part of the current entry graph and were not changed. Any deployment routing to a dormant copy must be inventoried separately before enforcement.

`js/rmSession.js` is a reachable General_apps roadmap RPC integration. It is explicitly unchanged because General_apps is out of the authorized scope. `data-manager.html` retains the existing direct Anthropic source path but its action is runtime-held with the other advanced editor controls. No provider request was made, no key was changed and no additional expenditure was authorized. This provider flow is not part of the validated Technical transport.

Private identities and public/private content classification are separate owner approvals. No policies, grants, RPCs, SQL migrations, accounts or hosted records were changed. Existing deployed access remains unchanged. The branch disables Vercel Git deployment; any publishing commit must include `[CF-Pages-Skip]`.

## Validation

Run `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`, and `npm run check:source`. The validation-only dependency pins the same 2.120.0 SDK as the browser CDN.

The 43 protocol and source-runtime tests cover verified identity, wrong project/key/endpoint, delayed stale responses, token rotation, uncertain writes, explicit sign-out hold, verification and HTTP rejection without Auth events. Account-local tests retain unknown legacy bytes and isolate A/B sessions. Source checks parse the five HTML entrypoints, 36 reachable local modules and four inline scripts without executing code or using hosted services. The adapter shares the Chinese/Burmese base and adds the Japanese opt-in active-mutation-lease requirement; those other candidates are unchanged. Installed-SDK tests exercise actual 2.120.0 builder generation capture, silent account change, original-lease RPC construction and single-dispatch mutation failure. Releasing an operation during asynchronous verification prevents dispatch; releasing it after dispatch prevents a delayed response from being confirmed.

Tests invoke shipped main handlers to verify successful semantic confirmation for all five supported write paths, stale A responses after B signs in, wrong-owner/target/value/timestamp and zero-row rejection, exact pending intent, and duplicate topic-insert refusal after reload. Both marking/group deletions confirm matching returned rows, retain known state and durable intent on empty results, and refuse unresolved repeat dispatch. Quota/corrupt-receipt cases prove zero dispatch without erasing retained work. Actual auth-boundary cleanup tests check live ink and unsynced form retention, active field/selection clearing, and removal of body previews; B's SRS restore cannot reuse A's cached drawing. A captured data-manager delete proves zero dispatch, no false success and no draft removal; a direct main editor action is also held before touching data.
