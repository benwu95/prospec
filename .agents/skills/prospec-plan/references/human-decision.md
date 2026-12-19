# Human Decision Reference

## Presentation Contract

**Presenting a human decision**: for each viable option, state its concrete reversal cost — what is redone if it proves wrong now, and after implementation. Cite the rule or evidence behind the recommendation, and give the strongest non-recommended option the condition under which it would be right. Draw on the gate's existing material rather than restating whole reports. A decision the human already stated is not asked again, and nothing here adds a question where the station decides autonomously. A stop condition already stated to the human, once reached, makes its action the first recommendation; recommending anything else first names the premise that was overturned. After repeated non-convergence, quantify what leaving the work undone actually costs — real usage, safeguards already in place — before recommending more attempts.

## Plan Direction by Scale

In Phase 4, check `prospec status` before finalizing plan.md or delta-spec.md or delegating any audit.

- **Multiple options** (full or requested standard) — show a comparison table with one column per viable option, including any hybrid. Fill every row below with concrete differences. Mark unknown costs. A one-line summary or metrics alone is insufficient. Show the separate `prospec validate candidates` metrics table and explain the recommendation, scope and assumptions. Use this example's structure with the actual options.

| Criterion | A · File | B · Database |
|---|---|---|
| Design | Replace a snapshot | Append events |
| Interface | Read a file | Query by key |
| Data and state | Current version on disk | Version history in rows |
| Advantages | No server | Concurrent writers |
| Drawbacks and risks | Lost updates without locking | Schema migration and downtime |
| Best fit | One local writer | Several remote writers |
| Estimated cost | One adapter | Adapter and migration |
| Switch now | Revise the locking design | Replace the schema design |
| Switch after implementation | Import snapshots, replace file API | Export rows, replace queries |

- **Single direction** (standard) — at most six points, no candidate files or metrics required.
  1. **Purpose** — observable change.
  2. **Direction** — approach and evidence.
  3. **Scope** — modules, interfaces and data.
  4. **Key assumptions** — when work must stop or change.
  5. **Strongest alternative** — when it wins.
  6. **Reversal cost** — now and after implementation.

On `AWAITING_HUMAN_PLAN_SIGNOFF` prepare the comparison and record `prospec change direction --request "<scope>"` including commitments, assumptions and question. On resumption reuse the current request and show the comparison again. Explain that selection authorizes completion within scope, verification and continuation to tasks on success. Stop until a clear reply. Silence and requests for information grant nothing.

## Responses

| Human response | Next |
|----------------|------|
| Approves | Record the explicit choice with `prospec change direction --select <option> --request-id <id> --note "<reply>"` using the request id and the developer's words. Use `plan` for a single direction |
| Adjusts named details | Record the explicit adjusted choice. Update the plan, re-run the verifier if already audited and record its new report. A behavior change requires a new full audit. Complete Phase 6 of `prospec-plan`. Advice alone needs no further check. A PASS or WARN with mandatory corrections requires a recorded successful confirmation. Continue on success without a second sign-off |
| Rejects the direction or a key assumption | Return to `prospec-explore`, then update through the Story and amendment flow |

Complete corrections within scope and confirm them autonomously. If an assumption fails materially or work requires a new direction, broader scope, breaking change or major trade-off, stop. Record `prospec change direction --request "<impact and alternatives>" --new-decision` before proceeding. Explain the impact and ask only for the new decision. Compare viable options as above. Never silently switch options or reuse an earlier audit for a new authorization.

## Delegation Boundary

- A general delegation ("follow your recommendation") never decides a category in `.prospec.yaml` `workflow.always_escalate` (an `AWAITING_HUMAN_PLAN_SIGNOFF` route lists those in force; `breaking-change` takes back or narrows behavior a graduated requirement promises): ask, unless the human already named that specific change — a specific decision is reused, not asked again.
- "Change X, then continue" authorizes the named change and the continuation once the plan is updated and the affected verification is recorded through Phase 6 completion. A new scope, breaking-change or major trade-off decision is asked anew; an answer too vague to define the change is clarified first.
- Break-Glass overrides and acceptance amendments keep their own gates (escalation guidance, the amendment command). The CLI checks those structured records; whether a conversation is a specific authorization is the skill's judgment.
- Releasing the plan pause with `PROSPEC_PAUSE_AT` releases no other gate or delegation boundary.
