# NEXORA supervised action approval contract

## Purpose

This document defines the backend boundary for any future action that changes a website, account, device, or external system. Public read-only browsing remains separate and does not need an approval record.

## Non-negotiable rules

- A model-generated proposal is not approval and is not execution.
- Every proposal must be shown to the user with its exact action, target, and payload before approval.
- Approval must be explicit, authenticated, scoped to one immutable proposal, and expire.
- Approval is single-use. A repeated approval request must not execute the action twice.
- Editing the target or payload invalidates the approval and requires a new proposal.
- Reject, expiry, timeout, or uncertain provider outcome must never be reported as success.
- Credentials, OTPs, recovery codes, payment details, and session cookies must never be stored in an action payload.
- High-impact actions (payments, purchases, trades, deleting data, account/security changes, sending messages, or submitting legal/financial forms) remain blocked from autonomous execution. A user confirmation alone does not override applicable safety or policy restrictions.
- Website automation must enforce public/private network protections and treat page content as untrusted data.

## Lifecycle

1. `proposed`: server creates an immutable proposal with a random ID, action type, validated target, sanitized payload, creation time, and expiry.
2. `approved`: authenticated user explicitly approves that exact proposal before expiry. The transition must be atomic and single-use.
3. `rejected` or `expired`: terminal states; no execution is possible.
4. `executing`: only a worker may claim an approved proposal using an expiring lease and fencing token.
5. `succeeded` or `failed`: terminal result with a bounded, sanitized execution summary. A lost lease or unknown provider outcome must not be marked successful.

## Required backend interface

- Create a proposal from a validated agent output; return its opaque ID and expiry.
- Read pending proposals for the authenticated user/device.
- Approve or reject one proposal by ID with compare-and-set semantics.
- Claim an approved proposal once, with lease renewal and stale-worker protection.
- Record a final result only if the worker still owns the lease.
- Never accept a client-supplied replacement payload at approval time.

## Current implementation boundary

The current `/agent/run` response returns `pendingActions` as proposals only. `request_phone_action` does not execute actions. TinyFish is restricted to public read-only browsing. The branch now includes a durable proposal store and authenticated endpoints: `POST /agent/actions`, `GET /agent/actions`, `GET /agent/actions/:id`, and `POST /agent/actions/:id/decision` with `decision` set to `approved` or `rejected`. Decisions use an atomic update and proposals expire. Approval records do not trigger execution: there is no action executor or worker claim path yet. High-impact messaging, payment, purchase, trade, deletion, and account-change actions remain unavailable.

## Verification required before enabling

- unauthenticated requests are rejected;
- expired proposals cannot be approved or claimed;
- approval is atomic and cannot be replayed;
- payload mutation invalidates approval;
- two workers cannot claim the same action;
- stale workers cannot complete a reclaimed action;
- reject/expire paths never call an executor;
- executor errors and ambiguous outcomes are never reported as success;
- tests use a fake executor and do not submit real forms or change real accounts.