# End-to-end scenarios

Chapter 4's scenario matrix on a real local Supabase, through the real webhook
route, Figma poller and Jira reconciler. GitHub, Jira and Figma are stood in for
by intercepting `fetch`; any other outbound request fails the run. Not part of
`npm test`.

The harness refuses any database that is not on `127.0.0.1` or `localhost`.

```sh
# in an empty directory, with Docker running
npx supabase init
cp <repo>/supabase/migrations/*.sql supabase/migrations/
npx supabase start -x studio,imgproxy,mailpit,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta
npx supabase status -o env          # API_URL and SERVICE_ROLE_KEY

# in the repository
npm run build:contracts
cd apps/web
SCENARIO_SUPABASE_URL=<API_URL> SCENARIO_SERVICE_KEY=<SERVICE_ROLE_KEY> \
  npx vitest run -c vitest.scenarios.config.ts --reporter=verbose
```

Each scenario creates its own workspace, so a run needs no reset.
