# Operator service health

**Type:** experience specification. **Owns:** what an operator sees of the specialized services Storyhand relies on for payments, email, monitoring and analytics. **Does not own:** those services' own consoles, or [operator authority](../policies/operator-authority.md).

## Purpose

Storyhand does not replace specialized services for payments, email, monitoring or analytics ([vision](../foundations/vision.md#what-storyhand-is-not)). It relies on them, so an operator must be able to tell when one of them is the reason something went wrong.

## Required behavior

- The operator product shows each integrated service's failed or stale states. (not built)

## Not required

- Replacing or reproducing a specialized service's own console: the operator opens that service for anything beyond its failed or stale states.
