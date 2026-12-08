import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret } from "./auth-server";
import type { DraftOwner } from "./note-draft-store";

export function draftOwnerReceipt(ownerId: string) {
  return createHmac("sha256", authSecret).update("outline-draft-owner:").update(ownerId).digest("hex");
}

export function hasDraftOwnerReceipt(owner: DraftOwner) {
  if (typeof owner?.ownerId !== "string" || owner.ownerId.length > 128 ||
      typeof owner.receipt !== "string" || !/^[a-f0-9]{64}$/.test(owner.receipt)) return false;
  return timingSafeEqual(Buffer.from(owner.receipt, "hex"), Buffer.from(draftOwnerReceipt(owner.ownerId), "hex"));
}
