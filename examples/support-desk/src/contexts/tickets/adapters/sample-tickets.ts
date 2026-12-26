import type { Id } from "fuchsiajs";
import type { Message, TicketState } from "../domain/ticket.ts";

const MS_PER_MINUTE = 60_000;

function message(authorId: string, authorName: string, minutesAgo: number, body: string): Message {
  const sentAt = new Date(Date.now() - minutesAgo * MS_PER_MINUTE);
  return { authorId, authorName, body, sentAt };
}

export function createSampleTickets(): readonly TicketState[] {
  return [
    {
      id: "tkt_sample_invoice" as Id<"ticket">,
      requesterId: "cus_ada",
      subject: "Charged twice in December",
      status: "open",
      messages: [
        message("cus_ada", "Ada", 190, "I see two payments of $29 for December. Is that right?"),
        message("agt_sam", "Sam", 150, "Thanks for telling us. Do both have the same date?"),
        message("cus_ada", "Ada", 45, "Yes, both are from December 3."),
      ],
    },
    {
      id: "tkt_sample_export" as Id<"ticket">,
      requesterId: "cus_ben",
      subject: "Export stops at 1,000 rows",
      status: "open",
      messages: [
        message(
          "cus_ben",
          "Ben",
          80,
          "Our report has about 4,000 rows, but the CSV file ends after 1,000.\n\nThere is no error message.",
        ),
      ],
    },
    {
      id: "tkt_sample_team" as Id<"ticket">,
      requesterId: "cus_ben",
      subject: "Adding a teammate",
      status: "answered",
      messages: [
        message("cus_ben", "Ben", 1500, "How do I invite someone to our account?"),
        message("agt_sam", "Sam", 1440, "Open Settings, then Team, and choose Invite."),
      ],
    },
    {
      id: "tkt_sample_password" as Id<"ticket">,
      requesterId: "cus_ada",
      subject: "Password reset email never arrived",
      status: "closed",
      messages: [
        message("cus_ada", "Ada", 4400, "I asked for a reset twice and got nothing."),
        message("agt_sam", "Sam", 4350, "It was held by our mail provider. I have sent it again."),
        message("cus_ada", "Ada", 4320, "Got it, thank you!"),
      ],
    },
  ];
}
