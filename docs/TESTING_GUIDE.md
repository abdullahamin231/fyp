# Testing guide: the two live recovery tests

Two recoveries pass against stand-in vendors and have **not** been tried on real
GitHub or Jira:

- **A. GitHub:** a merge whose webhook was lost is picked up by the poll loop.
- **B. Jira:** two edits made while the webhook was off are both put on record.

Allow about 30 minutes for both. Use test repositories and test issues only.

## Before you start

1. **Check the migrations on the live database.** `00046`, `00047` and `00048`
   were applied on 5 December 2026. On any other database, check first, in the
   Supabase SQL editor:

   ```sql
   select
     pg_get_functiondef('public.publish_analysis(uuid,jsonb,jsonb)'::regprocedure)
       like '%__analyserContentHash%' as m00046,
     exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'workspaces'
                and column_name = 'workflow_state_map') as m00047,
     pg_get_functiondef('public.link_pull_request_event(uuid,text,text,text,timestamptz,text,jsonb,jsonb)'::regprocedure)
       like '%v_stale%' as m00048;
   ```

   Run the file from `supabase/migrations/` for each `false`, in number order.

2. **Check out this code** (the branch with these fixes, or `main` once merged),
   then:

   ```sh
   npm install
   ```

3. **Check `apps/web/.env.local`** has the live Supabase URL and secret key.

4. In the application, check that GitHub and Jira are connected, and that the
   test repository is registered under the workspace settings. GitHub
   reconciliation only reads registered repositories.

5. **Stop any other poll loop**, so you know which run did the recovery.

> The poll loop works on **every** connected workspace in the live database. Its
> first run with this code also replays pull requests closed or merged in the
> last 7 days in registered repositories, which can raise Rule 2 findings.

All poll commands below run from `apps/web`:

```sh
npm run poll -- --once
```

## A. A lost GitHub merge

1. Create a Jira test issue, for example `SCRUM-20`, and leave it unfinished.
2. Open a pull request in the test repository with the key in its title.
3. Confirm UNIFY has it as open:

   ```sql
   select external_id, status, last_modified from nodes
    where type = 'PullRequest' order by last_modified desc limit 5;
   ```

4. In GitHub: repository **Settings → Webhooks**, edit the UNIFY webhook, untick
   **Active**, save.
5. Merge the pull request. Wait a minute and re-run the query: it should still
   say `open`. If it says `merged`, a webhook is still active.
6. Run `npm run poll -- --once`.
7. **Expected:**
   - the output has a `github reconciled` line listing the pull request's number
     under `replayed`;
   - the query now says `merged`.
8. Run the poll again. **Expected:** `replayed` is empty.
9. **Re-enable the webhook.**

Optional: Rule 2 waits four hours after the merge. Run the poll again after that
and look for one finding saying the pull request was merged but the issue is not
done.

## B. Two lost Jira edits

1. Use an issue UNIFY already holds. Edit it once with the webhook **on**, and
   confirm the stored version:

   ```sql
   select external_id, version, status from nodes
    where type = 'Ticket' and external_id = 'SCRUM-20';
   ```

2. In Jira, disable the UNIFY webhook.
3. Edit the issue's title. Wait a minute. Edit its description.
4. Run the query again: `version` should be unchanged.
5. Run `npm run poll -- --once`.
6. **Expected:** a `jira reconciled` line listing the issue under `replayed`, and
   both edits on record:

   ```sql
   select vendor_delivery_id, action, occurred_at from events
    where source_tool = 'jira' and entity_id = 'SCRUM-20'
    order by occurred_at desc limit 5;
   ```

   There should be one row starting `reconcile-history:SCRUM-20:` (the first
   edit) and one starting `reconcile:SCRUM-20@` (the current state).

7. Run the poll again. **Expected:** no new rows.
8. **Re-enable the webhook.**

If the `reconcile:` row appears but no `reconcile-history:` row does, Jira did
not return the change history. That is a real failure of the fix: record it.

## If something fails

| Symptom | Check |
|---|---|
| `github reconcile failed` or a repository `error` | The GitHub connection and the registered repository name (`owner/repo`) |
| Nothing under `replayed` for GitHub | The merge is under 7 days old and the repository is registered |
| `jira reconcile failed` | Reconnect Jira. Its projects now show as stale until a pass succeeds |
| Nothing under `replayed` for Jira | The edit is under 24 hours old |

## Record the result

Pass or fail, commit it. Create `docs/evidence/<date>-live-recovery/` with:

- the commit you ran (`git rev-parse HEAD`) and the date;
- the poll output;
- the query results before and after;
- a short `README.md` saying what passed and what did not.

Remove tokens, keys and webhook secrets from anything you copy.

## Other checks

- Model-host runs and the user session: `docs/evidence/RUNBOOK-remaining-runs.md`.
- Scenarios against a local database: `apps/web/src/scenarios/README.md`.
