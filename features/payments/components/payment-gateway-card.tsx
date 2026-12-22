"use client";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useFormAction } from "@/lib/forms/use-form-action";
import type { GatewayId } from "@/lib/payments/types";
import { cn } from "@/lib/utils/cn";

import { setPaymentGatewayAction } from "../actions";
import { paymentGatewaySchema } from "../schema";

type Option = { id: GatewayId; label: string; configured: boolean };

/**
 * Admin switch for the gateway that NEW booking-token orders use. Orders already open keep
 * their own gateway until they are paid or expire. A gateway without its server keys cannot
 * be picked (the action refuses it too).
 */
export function PaymentGatewayCard({
  active,
  options,
  paymentsEnabled,
}: {
  active: GatewayId | null;
  options: Option[];
  paymentsEnabled: boolean;
}) {
  const { state, pending, formError, formProps } = useFormAction(setPaymentGatewayAction, {
    schema: paymentGatewaySchema,
  });
  const current = state?.ok ? state.data.gateway : active;

  return (
    <Card>
      <CardHeader
        title="Payment gateway"
        description="Paysharp is the primary gateway; switch to Cashfree or Zoho Payments if it is down."
      />
      <CardBody className="space-y-4">
        {!paymentsEnabled ? (
          <Alert tone="info">
            Online payments are off, so room seekers do not see the pay button yet. Switch them on
            in the card above once the chosen gateway has its keys.
          </Alert>
        ) : null}
        {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
        {formError ? <Alert tone="error">{formError}</Alert> : null}
        <form {...formProps} className="space-y-3">
          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="sr-only">Gateway for new payments</legend>
            {options.map((option) => (
              <label
                key={option.id}
                className={cn(
                  "border-border flex items-start gap-3 rounded-lg border p-3 text-sm",
                  option.configured ? "cursor-pointer" : "cursor-not-allowed opacity-70",
                  current === option.id && "border-primary ring-primary/30 ring-2",
                )}
              >
                <input
                  type="radio"
                  name="gateway"
                  value={option.id}
                  defaultChecked={current === option.id}
                  disabled={!option.configured}
                  className="mt-1"
                />
                <span className="space-y-1">
                  <span className="block font-medium">{option.label}</span>
                  {current === option.id ? <Badge tone="success">In use</Badge> : null}
                  {!option.configured ? <Badge tone="warning">Keys missing</Badge> : null}
                </span>
              </label>
            ))}
          </fieldset>
          <Button type="submit" loading={pending} size="sm">
            Save gateway
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
