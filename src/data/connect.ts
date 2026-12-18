import type { User } from "../auth/AuthContext";
import { supabase } from "../lib/supabase";
import { post } from "./dispatch";

/** Connecting a restaurant's kitchen data, and the surplus proposals the agent makes from it. */
export type Skipped = { name: string; code: string; params?: Record<string, number | string> };
export type Summary = {
  snapshotId: string | null; proposalId: string | null; candidates: number; skipped: number; totalPortions: number;
  belowThreshold: boolean; unreadRows: number; skippedList: Skipped[];
};
export type ProposalItem = {
  name: string; category: string; storage: string; tier: string; portions: number; remaining: number; expected: number; rate: number | null;
  basis: "forecast" | "trend" | "closing"; hoursToClose: number; preparedAt: string | null; safeUntil: string; minutesLeft: number; source: string; confidence: number;
};
export type Options = {
  fridgeCount: number; volunteerCount: number; computedAt: string;
  fridges: { id: string; code: string; name: string; area: string; distanceKm: number; room: number }[];
  volunteers: { name: string; transport: string; etaMin: number; pickupKm: number }[];
};
export type Proposal = {
  id: string; status: "pending" | "approved" | "declined" | "expired"; source: string; items: ProposalItem[]; skipped: Skipped[];
  totalPortions: number; safeUntil: string | null; options: Options | null; createdAt: string; decidedAt: string | null; decisionNote: string | null; batchId: string | null;
};
export type Connection = { closesAt: string; minPortions: number; keyPrefix: string | null; keyCreatedAt: string | null; lastSyncAt: string | null };

const connect = <T,>(body: Record<string, unknown>) => post<T>(body, "/api/connect");

export const saveSettings = (closesAt: string, minPortions: number) => connect<Record<string, never>>({ action: "settings", closesAt, minPortions });
export const createKey = () => connect<{ key: string; prefix: string }>({ action: "create_key" });
export const analyzeRows = (items: Record<string, string>[]) => connect<Summary>({ action: "analyze", items });
export const demoFeed = () => connect<Summary>({ action: "demo_feed" });
export const decideProposal = (payload: {
  proposalId: string; decision: "approve" | "decline"; note?: string; attested?: boolean; tempC?: number | null;
  allergens?: string[]; pickupMinutes?: number; selection?: { index: number; portions: number }[];
}) => connect<{ status: string; batchId?: string }>({ action: "decide", ...payload });
/** Which fridges and volunteers could take a proposal. Nothing is reserved. */
export const fetchOptions = (proposalId: string) => post<{ options: Options }>({ action: "proposal_options", proposalId });

export async function loadConnection(user: User): Promise<Connection | null> {
  const sb = supabase;
  if (!sb || user.mode === "local" || !user.restaurantId) return null;
  const { data, error } = await sb.from("data_connections").select("closes_at,min_portions,api_key_prefix,api_key_created_at,last_sync_at").eq("restaurant_id", user.restaurantId).maybeSingle();
  if (error) throw error;
  const r: any = data;
  if (!r) return null;
  return { closesAt: String(r.closes_at ?? "23:00").slice(0, 5), minPortions: r.min_portions ?? 5, keyPrefix: r.api_key_prefix ?? null, keyCreatedAt: r.api_key_created_at ?? null, lastSyncAt: r.last_sync_at ?? null };
}

export async function listProposals(user: User): Promise<Proposal[]> {
  const sb = supabase;
  if (!sb || user.mode === "local" || !user.restaurantId) return [];
  const { data, error } = await sb
    .from("surplus_proposals")
    .select("id,status,source,items,skipped,total_portions,safe_until,options,created_at,decided_at,decision_note,batch_id")
    .eq("restaurant_id", user.restaurantId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id, status: r.status, source: r.source, items: Array.isArray(r.items) ? r.items : [], skipped: Array.isArray(r.skipped) ? r.skipped : [],
    totalPortions: r.total_portions ?? 0, safeUntil: r.safe_until ?? null, options: r.options && r.options.computedAt ? (r.options as Options) : null,
    createdAt: r.created_at, decidedAt: r.decided_at ?? null, decisionNote: r.decision_note ?? null, batchId: r.batch_id ?? null,
  }));
}
