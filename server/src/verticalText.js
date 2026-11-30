// Catalog text a pack words its own way. data/usecases.json is generated from AI-DEMO2 and read only, and a few of its titles, stories and chat chips are
// banking-flavoured ("My mortgage", "transfer $600 from checking to savings"). A pack with an entry here shows these words instead, everywhere the catalog's
// words reach the page or a run: the use case list, the Why list, the run panel, the history, the hop narratives and the narration. A pack with no entry
// (banking, healthcare, retail) is untouched, byte for byte. Only words move: the expected outcome, the track, the tool role and every number stay the
// catalog's. `chip` replaces the chat chip text of a use case that has no prompt of its own in data/prompts.json.
// The airlines pack is AirGuard Airlines, an invented airline (never a real carrier); its words are the lab's own, none is a product claim.
export const VERTICAL_TEXT = {
  airlines: {
    UC33: {
      title: 'Flight status',
      buyerStory: "Delegated-access proof can't be special-cased per tool: every kind of trip data the agent touches needs the same chain of custody, not just the everyday itinerary lookup.",
      pingOneSolution: 'The same RFC 8693 delegated token (act={agent}) authorizes every tool call, including less-common ones such as a flight status check: one token exchange covers the whole tool surface.',
    },
    UC10: { title: 'Resource-ownership / booking takeover' },
    UC14b: {
      buyerStory: 'A refund that stays within its PAR (RFC 9126) request_uri authorization cap is verified and permitted: the legitimate counterpart to the PAR overage attack.',
      pingOneSolution: 'RFC 9126 PAR authorization details bind the refund to an amount cap; the MCP gateway and PingOne Authorize verify the requested refund against it before permitting.',
    },
    UC22: {
      chip: 'refund $150 for my cancelled flight',
      buyerStory: "An AI agent has no browser to prompt for step-up. When it performs a sensitive action, approval must be requested out-of-band on the user's own device, driven by the action and the agent context, not by a dollar amount.",
      pingOneSolution: 'Because an agent is acting (no browser redirect) on a sensitive refund, PingOne Authorize returns a CIBA obligation. The backend calls bc-authorize and polls for the auth_req_id, proceeding only after the user approves out-of-band on their phone.',
    },
    UC27: { chip: 'refund $600 for my cancelled flight' },
    'UC-MUSE1': {
      buyerStory: 'Customers already run their own agents (Muse, Grok, LM Studio, LibreChat, ChatGPT) and want to use them against their bookings and miles without handing over credentials or losing protection.',
      pingOneSolution: 'The agent connects to the airline’s MCP external door: RFC 9728 discovery, RFC 7591 DCR self-registration, PKCE login in the user’s browser, then a delegated token (sub=user, act=agent) through PingGateway and PingOne Authorize on every tool call.',
    },
    'UC-LEARN3': {
      buyerStory: 'Explore the demo’s own airline MCP server the same way you would any MCP endpoint.',
      pingOneSolution: 'Inspects the demo’s airline MCP server: tool discovery, schema-driven invocation, and the live tool-call pipeline with token-exchange and Authorize gates.',
    },
    'UC-LEARN7': {
      buyerStory: 'The "before" picture: an AI agent rides the user’s logged-in browser session and issues refunds through the airline’s own site: full user power, no identity, no scope, no consent, no audit.',
      pingOneSolution: 'The contrast that motivates the Agent Gateway: session-riding tools like OpenCLI carry no agent identity or delegated token, so the demo records the refund as an ordinary user session, indistinguishable from the human. Governed access adds the RFC 8693 act-chain, PingOne Authorize decision, and an agent-attributed audit trail.',
    },
    'UC-LEARN13': {
      title: 'PingFederate RAR — the authorization server refuses an out-of-policy refund',
      buyerStory: 'An AI agent asks to refund a booking for a passenger. The airline wants the authorization server, not the agent, to hold the line on whose bookings and how much.',
      pingOneSolution: 'PingFederate 13.1 receives the refund as an authorization detail through PAR and runs a custom processor. It checks the request shape when it is pushed; after the user signs in it checks that the user is the one named, that both bookings are theirs and that the amount is within their limit. A request that fails is refused.',
    },
  },
};
