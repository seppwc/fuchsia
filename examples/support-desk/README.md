# Support Desk

Customers open tickets, and support staff answer them, all in the browser.

![A conversation between a customer and a staff member](./screenshot.png)

## Run it

You need Node.js `>=22.18` and pnpm. From the root of the repository:

```bash
pnpm install
pnpm --filter "support-desk^..." build
cd examples/support-desk
pnpm dev
```

Open <http://127.0.0.1:3000/accounts/sign-in>, and pick who you want to be. A few sample tickets are already there.

## Try this

1. Sign in as **Sam**, from the support staff. The queue shows who has waited longest.
2. Open "Charged twice in December" and reply. The ticket moves to "Waiting for the customer", and the terminal prints the message that Ada would get.
3. In a private window, sign in as **Ada**, and open the same ticket. Leave it open.
4. As Sam, close the ticket. Then send a reply as Ada: the page explains that the ticket was closed.
5. As Ada, open `/tickets/conversation?ticketId=tkt_sample_export`. It is Ben's ticket, so it looks like it does not exist.

Tickets are saved in `desk.db`. Delete that file to start again.

## Where to look

| To see | Look at |
| --- | --- |
| The rules: who waits for whom, and no replies to a closed ticket | `src/contexts/tickets/domain/ticket.ts` |
| The rules for opening a ticket | `src/contexts/tickets/domain/ticket-factory.ts` |
| Customers only seeing their own tickets | `src/contexts/tickets/access/can-view-ticket.ts` |
| A form that posts to a command, and explains what went wrong | `src/contexts/tickets/pages/conversation.html` |
| One context asking another for data | `src/contexts/accounts/index.ts` and `src/contexts/tickets/adapters/accounts-name-lookup.adapter.ts` |
| One context reacting to another | `src/contexts/notifications/subscribers/` |
| Two staff members changing a ticket at the same time | `src/contexts/tickets/adapters/sqlite-tickets.adapter.ts` |
| Cookies and the error page | `src/app.ts` |

`pnpm check` type-checks the app, enforces the architecture rules, and runs the examples in every operation and page.

## Before you use it for real

- **Anyone can sign in as anyone.** [Sign In with Cookies](../../apps/docs/pages/docs/tutorials/sign-in.mdx) shows how to check passwords.
- Set `SESSION_SECRET`, and serve it over HTTPS. Without HTTPS, browsers only keep the session cookie at `localhost`, and Safari not even there.
- To use it outside this repository, replace each `workspace:*` in `package.json` with a published version.

The [Build a Support Desk](../../apps/docs/pages/docs/tutorials/support-desk.mdx) tutorial explains the basics step by step, with a smaller app.
