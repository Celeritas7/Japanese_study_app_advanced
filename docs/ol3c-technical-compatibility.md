# OL-3C Technical compatibility preparation

Status: repository-only candidate. Deployment, activation and hosted authorization remain on HOLD.
Base: `9dc3ecf44371d26891ee4e883eada84140fbf3e4`.
This continuation starts from the existing draft candidate `0978877ef2bd4e25a69069af05a17a4e0877a85b`; it does not authorize merging or activation.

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

The main app captures actual unsynced form inputs and handwriting on input, stroke completion, navigation, page exit and identity boundaries. `draft-recovery.mjs` appends independent original-owner variants under `ol3c:japanese-study:draft:v1:UID:UUID`; it never replaces an earlier variant or adopts an unowned legacy key. Identical repeated snapshots in the same running instance are deduplicated. Explicit canvas Clear keeps the preceding ink and records the blank result as a separate variant. If browser storage fails, the variant remains in memory and a notice asks the learner to keep the tab open and export it. Unreadable records remain unchanged.

The main **Review retained work** panel shows the freshly verified original account's text, handwriting and unconfirmed write receipts. Text is selectable; drawings can be downloaded individually; **Export all retained work** produces a local JSON bundle including every readable variant and pending proposal for that account. Reviewing or exporting rechecks `getUser` through an operation lease. No server upload, automatic replay, receipt deletion, account adoption or automatic draft restoration occurs. If fresh verification is unavailable, private review/export stays held and the local bytes remain retained. This is a recovery/export surface, not an automatic server reconciliation mechanism.

At an identity boundary active draft strings, drawings, private selections/results and the recovery view are cleared before another account renders, and body-appended word/group previews are removed. SRS restoration clears cached drawing data. Within the same verified owner and exact editor context, ordinary rerenders retain current form values and live ink. Save completions close a form only while its original fields and target still match; a newer typed draft remains active.

## Prepared main operations and remaining holds

This candidate is not a release attestation. Main Study markings, personal topics/words, group study-log changes and activity mirrors are prepared as bounded writes: each captures the original verified owner, retains exact intent, uses one logical lease, and requires returned rows matching that owner, target and written values. Marking/group timestamps are checked as the same instant; inserted topics/words also require a returned record ID. Deletion requires a matching returned deleted row; an empty array does not establish absence or a successful change. A missing representation, wrong row, lost acknowledgement or zero-row mutation is not shown as saved. Known local state and the original receipt remain held when a deletion is unconfirmed. UI changes occur in the same continuation as the final lease assertion.

Before dispatch each attempt is persisted under its own `ol3c:japanese-study:pending-write:v1:` key with the exact original UID, target and payload. Unresolved receipts are loaded after reload and before subsequent writes; another proposal for an unresolved owner/target is retained and held. No automatic replay or account reassignment occurs. Missing, corrupt or quota-blocked retention prevents dispatch and leaves the proposed edit in memory. Corrupt receipts and all legacy keys remain unchanged. A receipt is removed only after semantic confirmation and the final identity check. Reconciliation remains a pre-activation gate; this local receipt journal does not claim server idempotency or atomic coordination of simultaneous cross-tab writes.

Editable topic, personal-word, story-alert and word-alert creation use stable per-owner create targets. Same-owner receipts with the preceding `topic:`, `self-word:`, `story-alert:` and `word-alert:` prefixes also hold a new proposal in that family without rewriting any original receipt. Changing the name, kanji, alert type or other form fields after uncertainty cannot bypass the hold. Confirmed creations release it; unrelated targets and another owner's receipts remain independent. The fresh proposal is retained before older receipts are read, so malformed older bytes still cause zero dispatch while the newer proposal remains durable when its own storage write succeeds. A quota failure retains that proposal only in memory.

The continuation prepares these additional main entrypoints through the same receipt/lease boundary. The receipt owner is the verified actor; existing shared-content records do not gain a guessed `user_id` or new ownership interpretation.

| Main action | Prepared behavior and confirmation |
| --- | --- |
| `updateHint` | Updates one unambiguous known word ID/kanji, compares the prior hint in the mutation filter, and confirms the exact returned hint. |
| `rateSentence` | Updates the known word/sentence link ID with the intended toggle value; a prior-rating filter prevents overwriting a concurrent change. |
| `verifySentence` | Changes one known sentence status with a prior-status filter; returned ID/status must match. |
| `linkSentence` | Inserts one existing word/sentence link using the original verified UID already required by the legacy contract; confirms returned ID, both targets and UID. |
| `addWordToGroup` | Confirms membership for an unambiguous word and known group. A word absent from the loaded cache is looked up under the original lease; one fixed-shape insert is permitted only when that lookup is empty. The returned word ID must be durably checkpointed before any membership request. Membership insertion requires its exact returned ID, targets and sort order; a freshly read existing membership is preserved without another insert or order change. |
| `saveUnknownWord` | Verifies an exact existing kanji match or performs one fixed-shape insert. Ambiguous matches and schema errors stay held; the former mutation fallback retry is not used. |
| `submitStoryAlert`, `submitWordAlert`, `requestMissingStory` | Inserts the original account's exact target/type/comment/source and confirms returned record ID, UID and fields. |
| `submitNewSentence` | Retains full create/link intent, verifies the returned sentence, durably checkpoints its ID before linking under the same original lease, then verifies and checkpoints the returned link. Only both confirmed steps can complete the UI. |

Sentence create/link is not a server transaction. A lost or wrong representation, account switch, or failure to durably retain the returned ID leaves the parent intent unresolved; no follow-up is sent under another account and no automatic retry occurs. The stable original-owner target `new-sentence:create` holds further sentence creation after reload even if the submitted text or target changes. Each newer proposal remains separately retained. Step checkpoints retain the returned IDs and exact original inputs for manual comparison/export. If only the level, target word or other entered fields change while the old save is pending, the new draft stays open.

The main relation form's combined word/membership preparation preserves the preceding word fields (`kanji`, `hiragana`, `meaning_en`, `hint`, `jlpt_level`) and membership fields (`group_id`, `word_id`, `sort_order`). It adds no database owner/source column or mutation fallback. One original-owner operation covers the exact word lookup, optional word insertion, membership lookup and optional membership insertion. Immutable local checkpoints retain the acknowledged word and membership IDs before the next stage or UI completion. Ambiguous matches, missing/wrong representations and storage failure keep the parent intent unresolved. An empty membership mutation response never confirms success; an existing-membership no-op instead requires a separate matching read under the original lease.

Unresolved compound attempts share the owner-local `group-word:create` target. Changed text or selected group cannot replay that uncertain creation after reload. An exact pending `ensure-word:` receipt also holds the new attempt, and an existing exact `group-member:` receipt prevents its membership stage. Loading the created word after interruption cannot bypass the parent through the known-word path: that path checks original kanji and the checkpointed returned word ID, including a later rename or another selected group. Older receipt bytes remain unchanged, and each new proposal is retained separately. Unrelated known words and another verified owner remain independent. Only complete acknowledgement updates the visible caches; a later group view or edited input is not rerendered by the earlier save. These client stages do not supply a server transaction, uniqueness guarantee, ownership classification, or automatic reconciliation/replay.

Main tag add/remove and bulk sentence/link operations remain held before side effects. The tag path requires a verified array-column/conditional-update contract to prevent concurrent-edit loss. The old main bulk-linker implementation remains outside the current event wiring, which moved that workflow to the manager. Data-manager imports, promotion, links, deletion and provider flows, story-panel approval/editing flows, anime correction/administration and the remaining unsupported editor paths retain their holds. Script unknown-word creation/linking is now prepared as described below. A visible notice explains the remaining controls. Capture-phase guards stop held mutation controls before old callbacks can clear forms, spend provider credits, dispatch or show success; held main methods also return before changing state. Read/navigation and local draft input remain available. A transport gate independently refuses every mutation lacking an active explicit operation lease. Reopening a held workflow requires its bounded conversion and adversarial tests within OL-3C. Existing client-side admin checks remain presentation rules, not server authorization.

## Prepared script and anime reader operations

`linked-study-writes.mjs` applies the existing receipt journal and original-owner lease to the bounded linked-reader writes below. The capture guards now allow only these converted controls and the prepared main controls; manager/story holds and the blanket form-submit guard remain in place. The later bounded Script Reader unknown-word conversion is described below.

| Linked action | Prepared behavior and retained limits |
| --- | --- |
| Single script creation | Retains the exact title/category/content/question before a single insert; requires the original UID, returned ID and all original fields. |
| Bulk script creation | Retains every proposed row and original raw text, sends one array insert, and requires a complete matching set with distinct returned IDs. Missing/partial results stay unconfirmed. |
| Script update/delete | Reads the exact ID under the original UID, compares original content/metadata, then mutates that same owned target and requires its matching returned representation. An empty delete does not remove known local state. The read comparison is not atomic CAS. |
| Existing script-word link/removal | Reads the original owned parent and preserves the existing `script_id,word_id` contract without inventing a child owner column. The matching returned child row is required. Final parent/child policies and concurrency remain server review items. |
| Anime saved-word upsert/removal | Preserves the original UID, canonical base form and existing metadata/conflict contract. Matching returned rows are required before changing saved state. Inflected/alias tokens are cleared by the verified saved row's canonical base form. |

Single and bulk script creation share the stable original-owner target `script:create`. Any unresolved creation conservatively holds later single/bulk proposals for that owner, including edited text, mode changes and reload. Both proposals remain available for review; changing the text cannot cause an uncertain original creation to be sent again. A fully confirmed creation releases its hold. This is a local retention rule, not a server idempotency guarantee or a cross-tab transaction.

The linked readers capture actual visible form fields before navigation, rerender and identity clearing. The anime reader also retains locally imported subtitle text under the account that selected the file, even when its read completes after an account change. Their **Retained work** surface provides freshly verified, owner-only text review and local JSON export through the same durable recovery module. Late verification failure from A cannot close B's newly verified review. No draft is adopted, uploaded or replayed. Quota failures retain the new variant only in the current tab and show a notice to keep the tab open and export.

Script pagination and word/marking loads buffer results under one original-owner lease. Anime episode and scene reads share one lease. Owner and navigation/request fences prevent delayed script-open, catalog, episode or file-import continuations from repainting a newer account or workflow. Canceling navigation clears the old loading state. New anime bookmarks use an exact UID suffix; the previous unowned bookmark keys remain untouched and are not adopted.

`js/ghost_test.js` contains a separate bare REST Japanese-source reader but is not imported or mounted by the current entrypoints. Archived `Temp/` and numbered/historical `js/` copies are not part of the current entry graph and were not changed. Any deployment routing to a dormant copy must be inventoried separately before enforcement.

`js/rmSession.js` is a reachable General_apps roadmap RPC integration. It is explicitly unchanged because General_apps is out of the authorized scope. `data-manager.html` retains the existing direct Anthropic source path but its action is runtime-held with the other advanced editor controls. No provider request was made, no key was changed and no additional expenditure was authorized. This provider flow is not part of the validated Technical transport.

Private identities and public/private content classification are separate owner approvals. No policies, grants, RPCs, SQL migrations, accounts or hosted records were changed. Existing deployed access remains unchanged. The branch disables Vercel Git deployment; any publishing commit must include `[CF-Pages-Skip]`.

## Script Reader same-account continuation preservation

Confirmed single and bulk script creations, script edits/deletions and existing
word-link saves/removals update only the original verified owner's cache. Their
UI continuations additionally compare the initiating view, navigation revision,
folder, selected script, add mode, popup identity and exact live form fields.
An older completion cannot dismiss a newer form or popup or rerender over its
typed work. A completed deletion may leave a newer unsaved edit visibly open
with the original cache row removed; its text remains available for local
recovery and a new save cannot silently recreate the deleted row. Captured
script drafts now retain the add mode and popup word/surface context as well as
the previous view and script identifiers. Original receipts and server write
contracts are unchanged.

The added shipped-handler regressions delay acknowledgements during new input,
mode changes, navigation, deletion and word-popup replacement. The subsequent bounded unknown-word conversion described below retains the
original source shape. Neither correction establishes server concurrency
guarantees or approves content.

## Script Reader unknown-word creation and linking

The original `script_tap` word insert and existing `script_id,word_id` link
upsert now run within one verified original-owner operation. The exact owned
script is read before any word mutation and rechecked before linking. An exact
existing kanji row can be reused only if its nonempty requested fields match;
ambiguous or conflicting rows stay held, with no fallback schema or guessed
owner column. The word ID and exact link are each checkpointed in the original
receipt before further dispatch or UI success. A separate stable
`script-word:create` family holds changed input and script retries. Earlier
shared-word/group/link receipts hold conflicting proposals; an unresolved
compound receipt also fences corresponding known-word links and main word/group
creation. Until an acknowledged word identity exists, known-link attempts are
conservatively held for that original owner. Other owners and unrelated known
words with a distinct acknowledged identity are not reclassified. Original
receipt bytes are never rewritten by later proposals. The existing recovery
export includes the checkpointed receipt. Completion uses the prior view and
live-form fence. Local storage and read comparisons do not establish a server
transaction, uniqueness, cross-tab idempotency or final server authorization.
The capture guard now permits the converted button; all other existing held
editor controls and the submit guard remain. Fictional SDK regressions exercise
the shipped handler, existing-row reuse, wrong/changed parent, wrong word,
lost/empty/wrong link acknowledgement, quota failures, reload conflicts,
account changes, and newer input preservation.

## Validation

Run `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`, and `npm run check:source`. The validation-only dependency pins the same 2.120.0 SDK as the browser CDN.

The protocol and source-runtime tests cover verified identity, wrong project/key/endpoint, delayed stale responses, token rotation, uncertain writes, explicit sign-out hold, verification and HTTP rejection without Auth events. Account-local tests retain unknown legacy bytes and isolate A/B sessions. Source checks parse the five HTML entrypoints and their reachable local modules/inline scripts without executing code or using hosted services. The adapter shares the Chinese/Burmese base and adds the Japanese opt-in active-mutation-lease requirement; those other candidates are unchanged. Installed-SDK tests exercise actual 2.120.0 builder generation capture, silent account change, original-lease RPC construction and single-dispatch mutation failure. Releasing an operation during asynchronous verification prevents dispatch; releasing it after dispatch prevents a delayed response from being confirmed.

Tests invoke shipped main handlers to verify successful semantic confirmation for all five supported write paths, stale A responses after B signs in, wrong-owner/target/value/timestamp and zero-row rejection, exact pending intent, and duplicate topic-insert refusal after reload. Both marking/group deletions confirm matching returned rows, retain known state and durable intent on empty results, and refuse unresolved repeat dispatch. Quota/corrupt-receipt cases prove zero dispatch without erasing retained work. Actual auth-boundary cleanup tests check live ink and unsynced form retention, active field/selection clearing, and removal of body previews; B's SRS restore cannot reuse A's cached drawing. A captured data-manager delete proves zero dispatch, no false success and no draft removal; a direct main editor action is also held before touching data.

The complete candidate passes **130 tests**, and the source check parses **40 reachable local modules and four inline scripts**. New shipped-handler cases cover exact representations for the converted edits, prior-value conflicts, silent account changes, an alert's newer typed draft, fixed-shape word creation without fallback replay, two-step success, partial link failure/reload, checkpoint quota failure, and an account boundary between acknowledged creation and linking. Separate delayed-response cases retain a newer JLPT level or word target. The actual input/drawing/Clear listeners preserve ink and blank variants after reload; main review/export actions reverify and filter receipts to the exact owner. Recovery tests cover independent variants/tabs, quota-held memory, malformed conflicting-owner records, stale publication, escaped text and local-only PNG previews. Twelve additional regressions cover all four edited-form create families across reload, unchanged historical receipt bytes, owner/target independence, later confirmed creations and corrupt/quota-held new proposals.

Eighteen further shipped-handler regressions cover the combined relation flow: complete creation, exact existing-row reuse, ambiguous identity, wrong word/membership data, empty or lost membership acknowledgement, both checkpoint storage failures, original intent quota failure, changed text/group retries, exact earlier receipt retention, and silent account change between stages. Reloading a partially created word, or loading its renamed row and selecting another group, still causes zero replay; unrelated known words and other owners remain usable. A delayed word response continues only for the captured group and cannot rerender the newer group view. Existing tag/bulk/manager hold tests remain in place.

The 24 linked-reader tests execute the actual inline handlers and shared modules with the installed SDK and intercepted fictional transport. They cover script ownership/semantic acknowledgement, incomplete bulk results, changed original rows, uncertain deletion, canonical inflected-word removal, quota failure, original-owner child links, changed-content create retries, account boundaries, late reads/imports, recovery publication and legacy bookmark preservation. Five capture-listener tests verify that the prepared controls actually reach their handlers and the remaining held controls preserve drafts without dispatch. These are source-runtime/DOM fixtures; they do not claim a full-browser or hosted compatibility run.
