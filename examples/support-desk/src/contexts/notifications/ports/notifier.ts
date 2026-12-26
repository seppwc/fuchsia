import { writePort } from "fuchsiajs";

export const Notifier = writePort<{
  tellAgents(text: string): Promise<void>;
  tellCustomer(customerId: string, text: string): Promise<void>;
}>("Notifier");
