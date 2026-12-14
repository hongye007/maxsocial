# Content Rhythm Operations

## Purpose

MaxSocial treats content as a managed inventory rather than a stream of unrelated drafts.

```text
content strategy
-> two-week proposal
-> explicit confirmation
-> works inventory
-> review and publishing
-> metrics
-> weekly test / amplify / stabilize decisions
-> repeatable series
```

This extends the existing Topic -> ContentProject -> PublishPackage chain. It does not create a
second publishing workflow.

## Domain Boundaries

`ContentStrategy` stores durable account positioning, audience promise, content pillars, voice,
growth stage, weekly cadence, inventory target, and the reach/trust/identity content mix.

`ContentSeries` represents a repeatable editorial format or topic family. A work can belong to at
most one series in the current product.

`ContentPlan` and `ContentPlanItem` store an inspectable two-week proposal. Generating a proposal
does not create Topics or ContentProjects. Confirmation creates selected items transactionally and
records audit and notification evidence.

`ContentProject` remains the central work record and carries its content goal, series, planned date,
content hypothesis, and optional originating plan item.

## Planning Behavior

The current planner is a deterministic server-side baseline. It reads the selected strategy,
cadence, content mix, pillars, active series, and inventory. An AgentProfile can be recorded as the
planner initiator, but the server does not claim that a local CLI produced the proposal.

Future provider-backed planning can replace proposal generation behind the same plan contract.
Explicit confirmation remains required before real work records are created.

## Inventory

The inventory endpoint returns mutually exclusive work counts:

```text
planning | producing | review | ready | scheduled | published
```

Ready inventory is `ready + scheduled`. Coverage days use the configured weekly cadence. The Works
page shows this as compact operating context and keeps strategy, series, and planning in drawers
instead of adding another primary navigation entry.

## Feedback Loop

- `test`: weak or missing distribution signals; change hook, angle, or channel.
- `amplify`: engagement rate at or above 8%; extend or seriesize.
- `stabilize`: directional engagement between 3% and 8%; preserve and repeat carefully.

Seriesization requires a published work with at least one metric snapshot. The API supports linking
to an existing series or creating a new one, updates the work, and writes an audit event.

## Permissions And Audit

- Workspace members can read strategy, series, inventory, plans, and reviews.
- Owner, admin, editor, and operator roles can mutate content operations.
- Workspace ownership is checked server-side for every referenced strategy, series, project, and
  channel.
- Strategy updates, series changes, plan generation/confirmation, work operations, and
  seriesization create audit events.

## Product Acceptance

- Strategy persists and invalid content mixes are rejected.
- Two-week proposal count follows cadence and goal allocation.
- Proposal confirmation creates only selected real works.
- Inventory reflects work and publishing state.
- Agent-initiated planning records the AgentProfile id.
- Weekly metrics produce test/amplify/stabilize actions.
- A measured published work can become a series; an unpublished work cannot.

## P1 evidence feedback

Performance observations and review decisions now form immutable FeedbackReview/FeedbackDecision records. Selected decisions create draft ContentPlan items for follow-up topics or a new series; explicit confirmation creates the actual series/topics/works, retaining decision references through batch tasks and assets. Latest cumulative observations are not summed, incomplete releases do not qualify, and manual overrides retain both the rule suggestion and rationale. See [Performance Feedback Loop](performance-feedback-loop.md).
