import {
  reconcile,
  type CatalogResource,
  type Observation,
  type ReconcilePlan,
} from "../../domain/discovery.js";

export function planDiscovery(existing: CatalogResource[], observations: Observation[], now: string): ReconcilePlan {
  return reconcile(existing, observations, now);
}
