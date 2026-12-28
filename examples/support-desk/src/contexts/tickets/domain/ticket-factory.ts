import { factory, t, type Id } from "fuchsiajs";
import { TicketOpened } from "./ticket-events.ts";
import { Ticket, type Message } from "./ticket.ts";

export const TicketFactory = factory("TicketFactory", {
  creates: { Ticket },
  errors: {
    emptySubject: t.object({}),
    emptyMessage: t.object({}),
  },
  methods: {
    /** The author of the first message is the customer who asks. */
    open({ create, fail, emit }, id: Id<"ticket">, subject: string, message: Message) {
      if (subject.trim() === "") return fail.emptySubject({});
      if (message.body.trim() === "") return fail.emptyMessage({});
      emit(TicketOpened.create({ ticketId: id, subject }));
      return create.Ticket({
        id,
        requesterId: message.authorId,
        subject,
        status: "open",
        messages: [message],
      });
    },
  },
});
