import { post } from "./dispatch";
import type { EvAnalysis, EvBatch, EvEvent } from "../lib/evidence";

export type RawEvidence = { batches: EvBatch[]; events: EvEvent[]; analyses: EvAnalysis[] };

/** Real (non-sample) batches, key events and photo readings, for the pitch numbers. Coordinators only. */
export const fetchEvidence = () => post<RawEvidence>({}, "/api/evidence");
