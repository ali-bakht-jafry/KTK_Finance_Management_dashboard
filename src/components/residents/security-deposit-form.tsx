"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addResidentSecurityDeposit } from "@/lib/actions/security";
import { useAction } from "@/hooks/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPKR } from "@/lib/format";

export function SecurityDepositForm({ residentId, securityReceived, securityHeld, today, onSaved }: {
  residentId: string;
  securityReceived: number;
  securityHeld: number;
  today: string;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const request = useRef<{ payload: string; id: string } | null>(null);
  const { pending, run } = useAction(addResidentSecurityDeposit, () => {
    setAmount("");
    setNotes("");
    request.current = null;
    onSaved();
    router.refresh();
  });
  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      const payload = JSON.stringify({ amount, date, notes });
      if (!request.current || request.current.payload !== payload) {
        request.current = { payload, id: crypto.randomUUID() };
      }
      run({ residentId, amount, date, notes, requestId: request.current.id });
    }}>
      <div className="rounded-md border bg-muted/30 p-3 text-sm">
        <p>Total security received: <strong>{formatPKR(securityReceived)}</strong></p>
        <p>Currently refundable: <strong>{formatPKR(securityHeld)}</strong></p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="deposit-amount">Security received now (Rs.)</Label>
        <Input id="deposit-amount" type="number" inputMode="numeric" min="1" max="2147483647"
          step="1" required value={amount} onChange={(event) => setAmount(event.target.value)}
          aria-describedby="deposit-help" />
        <p id="deposit-help" className="text-xs text-muted-foreground">
          Enter only the additional amount received. Earlier deposits remain in the history.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="deposit-date">Received date</Label>
        <Input id="deposit-date" type="date" max={today} required value={date}
          onChange={(event) => setDate(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="deposit-notes">Note (optional)</Label>
        <Input id="deposit-notes" value={notes} maxLength={1000}
          onChange={(event) => setNotes(event.target.value)} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save security received"}</Button>
      </div>
    </form>
  );
}
