# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Ping Identity sales engineers and colleagues who run the demo live in front of a customer. Customers and their security teams watch (confirmed by the owner, 2026-11-29). The screen is often shared, so the page has to read from a distance as well as at a desk.

## Product Purpose

customer-agent-LAB shows the customer-facing AI agent of AI-DEMO2 across 87 use cases in eight tracks. The visitor sees each tool call the agent makes pass through PingOne Privilege: who the agent acts for, what is allowed, what is refused and why. Mock mode simulates it. An owner-only Real mode reaches the identity provider.

## Positioning

A visible chain of evidence for every agent action (sign-in, tokens, gateway decision, tool result), shown beside the chat, rather than an agent that just answers.

## Operating Context

Presented live or explored locally, behind the fleet's shared lab-proxy. Walkthrough state is per workspace. Presenter mode, Quick Config and the Mock/Real switch exist for the person running the demo.

## Capabilities and Constraints

- The first tab is the shared "Agent run" interface (agent column and evidence column; Sequence, Movie reel, Topology, Tokens), vendored byte for byte from AI-DEMO-Standalone `shared/`. It is not edited here.
- Fleet UI standard: `docs/AGENT-RUN-ADOPTION-GUIDE.md` sections 12 to 15 in AI-DEMO-Standalone. Tokens only (`standalone-ui.css`), no colour literals, no purple, no `!important`, no italics, breakpoints 600 and 900 px. One solid red primary button: Send / Run. Every status is a word, never colour alone. JSON goes through the pinned JsonPane.
- Vendored folders (`agent-run/`, `evidence/`, `diagram-kit/`, `gateway-trace/`, `run-observability/`, `floating-dialog/`, `help-dialog/`, `src/styles/standalone-ui.css`) must not be edited here.
- Nothing the visitor types is echoed beyond the rules in CLAUDE.md. Lab-invented values carry a LAB-INVENTED tag. Mock and Real must both keep working.
- Undecided: whether the fleet-wide standard itself should change. This trial only proposes.

## Brand Commitments

Ping Identity demo family look as set by `standalone-ui.css`. Product names (PingOne Privilege, PingOne Authorize) are used as they are in the lab's copy.

## Evidence on Hand

Real use-case data in `data/usecases.json`, the lab's own prompts and replies, `docs/`. No customer quotes, benchmarks or usage numbers exist; do not invent any.

## Product Principles

1. Evidence over assertion: every claim the agent makes has a visible hop behind it.
2. Presenter first: the person running it must never be lost, and the audience must be able to follow from the back of a room.
3. Honest labelling: simulated, lab-invented and Real are always distinguishable, in words.
4. Consistent across the fleet: this lab looks and behaves like the other agent labs.

## Accessibility & Inclusion

Fleet standard checks light and dark, 375 px with no horizontal scroll, and reduced motion. Status is never shown by colour alone.
