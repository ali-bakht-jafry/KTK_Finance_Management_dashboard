"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setResidentNotice } from "@/lib/actions/residents";
import { useAction } from "@/hooks/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NoticeForm({ residentId, expectedLeavingDate, today, onSaved }: {
  residentId: string;
  expectedLeavingDate: string | null;
  today: string;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [date, setDate] = useState(expectedLeavingDate ?? today);
  const { pending, run } = useAction(setResidentNotice, () => {
    onSaved();
    router.refresh();
  });
  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      run({ residentId, leavingDate: date });
    }}>
      <p className="text-sm text-muted-foreground">
        Record advance notice here. The resident stays active, their bed stays occupied,
        and their rent and dues continue until you complete an actual checkout.
      </p>
      <div className="space-y-2">
        <Label htmlFor="notice-leaving-date">Expected leaving date</Label>
        <Input id="notice-leaving-date" type="date" value={date} min={today} required
          onChange={(event) => setDate(event.target.value)} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {expectedLeavingDate && <Button type="button" variant="outline" disabled={pending}
          onClick={() => run({ residentId, leavingDate: null })}>Cancel notice</Button>}
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save notice"}</Button>
      </div>
    </form>
  );
}
