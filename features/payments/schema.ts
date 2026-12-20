import { z } from "zod";

import { GATEWAYS } from "@/lib/payments/types";

export const createOrderSchema = z.object({
  bookingId: z.uuid(),
  device: z.enum(["mobile", "desktop"]),
  /** Pay part of the token from the wallet (issue #46). The server decides how much. */
  useWallet: z.boolean().default(false),
});

export const checkPaymentSchema = z.object({ paymentId: z.uuid() });

export const paymentGatewaySchema = z.object({ gateway: z.enum(GATEWAYS) });
