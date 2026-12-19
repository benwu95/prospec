# Human Decision Reference

## Presentation Contract

**Presenting a human decision**: for each viable option, state its concrete reversal cost — what is redone if it proves wrong now, and after implementation. Cite the rule or evidence behind the recommendation, and give the strongest non-recommended option the condition under which it would be right. Draw on the gate's existing material rather than restating whole reports. A decision the human already stated is not asked again, and nothing here adds a question where the station decides autonomously. A stop condition already stated to the human, once reached, makes its action the first recommendation; recommending anything else first names the premise that was overturned. After repeated non-convergence, quantify what leaving the work undone actually costs — real usage, safeguards already in place — before recommending more attempts.

## Plan Direction by Scale

In Phase 4, check `prospec status` before finalizing plan.md or delta-spec.md or delegating any audit.

Review the issue, exploration and planning. Count distinct concrete approaches to the same decision, including rejected approaches and any proposed hybrid. A recommendation does not narrow this set. State scope and unverified assumptions.

- **Two or more approaches** — include a comparison table in plan.md even on autonomous runs. Give one column per approach, marking exclusions with reasons. Fill the nine fixed rows below with concrete differences. Mark unknown costs. A summary or metrics alone cannot replace the table.
- Ordinary `standard` comparisons add no candidate files, delegation or metrics. Use `plan` for authorization and name the actual choice in the request or reply. Display adds no selectable options.
- Only `full` or explicitly requested `standard` Best-of-N adds a separate `prospec validate candidates` metrics table.

Derive decision-specific rows from actual constraints, behavior or people affected. Ask the same concrete question across each row and show different outcomes. Omit redundant rows and questions all approaches answer alike. Use no quota.

After the table, explain in plain language the decisive difference, practical gains and losses, evidence for your recommendation and what would change your choice. As a self-check, hide the option names and fixed rows. Revise until the remaining rows and summary still explain the trade-off and when to switch.

| Criterion | A · File | B · Database |
|---|---|---|
| Design | Replace a snapshot | Append events |
| Interface | Read a file | Query by key |
| Data and state | Current version on disk | Version history in rows |
| Advantages | No server | Full change history |
| Drawbacks and risks | Lost updates without locking | Schema migrations and growing storage |
| Best fit | One local writer | Several remote writers |
| Estimated cost | One adapter | Adapter and migration, duration unknown |
| Switch now | Revise the locking design | Replace the schema design |
| Switch after implementation | Import current values, replace file API | Export latest values, replace queries |
| Can we recover yesterday's settings after a bad update? | Only if a previous copy survives | Replay events up to the update |

For a single writer needing only current settings, I recommend replacing a snapshot. It avoids running a database but loses the history needed to restore old values. Switch to recording each change if an audit must reconstruct past settings.

- **Single direction** (standard) — at most six points. Never invent an alternative.
  1. **Purpose** — observable change.
  2. **Direction** — approach and evidence.
  3. **Scope** — modules, interfaces and data.
  4. **Key assumptions** — when work must stop or change.
  5. **Strongest alternative** — omit if none exists.
  6. **Reversal cost** — now and after implementation.

On `AWAITING_HUMAN_PLAN_SIGNOFF` record `prospec change direction --request "<scope>"` including commitments, assumptions and question. Before asking, present the table and decision summary or the single-direction summary. On resumption reuse the current request and show the material again. Explain that selection authorizes completion within scope, verification and continuation to tasks on success. Stop until a clear reply. Silence and requests for information grant nothing.

## Responses

| Human response | Next |
|----------------|------|
| Approves | Record the explicit choice with `prospec change direction --select <option> --request-id <id> --note "<reply>"` using the request id and the developer's words. Use `plan` without formal candidates |
| Adjusts named details | Record the explicit adjusted choice. Update the plan, re-run the verifier if already audited and record its new report. A behavior change requires a new full audit. Complete Phase 6 of `prospec-plan`. Advice alone needs no further check. A PASS or WARN with mandatory corrections requires a recorded successful confirmation. Continue on success without a second sign-off |
| Rejects the direction or a key assumption | Return to `prospec-explore`, then update through the Story and amendment flow |

Confirm in-scope corrections autonomously until `AWAITING_HUMAN_VERIFIER_DECISION`. Then stop for an explicit batch decision per Phase 6. If an assumption fails materially or work requires a new direction, broader scope, breaking change or major trade-off, stop. Record `prospec change direction --request "<impact and alternatives>" --new-decision` before proceeding. Explain the impact and ask only for the new decision. Compare approaches as above. Never silently switch options or reuse an earlier audit for a new authorization.

## Delegation Boundary

- A general delegation ("follow your recommendation") never decides a category in `.prospec.yaml` `workflow.always_escalate` (an `AWAITING_HUMAN_PLAN_SIGNOFF` route lists those in force; `breaking-change` takes back or narrows behavior a graduated requirement promises): ask, unless the human already named that specific change — a specific decision is reused, not asked again.
- "Change X, then continue" authorizes the named change and the continuation once the plan is updated and the affected verification is recorded through Phase 6 completion. A new scope, breaking-change or major trade-off decision is asked anew; an answer too vague to define the change is clarified first.
- Break-Glass overrides and acceptance amendments keep their own gates (escalation guidance, the amendment command). The CLI checks those structured records; whether a conversation is a specific authorization is the skill's judgment.
- Releasing the plan pause with `PROSPEC_PAUSE_AT` releases no other gate or delegation boundary.
