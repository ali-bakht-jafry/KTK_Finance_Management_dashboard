"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SecurityDepositForm } from "@/components/residents/security-deposit-form";

export function SecurityDepositDialog(props: {
  residentId: string; securityReceived: number; securityHeld: number; today: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm"><ShieldCheck /> Add security</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add security received</DialogTitle>
          <DialogDescription>Record a security deposit for this resident.</DialogDescription>
        </DialogHeader>
        <SecurityDepositForm {...props} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
