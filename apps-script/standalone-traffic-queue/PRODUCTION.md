# P-04 Traffic release gate: one writer for the two official tabs

**Do not deploy the isolated importer against the live workbook in its current form.** It passed the signed-out workflow with synthetic data, not a multi-writer cutover.

## Verified
- Read-only Apps Script project-history review: v66 and v69 both implement positional next-row writes in the emergency-light core. They acquire an Apps Script project lock. The isolated pilot importer uses its own project lock, not the same lock.
- `node write-concurrency.test.js` uses the isolated writer from `Code.gs` with a fake sheet. It demonstrates potential lost writes in both tabs, including when only the new side changes to atomic append. It does not exercise any live endpoint or reproduce a live failure.
- The synthetic web app was archived after the sign-out/queue/import/history test. Do not use its URL or queue for production.

## Recommended rollout for review
1. Keep the public app isolated: read only the approved fields for Traffic and write only pending records to a fresh private queue. The public app must not be configured as an importer for the live workbook.
2. Put the authenticated, allow-listed queue importer behind the same serialized writer as the legacy paths. Candidate: a dedicated trigger in the original Apps Script project using the existing locked native functions after verifying the lock and version boundaries. It does not require exposing an import route or republishing a legacy public deployment merely to install an internal trigger. Verify that all actual writers participate, including scheduled jobs or manual integrations; lock scope is not a substitute for this check.
3. In a copy, verify both old and new paths together for concurrent add/inspection, duplicate light numbers, repeat import, and history by the correct asset. Recheck old pages and existing triggers. Do not test writes in the live workbook.
4. Only after review by the shared-system owner and rollout approval: confirm reviewer/trigger identity, create the new queue, publish the separated intake for Traffic only, tie the two original Traffic links to it, smoke-test reads/controls, then verify the first scheduled real inspection. No configuration or data changes for the other six departments. No anonymous direct-to-register fallback.
5. Rollback: pause intake, keep pending and approved records, stop the new importer if needed, and revert only the Traffic page routing. Do not delete or archive the queue while items await review.

Pre-existing legacy endpoints and access are unchanged by this draft. Any separate change to legacy direct submission needs coordinated review of its dependent site.
