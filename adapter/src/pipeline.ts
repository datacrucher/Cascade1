import type { EventAttestation } from "@cascade/shared";
import type { Hex } from "viem";
import type { EventBus, Source } from "./events";
import { describeError, type Relayer, type RelayResult } from "./relayer";
import type { Signer } from "./signer";

export interface SubmitContext {
  source: Source;
  deliveryId?: string;
  repo?: string;
}

export interface Pipeline {
  /**
   * The ONE path every attestation takes (webhook and simulate alike):
   * received → sign (attester key) → relay attest() (relayer key) → confirmed, streaming each stage.
   */
  submit(a: EventAttestation, ctx: SubmitContext): Promise<RelayResult>;
}

export function createPipeline(deps: { signer: Signer; relayer: Relayer; bus: EventBus }): Pipeline {
  const { signer, relayer, bus } = deps;
  return {
    async submit(a, ctx) {
      const base = {
        source: ctx.source,
        sourceId: a.sourceId,
        deliveryId: ctx.deliveryId,
        repo: ctx.repo,
        projectId: a.projectId.toString(),
        version: a.version,
        evidenceURI: a.evidenceURI,
      };
      bus.emit({ ...base, stage: "received" });
      try {
        const eventId = signer.digest(a);
        const sig = await signer.sign(a);
        bus.emit({ ...base, stage: "signed", eventId });

        const result = await relayer.submit(a, [sig], (txHash: Hex) =>
          bus.emit({ ...base, stage: "tx_pending", eventId, txHash }),
        );
        bus.emit({
          ...base,
          stage: "confirmed",
          eventId: result.eventId ?? eventId,
          txHash: result.txHash,
          blockNumber: result.blockNumber.toString(),
          triggered: result.triggered.map(String),
        });
        return result;
      } catch (err) {
        bus.emit({ ...base, stage: "error", message: describeError(err) });
        throw err;
      }
    },
  };
}
