## US-6: Archive Completed Changes [P0]

As a developer using Prospec,
I want to discover pending changes and archive selected changes via `/prospec-archive`,
so that `.prospec/changes/` stays clean, the SDD lifecycle closes correctly, and an audit trail accumulates.

**Acceptance Scenarios:**
- WHEN running `/prospec-archive` THEN the Entry Gate checks verified status and knowledge sync, and upon passing publishes the complete bundle at the CLI-reported canonical archive location; the committed spec-history copy remains in the source trust zone
- WHEN archiving completes THEN generate summary.md (knowledge sync is enforced by the Entry Gate; the service layer does not auto-trigger knowledge-update/raw-scan)
- WHEN Feature Spec Sync THEN read delta-spec ADDED/MODIFIED/REMOVED and merge into `specs/features/` (Replace-in-Place)
- WHEN Feature Spec Sync writes a Change History row THEN its Change column is the archived change's name, never a fixed placeholder
- WHEN Feature Spec Sync completes THEN sync the `## Feature Map` section of `specs/product.md` (the rest of that authored file is preserved)
- WHEN archiving completes THEN summary.md (and its committed `_archived-history` copy) carries a `## Review & Verify` section, so the audit trail carries review/verify evidence and does not evaporate with the gitignored bundle
- WHEN executing the deterministic mutations THEN `prospec archive <name...>` performs them (previewable with `--dry-run`), and the skill keeps only the judgment work (Entry Gate, Review & Verify summary, REQ semantic graduation)

Registered-slice write and history placement follow REQ-SERVICES-018 in [US-7](./us-7.md).

### Behavior Specifications

#### REQ-TYPES-010: ChangeStatus Archived Support
`archived` is a valid ChangeStatus value.
- WHEN the lifecycle type is read, THEN abandoned is also a valid terminal value, owned by the abandon command rather than successful archive.

#### REQ-SERVICES-010: Archive Service (spec-history destination correction)
- WHEN archiving in a linked worktree, THEN the complete bundle uses REQ-LIB-104 history roots and REQ-LIB-105 transfer, while spec writes remain in the executing project; subsequent summary edits and finalize use that same canonical bundle.

#### REQ-TEMPLATES-010: Archive Skill Template (explicitly lists the spec-history copy step)

#### REQ-SPEC-013: Product Spec Feature Map Sync
After archive Feature Spec Sync completes, prospec syncs the Feature Map of `specs/product.md` — it never rebuilds the file. product.md is a human-authored PRD entry with one machine-owned region.
- WHEN Feature Spec Sync completes, THEN the Feature Map sync is triggered
- WHEN syncing, THEN frontmatter is read from every Feature Spec in `features/`, and only `status: active` specs are listed
- WHEN the sync completes, THEN Feature Map links match the current Feature Spec files
- WHEN `specs/product.md` already exists, THEN only the `## Feature Map` section is rewritten and `last_updated` refreshed; all other content is preserved
- WHEN `specs/product.md` does not exist, THEN it is bootstrapped with every section `product-spec-format` requires, unknown content marked with a recognizable TBD placeholder
- WHEN previewing with `--dry-run`, THEN the planned detail distinguishes bootstrap from splice, names what the splice will touch, and reports a refusal (unclosed fence) as a planned non-mutation
- WHEN post-judgment archive finalize runs, THEN it refreshes the Feature Map from the current feature-spec statuses through the same product writer and preservation/decline decision used by archive.

#### REQ-TEMPLATES-126: Archive Summary Review & Verify Section
archive-format defines a `## Review & Verify` section between Completion and Knowledge Update (quality grade, critical/major counts + findings excerpts, quality_log digest), so the committed summary carries the review/verify evidence collected in the change bundle.
- WHEN defining the format, THEN §6 is placed after Completion and before Knowledge Update, listing three categories: grade / criticals-majors + findings excerpts / quality_log digest
- WHEN there is no review round or quality_log is empty, THEN mark it faithfully (Unverified / no review round), never fabricate
- WHEN a backfilled/reconstructed entry, THEN attach a `Source` provenance bullet to distinguish reconstructed evidence from live capture
- WHEN describing the committed archive summary, THEN the reference does not claim that no other per-change record can be version-controlled

#### REQ-TEMPLATES-127: Archive Phase 2 Writes the Review & Verify Section
prospec-archive Phase 2 aggregates from metadata.yaml `quality_log` / `review.md` / verify report and writes the `## Review & Verify` section; the Phase 2 Gate checks its presence; a NEVER forbids producing a summary missing this section; Phase 3's existing `_archived-history` copy lands this section alongside the summary.
- WHEN Phase 2 produces the summary, THEN write this section from quality_log/review.md/verify report (mark faithfully when the source is missing, do not fabricate)
- WHEN the summary lacks a `## Review & Verify` section, THEN the Phase 2 Gate does not pass, a NEVER blocks it
- WHEN describing the archive summary and its committed copy, THEN the skill states what each carries without claiming exclusive storage or assuming every downstream project ignores its change bundle
- WHEN Phase 2 gathers or edits archive artifacts, THEN it uses the CLI-reported canonical bundle location rather than constructing a path under the current worktree.

#### REQ-TESTS-041: Review & Verify Contract Assertions
`skill-format.test.ts` pins, with section-scoped + negative assertions, the archive-format §6 format section, the prospec-archive Phase 2 write step/Gate/NEVER, and the promotion-format `_archived-history` evidence indicators; fenced-`## ` truncation-aware, mutation-verified.
- WHEN contract runs, THEN assertions are section-scoped; removing any target token → turns red

#### REQ-SERVICES-064: archive.service does not auto-trigger knowledge-update / raw-scan
`archive.service.execute()` does not auto-trigger `executeKnowledgeUpdate` (→ `updateIndex`) or `generateRawScan` after archiving — the auto knowledge-update's `updateIndex` would wipe the curated `index.md` table. This holds with the `prospec archive` CLI entry in place (REQ-CLI-024): the command runs only the archive mutations. Knowledge sync is enforced by the `/prospec-archive` skill Entry Gate, and the module README is folded in at the verify S/A commit; the skill performs those steps, never the service. `ArchiveResult` does not include `knowledgeUpdated`/`knowledgeWarnings`/`rawScanRefreshed` (`generateProductSpec`/`syncFeatureMap` are retained).
- WHEN `execute()` finishes archiving, THEN it does not call `executeKnowledgeUpdate`, does not call `generateRawScan`
- WHEN inspecting `ArchiveResult`, THEN it does not include knowledgeUpdated/knowledgeWarnings/rawScanRefreshed fields
- WHEN inspecting the prospec-archive skill template, THEN there is no reverse claim of a "service auto-triggers knowledge-update/raw-scan safety net"

#### REQ-CLI-024: `prospec archive` command with dry-run preview and post-judgment `finalize`
The CLI delegates archive and post-judgment finalize to archive.service. Finalize plans the summary copy to spec history, reconciles counters using the existing spec reader and attempts the product Feature Map refresh after semantic graduation. A positive-to-zero reconciliation remains refused unless the feature is explicitly marked status: deprecated. Counter derivation, registered-slice reading, history identity/readiness guards and product preservation remain owned by their existing helpers. Refused reconciliations stay visible on stderr under quiet without changing exit status; product declines follow REQ-CLI-033.
- WHEN a named verified change passes admission and its archive transfer completes, THEN its canonical bundle has a summary scaffold, archived status and date. The service returns archivePath and archiveIdentity on success. Mechanical Feature Spec sync follows the applicable routes. Shared sync can still decline or fail after publication. Successful product sync bootstraps a missing file or updates the existing product's Feature Map while preserving other authored content. In an existing file it refreshes last_updated only when the frontmatter already contains a recognized last_updated field. Feature-map bootstrap remains no-clobber.
- WHEN either command returns a dry-run plan, THEN normal output lists its planned actions and the command writes no project files.
- WHEN the finalize summary check finds no `## Review & Verify` marker in summary.md, THEN it refuses. The marker alone does not establish semantic review.
- WHEN a feature spec is not explicitly marked status: deprecated, its declared counter is above zero and the body-derived count is zero, THEN that file is not rewritten and the refusal is reported on stderr with the field named, under `--dry-run` and under `--quiet` too
- WHEN a reconciliation was refused, THEN the run does not also claim the counters are already consistent
- WHEN no name is given outside pending discovery, THEN the command exits with an error; an unknown name reports `not found` with a pointer to `prospec status`
- WHEN spec-sync preserved a REQ body instead of replacing it (REQ-SERVICES-072), THEN the command lists those REQs as the graduation worklist — under `--dry-run` too
- WHEN formatting output, THEN repo-derived strings pass `sanitizeTerminal()`; skipped/refused/not-found are failure-class output on stderr, each driving exit 1 and visible under `--quiet`
- WHEN archive or finalize reports a bundle path, THEN it identifies the actual canonical location resolved by REQ-LIB-104; archive also returns its exact archiveIdentity and source-project spec history remains the committed summary destination.
- WHEN archive finalize receives --bundle <identity>, THEN it selects that safe canonical identity matching the supplied change name, applies readiness checks and refuses a known source-origin mismatch.
- WHEN finalize receives only a change name, THEN it selects a unique source-matching candidate; unknown-origin legacy candidates are accepted implicitly only when the whole same-name set has one entry. Ambiguity or a solely foreign-origin match refuses with guidance to use the exact --bundle in the original source project.
- WHEN a feature is explicitly marked status: deprecated, THEN finalize may write body-derived zero counters; no counter is supplied by the caller.
- WHEN a feature is marked deprecated and finalize successfully writes the product map, THEN the generated list excludes the deprecated feature.
- WHEN `archive --pending --dry-run` runs alone as a selection mode, THEN show the read-only pending diagnostics of REQ-SERVICES-137. Reject `--pending` without `--dry-run` or combined with names, `--allow-incomplete` or `finalize` before any writes.
- WHEN named archive receives repeatable `--merged <name>=<full-oid>`, THEN reject malformed, duplicate or unselected mappings and combinations with pending discovery or finalize before mutation. For valid mappings report target, scope, separate review and test decisions, reasons and next steps in preview and execution under existing output rules.

#### REQ-SERVICES-071: archive.service dry-run mode and refusal reporting
Archive and finalize dry-run modes execute the same planning and refusal decisions as real execution without writing files or directories. Finalize's current mutation set includes finalized history, counter reconciliation and the product Feature Map refresh. Existing claim, source/history readiness, input recheck, transfer recovery and per-file refusal semantics remain in force; a refused reconciliation or declined product sync plans no mutation for that target.
- WHEN running either flow with `dryRun`, THEN the filesystem is byte-identical before and after (directories included), and a subsequent real run with the same effective inputs for that item performs exactly the predicted mutations (both directions, replay equivalence)
- WHEN a named change exists but is not `verified`, THEN the result carries `refused` with its status and reason; a nonexistent name lands in `notFound`
- WHEN terminal transfer fails, THEN preserve recoverable work under REQ-LIB-105 and report the error. Include the available operation phase and recovery paths for structured history failures. Do not claim an unverified rollback.
- WHEN a reconciliation is refused, THEN dry-run reports it exactly as the real run does and plans no mutation for that file
- WHEN archive or finalize resolves a shared bundle, THEN dry-run uses the same canonical destination and readiness checks without claiming a writer lock; finalize requires transfer completion before modifying the canonical summary or source specs.
- WHEN finalize previews or executes product synchronization, THEN it uses the shared product decline decision, reports the same outcome in both modes and applies the same preservation boundaries.
- WHEN finalize rechecks its bundle, configuration and spec inventory under the writer claim, THEN a mismatch refuses before writing summary, spec history or counters.
- WHEN an earlier batch item changes effective inputs, THEN apply REQ-SERVICES-137 before later writes. Preview judges later items against current inputs and may predict creation of the features directory for shared synchronization.

#### REQ-TEMPLATES-159: archive skill delegates deterministic mutations to the CLI
The archive skill delegates deterministic mutations to archive and its post-judgment finalize command, using dry-run previews and the exact returned bundle identity. Its judgment work includes semantic REQ/Story graduation, explicit feature retirement and curated index decisions. Finalize owns counter reconciliation and the post-graduation product refresh; the skill distinguishes command readiness refusals, reconciliation refusals and product-sync declines, applies the named remedy and re-runs finalize after correcting its inputs. Explicitly deprecated specs may have genuine body-derived zero counters; other positive-to-zero outcomes retain their refusal.
- WHEN reading the generated SKILL.md, THEN no step hand-runs the move, replaces curated feature-map.yaml through mechanical bootstrap, hand-copies the summary into `_archived-history`, or hand-recounts frontmatter; `prospec archive` appears in the deterministic steps with a `--dry-run` preview and `prospec archive finalize` appears after the graduation phase
- WHEN comparing the Entry Gate against the pre-change template, THEN its items (only-verified, metadata-completeness, knowledge-sync backstop) are semantically unchanged
- WHEN archive finalize refuses because the summary overwrite is missing, THEN the skill fixes that summary and reruns; history location/readiness failures instead direct inspection of the reported history paths without hand-running deterministic mutations
- WHEN it reports a refused reconciliation, THEN the skill reads it as a spec to converge by hand, not as a summary problem to re-run
- WHEN describing the archive summary and its committed copy, THEN the skill states what each carries without claiming exclusive storage or assuming every downstream project ignores its change bundle
- WHEN the skill performs summary, finalize or harvest steps, THEN it uses the exact CLI-reported canonical bundle identity, passes it through finalize --bundle, and treats complete local retention separately from committed summaries and cross-machine backup.
- WHEN a complete feature is retired, THEN the skill keeps its deprecated REQ history resolvable, marks the feature deprecated during semantic graduation and delegates final counters and the generated product Feature Map to finalize.
- WHEN curating an existing feature-map, THEN only the intended authored routing/status decision is edited; mechanical bootstrap retains its no-clobber behavior.

#### REQ-SERVICES-072: Non-destructive Feature-Spec REQ merge
`archive.service`'s delta-spec parser carries each REQ's body into `FeatureRoute` — the optional landing block plus the description and acceptance-criteria blocks — and `mergeRequirementInPlace` never blanks an authored body. The active, non-struck REQ it merges into is identified by id through the shared `indexSpec`, at whatever ATX level the spec already uses, and the in-place replacement keeps that level: a spec whose REQs sit at h3 is merged, not duplicated, and its structure is never silently restructured. A landing block lands verbatim (function replacer, so `$`-sequences stay literal); without a `**Spec:**` label, a MODIFIED REQ keeps its existing body byte-identical and is reported in `ArchiveResult.pendingConvergence` with its reason; a `**Spec:**` label whose block holds no content is refused instead (REQ-SERVICES-131). When a landing block does replace a body, the bullets it discards are reported separately in `droppedBehavior` — not blanking a body is not the same as not losing behavior. The Description/Acceptance-Criteria fallback is ADDED-only — for MODIFIED those blocks are change narrative, and landing them would overwrite an authored behavior statement with planning prose. An ADDED REQ is inserted at the format-mandated h4 even into a spec that uses another level; the shared matcher counts the mixed levels correctly, so the file stays consistent with its own frontmatter. The replaced section ends where `indexSpec` says it ends, so the writer edits exactly the lines the spec reader sees: the next ACTIVE REQ heading of any level (a live REQ is never part of another REQ's body — and the ADDED path inserts at h4, so a deeper sibling REQ is a shape this sync creates itself), any heading at or above the REQ's own level (h1/h2 always, whatever that level is, because a document section is not body text), or a `---` rule — every one of them read from a fence-masked probe, so a `---` or a `####` inside a fenced block does not bound the body. A STRUCK REQ heading deeper than the REQ is body text, not a boundary: cutting there left the remainder stranded after the replacement and reported nothing, because the shortened slice never saw the bullets it lost; a struck heading at or above the REQ's own level still ends the section, so a retired sibling keeps its retirement record. Trailing blank lines belong to the gap between sections, so the merged body excludes them. Only the FIRST active section carrying the id is merged: a spec the h4-only merge already corrupted holds a second section with the same id, and rewriting both would land the body twice and restructure the duplicate's heading level, so it is left byte-identical and reported instead. A landing block ends at a template field label, at ANY Markdown heading, at a `---` rule, or at the end of the entry; a label outside the template registry with content after it is not a boundary but a truncation, and the REQ is refused rather than landed short (REQ-SERVICES-081). A heading must never be absorbed, because a landed foreign heading becomes the in-place replacement's own stop boundary and no later sync can remove it. A REMOVED REQ whose active section still stands after deprecation is reported too — the probe recognizes that section at any level, and `moveReqToDeprecated` only appends a bullet, so the stale body needs a human.
- WHEN a MODIFIED route's REQ exists at a level other than h4, THEN it is replaced in place at that level and no second section with the same id is created
- WHEN a deeper sibling REQ, an h1/h2 document section, or a `---` rule follows the replaced REQ, THEN it survives the replacement intact
- WHEN the spec already carries the same REQ id twice, THEN the first active section is merged, every further one is left byte-identical, and the duplication is reported in `pendingConvergence`
- WHEN a REQ body contains a fenced block holding a `---` or a `####`, THEN the fence-masked probe covers it and the body is not truncated at the fence
- WHEN a REQ body quotes a STRUCK REQ heading deeper than the REQ's own level, THEN it is body text and the replacement covers it, leaving nothing stranded
- WHEN a struck REQ heading sits at or above the REQ's own level, THEN it still ends the section and its retirement record survives
- WHEN the merged REQ body ends, THEN trailing blank lines are excluded, because `indexSpec` defines where the section ends
- WHEN a MODIFIED route carries a landing block, THEN the REQ's body in the feature spec is replaced by that block verbatim, and any existing `WHEN/THEN` bullet the block does not carry is reported in `droppedBehavior`
- WHEN a MODIFIED route carries no `**Spec:**` label — including one that carries only change narrative — THEN the existing body survives byte-identical (only the title line is refreshed) and the REQ appears in `pendingConvergence`
- WHEN an ADDED route carries a landing block or change narrative, THEN the landed REQ has a body — never title-only
- WHEN a landing block is followed by a Markdown heading, THEN nothing from that heading onward is landed
- WHEN a landing block is interrupted by a label outside the template registry with content after it, THEN the REQ is refused instead of landing the truncated remainder
- WHEN a REMOVED route's REQ section still exists after deprecation — at any heading level — THEN the REQ appears in `pendingConvergence`
- WHEN a landed body contains `$&` or `$1`, THEN those characters land literally
- WHEN running with `dryRun`, THEN every worklist matches a real run and no file is written
- WHEN a MODIFIED id has only struck headings, THEN their retirement records remain byte-identical and a new active section is inserted through the ADDED path governed by REQ-SERVICES-088; the existing req-id-uniqueness check reports the duplicate definitions
- WHEN struck and active definitions of the same id occupy different files of a feature, THEN MODIFIED selects the first non-struck definition in feature index order and leaves the struck record untouched; only a feature without an active definition falls back to the first struck location
- WHEN no active section is replaced, THEN droppedBehavior and staleDeclarations contain no assessment of the struck body

---

#### REQ-SERVICES-078: A created Feature Spec declares only counters its body can confirm
`createNewFeatureSpec` renders every REQ that carries a `**Story:**` under a heading for that story, and emits a REQ with no `**Story:**` at all BEFORE the story groups — directly under the section heading, belonging to no story — because appending it after them reads as belonging to the last one, a false attribution written into the trust zone that no counter can reveal. The frontmatter `story_count`/`req_count` are derived from that rendered body through `readSpecCounters` — the same derivation `archive finalize` and the `spec-counters` check use. Declaring `story_count` from the route list instead made every freshly created spec claim stories its body never carried: the first `finalize` then refused to zero that counter and the check warned about it permanently, so the file was born unreconcilable. The body template is a single source shared by the counter derivation and the emitted file, because a second copy would let the declared counts describe a body nobody rendered.
- WHEN a new Feature Spec is created, THEN each routed Story appears as a heading with its REQs grouped beneath it
- WHEN a REQ carries no `**Story:**`, THEN it lands before every story heading rather than under the last one
- WHEN a `**Story:**` label would itself parse as a REQ heading, THEN it is neutralised so the label cannot define a REQ nobody specified
- WHEN its frontmatter is read back, THEN both counters equal what its own body holds
- WHEN `archive finalize` first runs over it, THEN the counters reconcile rather than being refused

---

#### REQ-TEMPLATES-166: delta-spec `**Spec:**` landing-block contract
`references/delta-spec-format` defines the landing block as the REQ body that lands verbatim in the Feature Spec — spec form (a one-to-two sentence statement plus `- WHEN …, THEN …` bullets), written in the target Feature Spec's language — the resolved trust-zone language, injected as `trust_zone_language` — not the change-artifact language (`artifact_language`); when the two resolved languages are equal the reference states the one shared language instead of contrasting them. It is REQUIRED for a MODIFIED entry (its absence means the CLI preserves the old body and reports the REQ instead of replacing it, while a `**Spec:**` label whose block holds no content — a REQ heading pasted under it, for one — is refused rather than read as absent) and optional for ADDED (which falls back to the description and acceptance criteria). The reference states where the block ENDS and what happens past that edge: it terminates at one of the template's own field labels appearing for the FIRST time in that entry, at any Markdown heading, at a `---`, or at the entry's end. A field the entry already used is body text rather than a boundary — the reference says so explicitly, because bare membership was itself a silent truncation, and a fixed field order cannot replace it either, real entries having written the acceptance-criteria field on either side of the landing block. Anything that is not a first-occurrence template field, carrying content after it, is a truncation the archive refuses rather than lands short. It tells the author to write the RESULTING requirement rather than the delta, because for MODIFIED the block replaces the whole body and an ADDED entry reusing an existing REQ id is reported by neither worklist. It also states the one shape the Feature Spec scaffold permits but the block cannot carry — a labelled sub-heading such as the scenarios label — so the two references agree instead of each being satisfiable only by violating the other. Alongside the landing block it defines the dropped-behavior declaration: an optional block after the landing block in which the author lists each authored bullet whose exact text the new body does not carry — a retirement and a rewrite alike, since the sync cannot tell them apart — matched as a set against what the archive computed, which is the only way such a drop is released for writing (REQ-SERVICES-083). Because the block's content crosses into the trust zone verbatim, the generated Language Policy rule (`lib/language-policy`) carries it as a named reverse exception: text inside the change-artifact zone that follows the trust-zone language; the declaration quotes trust-zone bullets and follows that language for the same reason. The `prospec-archive` skill's graduation phase reads the CLI's worklists — bodies kept and needing convergence, bodies replaced with bullets dropped, and REQs refused for truncation — rather than re-reading every touched spec.
- WHEN reading the generated delta-spec-format reference, THEN the landing block is defined for ADDED and MODIFIED, with the preserve-and-report fallback, the language rule, the block's end boundary, the refusal past that boundary, and the write-the-result-not-the-delta instruction stated
- WHEN reading the generated feature-spec-format reference, THEN its account of what a landing block may carry agrees with the delta-spec reference rather than contradicting it
- WHEN reading the dropped-behavior declaration's definition, THEN its position, its set-matching semantics, the fact that a rewrite counts as much as a retirement, and the fact that it releases dropped bullets but never a truncation refusal are all stated
- WHEN reading where the block ends, THEN the rule is stated as first occurrence — neither bare membership nor a fixed field order — so it cannot be read as contradicting the sync it documents
- WHEN reading the generated `prospec-archive` SKILL.md, THEN the graduation phase names every worklist the CLI produces rather than a subset
- WHEN the Constitution's Language Policy rule is generated, THEN it names the landing block as a change-artifact spot that follows the trust-zone language, so a MUST audit cannot read that required text as a violation
- WHEN the two resolved languages are equal, THEN the reference names the one shared language for the landing block instead of contrasting two identical names
- WHEN the block definition, the fallback sentence, the refusal sentence, or the write-the-result instruction is deleted, THEN a section-scoped contract assertion turns red
- WHEN authoring a Spec block, THEN its guidance requires component-local guarantees, predicate-derived conditions, deleting a wrong claim by default, and quantifiers or causal clauses only when valid throughout the stated scope.
- WHEN reading the MODIFIED requirement, THEN the reference states that a `**Spec:**` label whose block holds no content is refused rather than read as an absent block

---

#### REQ-TESTS-060: spec-sync body preservation and the body-less REQ debt ledger
Tests pin both the fix and the damage it already did. Fixture-driven unit tests assert that spec-sync preserves every pre-existing REQ body — including the boundary cases (a REQ that is the last one before an h2, before a `---`, and at EOF) and a body containing `$&` — and each boundary case is covered at **both** h4 and h3, because a merge contract asserted at one heading level says nothing about another. One fixture pins the duplication class directly: a MODIFIED route against a non-h4 REQ must leave exactly one section carrying that id. A repo-internal debt-ledger test asserts the set of body-less REQs across `prospec/specs/features/**` is EXACTLY the documented legacy list, so a newly introduced hole and a repaired-but-still-listed hole both fail — the list can only shrink, and never silently.
- WHEN spec-sync runs over the fixture, THEN every pre-existing REQ body's line count is ≥ its pre-merge value, at every heading level covered
- WHEN a MODIFIED route merges into a non-h4 REQ, THEN exactly one section carries that REQ id afterwards
- WHEN a new body-less REQ appears in any feature spec, THEN the debt-ledger test fails naming it
- WHEN a listed legacy hole is repaired without being removed from the list, THEN the test fails

---

#### REQ-SERVICES-075: Change History rows identify the change
`archive.service`'s spec sync writes each Change History row as `| {date} | {change name} | {impact} | {req refs} |` — the change being archived names its own row, so the column can be traced. The name is a required argument threaded from the caller that already holds it; the writer never derives it from a path nor re-reads metadata, and it is never a fixed placeholder. Both writers escape it through the pipe-table engine's `escapeTableCell`: the name comes from a directory entry, so it is the one cell in the row the service does not generate.
- WHEN spec sync appends a Change History row to an existing table, THEN its Change column is the archived change's name
- WHEN spec sync creates a new Feature Spec, THEN that spec's first Change History row names the change too
- WHEN several changes are archived on the same date, THEN their rows are distinguished by name rather than by date alone
- WHEN the name contains a `|` or a newline, THEN it is escaped so the row keeps its four columns
- WHEN the row is written under `--dry-run`, THEN nothing reaches disk (unchanged)
- WHEN another Date table appears outside the real Change History section or inside a fenced example, THEN it is left untouched and the row is inserted in the real section, using the shared section locator governed by REQ-SERVICES-088
- WHEN the real Change History section has no unfenced Date table, THEN a four-column table is inserted inside that section without modifying later sections

---

#### REQ-TESTS-069: Change History naming contract
`archive.service`'s test suite pins the naming from both directions on BOTH write paths — appending into an existing table and creating a new spec — plus the `execute()` wiring that supplies the name. The negative half is what catches a regression: a positive assertion only proves today's value is right, and the constant this replaces had passed every positive check since it was introduced while a fixture that only exercised one path left the other free to keep it.
- WHEN a sync is exercised against a spec that already has a Change History table, THEN the appended row's Change column equals the change name and the pre-existing rows are unchanged
- WHEN a sync creates a new spec, THEN its first row names the change
- WHEN `execute()` supplies the name, THEN an empty or absent name fails the suite
- WHEN either escape is removed, THEN the column-count assertion fails

---

#### REQ-LIB-071: archive Entry-Gate evaluator + shared knowledge-sync helper
The knowledge-sync gaps and the reasons they map to live in a shared `lib` helper (`findUnsyncedModules` and `knowledgeSyncReasons`, REQ-LIB-097), so `status` and `archive` call one owner; it checks `metadata.related_modules` ∪ the modules the shared classifier resolves from the delta-spec. The pure `evaluateArchiveEntryGate(report, { changeName, knowledgeGaps, allowIncomplete, taskCompletionApplicable })` returns `{ blocked, reasons: WorkflowReason[] }`, adjudicating `metadata-completeness`, `task-completion`, `review-provenance`, `test-provenance` and `delta-spec-provenance` for the TARGET change through `adjudicateChangeCheck` plus every reason `knowledgeSyncReasons` returns for the knowledge-sync gaps; `metadata-completeness` is exempted only when `allowIncomplete` is set.
- WHEN any of completeness / the three provenance checks is FAIL, or `knowledgeGaps` holds any gap, THEN `evaluateArchiveEntryGate` reports blocked with one named reason per cause
- WHEN `knowledgeGaps` lists a stale module, THEN the `KNOWLEDGE_UNSYNCED` reason's message names it and its remediation names `prospec-knowledge-update` and `prospec knowledge verify` with the stale modules
- WHEN `knowledgeGaps` lists a delta-spec-sourced unregistered name, THEN the `KNOWLEDGE_UNSYNCED` message names it separately and the remediation points to declaring the prefix in the feature map's `req_prefixes` or creating the module through `prospec-knowledge-update`, never to `prospec knowledge verify` for that name
- WHEN `knowledgeGaps` lists a non-canonical REQ id, reports an unreadable module map, or lists a related-only unregistered name, THEN a separate `KNOWLEDGE_INPUT_INVALID` reason names each cause and its remediation — rename the id to `REQ-{MODULE}-NNN`, repair `module-map.yaml` (when the gaps carry `moduleMapOutsideRoot`, keep `module-map.yaml` itself inside the knowledge root instead), or register the module in `module-map.yaml` (a mistyped `related_modules` name is corrected through `prospec change related-modules`)
- WHEN `allowIncomplete` is set, THEN a `metadata-completeness` FAIL alone does not block
- WHEN required live checks are missing or their observation cannot be proven, THEN the archive boundary refuses before mutation rather than treating an absent verdict as permission; `allowIncomplete` still exempts completeness alone
- WHEN the current assessment and knowledge-sync verdict are passed to this pure evaluator, THEN their I/O and receipt recheck remain owned by the shared assessment/helper and service boundary, never reimplemented in the evaluator
- WHEN a sibling change's change-scoped findings FAIL, THEN the target is not blocked by them; WHEN the target is not enumerated in a required check's `subjects` (or the report predates `subjects`), THEN the gate blocks with code `CHECK_UNPROVABLE`
- WHEN a reason is reported, THEN it is a `WorkflowReason` carrying a `WORKFLOW_REASON_CODES` code, a message and a concrete remediation; the `test command unavailable:` skip of `test-provenance` remains the one accepted skip
- WHEN `taskCompletionApplicable` is false (the service derives it from `scale: backfill` with `backfill-draft.md` present — a scale whose contract forbids `tasks.md`, so its collector never enumerates it), THEN `task-completion` is not adjudicated for the target and never blocks; an unproven `scale: backfill` follows the ordinary rule and its `CHECK_UNPROVABLE` remediation names the only exits — restore `backfill-draft.md` through `prospec-promote-backfill`, or change the scale with `prospec change scale`
- WHEN `review-provenance` or `test-provenance` is FAIL for the target, THEN its reason message appends the detail of each finding that decided the verdict, so the archive refusal carries the cause-specific text those findings state, and states the index-input hint of REQ-CLI-052 once even when both checks carry it

---

#### REQ-SERVICES-102: prospec archive refuses on failed Entry-Gate conditions
`prospec archive` obtains a shared read-only current drift assessment before moving any change, derives knowledge-sync through its shared helper and calls `evaluateArchiveEntryGate` with the candidate's name; a persisted report is optional diagnostic output, never the authority authorizing archive. The existing repo-wide aggregation, pre-schema metadata tolerance under `--allow-incomplete`, and spec-sync preflight remain unchanged.
- WHEN a persisted report is absent, stale or predates a normal `verify record`, THEN archive recomputes required workflow verdicts without requiring a manual report rebuild, test execution, report write or other bookkeeping mutation
- WHEN completeness / any provenance is FAIL or knowledge-sync is false, THEN the target change is refused with a named reason per cause; WHEN `--dry-run`, THEN the same refusal prints and nothing is written
- WHEN the latest verify entry is B/C/D after an earlier S/A, or tasks, delta-spec, provenance, attempts or other required facts changed after report generation, THEN archive judges those current facts and cannot accept the earlier cached verdict
- WHEN preflight completes, THEN revalidate the assessment and knowledge-sync observation receipt immediately before the first mutation; a mismatch, missing required check or unprovable fact refuses the target with byte-identical files under dry-run and execution alike
- WHEN `--allow-incomplete` is used, THEN only the completeness condition is relaxed; known provenance failures, unprovable required evidence, knowledge-sync and preflight protections remain enforced, while legacy metadata is not globally forced through the new strict writer schema
- WHEN two changes are in flight and only a sibling's evidence is missing or stale, THEN the target with current evidence is not refused, the sibling is, and `prospec check` still reports the sibling's findings
- WHEN rendering a WorkflowReason from evaluateArchiveEntryGate, THEN its reason reads `<CODE>: <message> — <remediation>`
- WHEN the candidate is a proven backfill (`scale: backfill` with `backfill-draft.md`), THEN archive passes `taskCompletionApplicable: false` so the absent `tasks.md` never refuses it
- WHEN judging provenance, THEN apply the configured identity per target. Sibling edits to effective inputs invalidate that evidence. Under change scope, unrelated changes outside the selection alone leave it current and archive reports the target scope.
- WHEN named targets request merge replay, THEN apply REQ-LIB-122 only to opted-in matching targets before ordinary provenance adjudication. Recheck the decision and observed Git anchors before writes. Preserve full-suite eligibility, newer failures, the latest grade, Knowledge, delta-spec and conflict checks, including REQ-SERVICES-137 batch revalidation.

---

#### REQ-CLI-047: archive --allow-incomplete flag
The `prospec archive` command exposes an `--allow-incomplete` flag, threaded through `ArchiveOptions` into the Entry-Gate evaluator, that exempts the `metadata-completeness` condition only; every other gate condition still blocks. It composes with `--dry-run`.
- WHEN `--allow-incomplete` is passed, THEN a `metadata-completeness` FAIL no longer blocks while provenance / knowledge-sync / staleness still do

---

#### REQ-SERVICES-137: Pending archive diagnostics and live batch admission
Pending discovery and named batches use the existing per-change gates. A preview is an observation of current inputs and cannot authorize writes.
- WHEN pending discovery runs, THEN report each locally discoverable verified candidate once with readiness, applicable reasons and next steps, total and blocked counts, and the distinct count with confirmed stale evidence. Report zero for an empty set. Distinguish missing evidence, proven review/test input or scope mismatch, changed delta baseline, Knowledge gaps and other blockers without inferring a merge cause.
- WHEN different candidates with readable, accepted core inputs in the inspected set declare the same REQ ID in delta routes or quick Spec Impact, THEN name the conflicting changes and requirement and hold all involved items for resolution.
- WHEN a named batch executes, THEN compare with its initial preflight, recheck each eligible target before writing and disclose changed eligibility. Hold changed REQ targets, newly stale evidence and conflicts without overwriting the blocked target. Keep the single-target gates and continue independent items after individual failures.
- WHEN presenting batch results, THEN attribute graduation work to the change, Feature where known and REQ, distinguish blocked items from published bundles needing follow-up, and give recovery steps and exact identities for published items even if shared synchronization fails.

---

#### REQ-SERVICES-138: Regular archive inputs and per-phase consistency
Archive admission accepts only regular files for present proposal.md, delta-spec.md, tasks.md and metadata.yaml inputs. Existing scale rules govern absent files. Attachment transfer semantics are unchanged.
- WHEN a named change contains a non-regular core input, including a dangling symlink, THEN refuse it in preview and execution before starting its transfer, identify the file and suggest restoring a regular file. Do not follow that link, index its requirements, alter its source or synchronize its specs.
- WHEN pending discovery encounters unsafe metadata, THEN do not infer verified status from it. Report discoverable verified changes with another unsafe core input as blocked. Shared assessments scanning `.prospec/changes/` skip rejected core links so independent eligible items can proceed. Other subsystems retain their own policies for inputs outside that directory.
- WHEN a delta links to summary.md, THEN preserve both entries and report neither readiness nor publication for that change.
- WHEN archive consumers evaluate a change in one phase, THEN use the same validated core contents for that phase. Refresh the inputs before each transfer and check the staged copy against the accepted source before summary and spec writes. Stop that item on a mismatch and retain applicable recovery details.

---

#### REQ-TEMPLATES-285: Batch graduation and recovery
The archive skill uses pending diagnostics and confirms an explicit target set before any execution. It retains the CLI's per-item results and one attributed graduation worklist.
- WHEN processing a batch, THEN resolve overlaps before selecting affected work, compare the actual results with the preview and complete each published item's summary and semantic graduation before its exact-bundle finalize. Retain Knowledge rechecks and lesson harvest.
- WHEN reporting or retrying, THEN separate completed, blocked and unfinished work. Retry only safe unpublished targets by name, continue published ones at their unfinished step by original identity, skip completed items and require inspection when progress is uncertain.
- WHEN guiding post-merge archive, THEN explain project opt-in before recording, explicit named targets, preview, per-kind fallback and remaining gates without assuming a branch or host. Preserve independent CI requirements.

---

#### REQ-TYPES-123: Optional merge replay inputs
The optional boolean test_evidence.reuse_after_merge controls merge replay for change scope only: omitted or true enables it and false disables it. Repository evidence retains its original semantics.
- WHEN recording eligible review and successful full-test provenance with the option enabled, THEN each may carry its own versioned merge_proof linking the change, kind, attempt, original scope and content identities, observed HEAD, base tip, unique merge base and nonempty effective diff paths including deletions. The scope identity binds the base ref, module declarations and dependencies.
- WHEN replay data is missing, malformed, unsupported or inconsistent, THEN deny that replay without invalidating otherwise usable ordinary evidence. Never synthesize historical proof for legacy records.
- WHEN scope is change and reuse_after_merge is false, THEN records carry no merge_proof and a merge replay request reports that it is unavailable.
- WHEN scope is repository, THEN records carry no merge_proof whatever the value of reuse_after_merge.

---

#### REQ-LIB-122: Historical input equivalence for archive
Archive may supply a reconstructed projection for each eligible evidence kind independently. Commit lineage is necessary but insufficient.
- WHEN linking a target, THEN require a two-parent merge on the first-parent chains of the configured branch tip and checkout HEAD, the recorded tip and HEAD ancestral to the first and second parents respectively, and consistent unique fork points. Require both the feature-side and landed project diff path sets to reproduce the recorded effective diff using REQ-LIB-120 exclusions.
- WHEN comparing the second parent, merge result and current inputs, THEN project each with the recorded diff, adding any current working diff paths on the live side. Re-expand membership using each version’s declarations, dependencies, modes and contents, bind configuration and the applicable test command, and require agreement with the original scope and kind-specific digest at all three points. Permit unrelated committed changes outside the selection.
- WHEN a link or input is unprovable, including ambiguous rewritten history, or an identity differs, THEN return the reason and retain the ordinary projection for that kind. Keep repository captures and independent checks intact. Do not change the checkout, refs or real index.

---
