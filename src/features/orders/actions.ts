"use server";

import { getCurrentUser } from "@/lib/auth/guard";
import { cancelTicket, createTicket, getTicket, myTickets, openTickets, type TicketResult, type TicketView } from "./service";

export async function createTicketAction(input: unknown): Promise<TicketResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session ended. Sign in again; the order is kept on this device." };
  if (!user.branch) return { ok: false, error: "Choose a branch first." };
  return createTicket(user, user.branch.id, input);
}

export async function openTicketsAction(): Promise<TicketView[]> {
  const user = await getCurrentUser();
  if (!user?.branch) return [];
  return openTickets(user, user.branch.id);
}

export async function myTicketsAction(): Promise<TicketView[]> {
  const user = await getCurrentUser();
  if (!user?.branch) return [];
  return myTickets(user, user.branch.id);
}

export async function getTicketAction(id: string): Promise<TicketView | null> {
  const user = await getCurrentUser();
  if (!user || typeof id !== "string") return null;
  return getTicket(user, id);
}

export async function cancelTicketAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  return cancelTicket(user, String(id));
}
