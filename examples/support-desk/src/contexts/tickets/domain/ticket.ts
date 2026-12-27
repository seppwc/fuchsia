import { aggregate, t, type Infer } from "fuchsiajs";
import { TicketAnswered, TicketOpened } from "./ticket-events.ts";

const MessageSchema = t.object({
  authorId: t.string(),
  authorName: t.string(),
  body: t.string(),
  sentAt: t.date(),
});

const TicketStateSchema = t.object({
  id: t.id("ticket"),
  requesterId: t.string(),
  subject: t.string(),
  /** An "open" ticket waits for the staff, and an "answered" one for the customer. */
  status: t.enum(["new", "open", "answered", "closed"]),
  messages: t.array(MessageSchema),
});

export type Message = Infer<typeof MessageSchema>;
export type TicketState = Infer<typeof TicketStateSchema>;
export type TicketStatus = TicketState["status"];

export const Ticket = aggregate("Ticket", {
  state: TicketStateSchema,
  errors: {
    notNew: t.object({}),
    emptySubject: t.object({}),
    emptyMessage: t.object({}),
    ticketClosed: t.object({}),
  },
  actions: {
    open({ state, fail, emit }, message: Message) {
      if (state.status !== "new") return fail.notNew({});
      if (state.subject.trim() === "") return fail.emptySubject({});
      if (message.body.trim() === "") return fail.emptyMessage({});
      emit(TicketOpened.create({ ticketId: state.id, subject: state.subject }));
      return { ...state, status: "open", messages: [message] };
    },
    reply({ state, fail, emit }, message: Message) {
      if (state.status === "closed") return fail.ticketClosed({});
      if (message.body.trim() === "") return fail.emptyMessage({});
      const messages = [...state.messages, message];
      if (message.authorId === state.requesterId) return { ...state, status: "open", messages };

      const { id: ticketId, requesterId, subject } = state;
      emit(TicketAnswered.create({ ticketId, requesterId, subject }));
      return { ...state, status: "answered", messages };
    },
    close({ state, fail }) {
      if (state.status === "closed") return fail.ticketClosed({});
      return { ...state, status: "closed" };
    },
  },
});
