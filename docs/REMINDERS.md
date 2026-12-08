# OpenTodo reminders

Open a task and choose **Set reminder**. Pick a date and time. The reminder
has its own time and time zone. You can change or clear it in the task
details. For a repeat, the next occurrence keeps the reminder's time of day
and its calendar-day offset from the occurrence. When a clock change skips
that time, OpenTodo uses the first valid time after the gap. If the clock
repeats a time, OpenTodo uses the earlier instant.

To receive alerts, open **Settings > Notifications** on each device. Choose
**Turn on notifications**, allow the browser permission, then choose
**Send test notification**. On iOS and iPadOS, add OpenTodo to the Home Screen
and open it from there. You can turn notifications off on each device.
The alert says **Reminder**. Enable **Show task text in notifications** to
also show the task title, including on the lock screen. Tap the alert to open
the task. On a shared device, turn off notifications before signing out.
[WebKit Home Screen Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

In a shared list, the person who saves the reminder gets the alert. An editor
can change the reminder. OpenTodo checks access again before sending. Native
OpenTodo backups carry reminders set by the exporting user on their owned tasks
and restore them for the importing user. Microsoft To Do reminders stay in
notes. A future import flow can offer to activate them with consent.

## Configure the Todo server

Reminders work with OpenOak Account and with local accounts in a standalone
Todo deployment. Apply the Todo database migrations before starting the
updated app. Use HTTPS for the installed app.

Generate one VAPID key pair with `npx web-push generate-vapid-keys`. Set these
environment variables on the Todo server.

| Variable | Value |
| --- | --- |
| `VAPID_PUBLIC_KEY` | Generated public key. OpenTodo passes this to the browser. |
| `VAPID_PRIVATE_KEY` | Generated private key. Keep it on the server. |
| `VAPID_SUBJECT` | Contact URI such as `mailto:admin@example.org`. |
| `REMINDER_DISPATCH_SECRET` | Random scheduler secret. Generate it with `openssl rand -hex 32`. |

Store the private key and secret outside Git. Keep the keys stable across
deployments. If you rotate the VAPID keys, users must turn notifications on
again with the new key. Test with throwaway keys.
[Web Push key generation](https://github.com/web-push-libs/web-push#command-line)

## Dispatch every minute

Call the dispatcher every minute. Send `POST /api/reminders/dispatch` with
`Authorization: Bearer <REMINDER_DISPATCH_SECRET>`. The route returns
`401` if the secret is unset, missing, or wrong. It returns `503` if VAPID
settings are missing. If the cached schedule has no due reminders, the route
returns `{"skipped":"not-due"}` without querying PostgreSQL. Otherwise, a
successful response contains counts for claims, sends, retries, failures, and
skips.

Choose one scheduler.

1. **Cron or a systemd timer.** Load `TODO_ORIGIN` and
   `REMINDER_DISPATCH_SECRET` from private runtime configuration. Run this
   command every minute from any server that can reach Todo.

   ```sh
   curl --fail-with-body --silent --show-error --max-time 55 --request POST \
     --header "Authorization: Bearer ${REMINDER_DISPATCH_SECRET}" \
     "${TODO_ORIGIN}/api/reminders/dispatch"
   ```

2. **External cron service.** Configure an HTTPS POST to the same URL with the
   bearer header. Store the secret in the service's private configuration.
   Use `* * * * *` or the service's once-per-minute option.
3. **Vercel Cron.** Use a plan that supports per-minute jobs. Hobby supports
   daily schedules only. Vercel Cron sends GET and uses `CRON_SECRET` as its
   bearer token. Add the following adapter on your deployment branch at
   `apps/todo/app/api/reminders/cron/route.ts`. Add this exact path to the
   session-cookie bypass in `apps/todo/proxy.ts` so the adapter can check its
   own bearer token. Set a separate random `CRON_SECRET` and configure
   Vercel Cron to call `/api/reminders/cron` with `* * * * *`.
   [Vercel Cron plan limits](https://vercel.com/i/event-driven-architecture)
   [Vercel Cron request behavior](https://vercel.com/kb/guide/ship-a-express-app-on-vercel)

   ```ts
   import { matchesDispatchSecret } from "@/lib/todo-reminder-dispatch";
   import { POST } from "../dispatch/route";

   export const maxDuration = 60;

   export async function GET(request: Request) {
     const dispatchSecret = process.env.REMINDER_DISPATCH_SECRET;
     if (!dispatchSecret || !matchesDispatchSecret(process.env.CRON_SECRET, request.headers.get("authorization"))) {
       return new Response(null, { status: 401 });
     }
     return POST(new Request(request.url, {
       method: "POST",
       headers: { authorization: `Bearer ${dispatchSecret}` },
     }));
   }
   ```

## Delivery and recovery

Todo stores the next eligible reminder or retry time in the Next.js Data Cache.
If no delivery is pending, it stores an empty schedule. Changes that can make
a reminder eligible invalidate this cache. The dispatcher checks PostgreSQL
when the cache is empty due to expiration or invalidation, or when a reminder
is due. An hourly refresh catches missed invalidations. Between checks and
deliveries, a database such as Neon can sleep.

If you run OpenOak MCP, generate a second random secret and set
`REMINDER_INVALIDATION_SECRET` on both Todo and MCP. Set MCP's `TODO_PUBLIC_URL`
to the Todo deployment. MCP uses this secret to refresh Todo's schedule when
it changes a task and makes a reminder eligible. If the secret is unset or the
request fails, the hourly check picks up changes from MCP.

Each call claims and sends batches until no deliveries are due or the
dispatcher reaches its 40-second work budget. It finishes the last batch
before returning. Completed tasks and tasks in Trash are skipped. A device
must have opted in by the time the reminder was due. The server discards
reminders more than 24 hours late and allows the push broker to hold each
alert for up to five minutes. It removes subscriptions that return HTTP 404
or 410.

The server claims each task, reminder time, and device combination before
contacting the push broker. It retries HTTP 429 or 503 at most twice, after one
and two minutes. If a timeout or crash leaves the outcome unknown, the claim
prevents a second send. A push broker's acceptance does not confirm display
on the device.
