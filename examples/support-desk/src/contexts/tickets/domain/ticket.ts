import { aggregate, t, type Infer } from "fuchsiajs";
import { TicketClosed, TicketOpened } from "./ticket-events.ts";

const TicketStateSchema = t.object({
  id: t.id("ticket"),
  requesterId: t.string(),
  subject: t.string(),
  status: t.enum(["new", "open", "closed"]),
});

export type TicketState = Infer<typeof TicketStateSchema>;

export const Ticket = aggregate("Ticket", {
  state: TicketStateSchema,
  errors: {
    notNew: t.object({ ticketId: t.id("ticket") }),
    notOpen: t.object({ ticketId: t.id("ticket") }),
  },
  actions: {
    open({ state, fail, emit }) {
      if (state.status !== "new") return fail.notNew({ ticketId: state.id });
      emit(TicketOpened.create({ ticketId: state.id, subject: state.subject }));
      return { ...state, status: "open" };
    },
    close({ state, fail, emit }) {
      if (state.status !== "open") return fail.notOpen({ ticketId: state.id });
      emit(TicketClosed.create({ ticketId: state.id }));
      return { ...state, status: "closed" };
    },
  },
});
