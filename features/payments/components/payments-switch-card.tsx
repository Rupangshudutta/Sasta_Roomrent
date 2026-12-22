"use client";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useFormAction } from "@/lib/forms/use-form-action";

import { setPaymentsEnabledAction } from "../actions";

/**
 * Admin on/off switch for online payments (issue #61). It replaces the PAYMENTS_ENABLED server
 * variable. Turning it on needs the chosen gateway's keys; the card names any that are missing
 * so the admin knows exactly which Worker secrets to add.
 */
export function PaymentsSwitchCard({
  enabled,
  gatewayLabel,
  missingKeys,
}: {
  enabled: boolean;
  gatewayLabel: string;
  missingKeys: string[];
}) {
  const { state, pending, formError, formProps } = useFormAction(setPaymentsEnabledAction);
  const on = state?.ok ? state.data.enabled : enabled;
  const canTurnOn = missingKeys.length === 0;

  return (
    <Card>
      <CardHeader
        title="Online payments"
        description="When on, room seekers see a UPI pay button for the booking token on accepted bookings."
      />
      <CardBody className="space-y-4 text-sm">
        <p className="flex items-center gap-2">
          {on ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}
          <span className="text-muted">New payments use {gatewayLabel}.</span>
        </p>
        {!on && !canTurnOn ? (
          <Alert tone="info" title={`${gatewayLabel} keys are missing`}>
            Add these as Cloudflare Worker secrets, then come back to switch payments on:{" "}
            <span className="font-mono">{missingKeys.join(", ")}</span>.
          </Alert>
        ) : null}
        {on && !canTurnOn ? (
          <Alert tone="error">
            The switch is on, but {gatewayLabel} is missing{" "}
            <span className="font-mono">{missingKeys.join(", ")}</span>, so no pay button shows.
          </Alert>
        ) : null}
        {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
        {formError ? <Alert tone="error">{formError}</Alert> : null}
        <form {...formProps}>
          <input type="hidden" name="enabled" value={on ? "off" : "on"} />
          <Button
            type="submit"
            size="sm"
            loading={pending}
            variant={on ? "outline" : "primary"}
            disabled={!on && !canTurnOn}
          >
            {on ? "Switch payments off" : "Switch payments on"}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
