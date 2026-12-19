import { z } from "zod";

import { GATEWAYS } from "@/lib/payments/types";

export const createOrderSchema = z.object({
  bookingId: z.uuid(),
  device: z.enum(["mobile", "desktop"]),
});

export const checkPaymentSchema = z.object({ paymentId: z.uuid() });

export const paymentGatewaySchema = z.object({ gateway: z.enum(GATEWAYS) });
