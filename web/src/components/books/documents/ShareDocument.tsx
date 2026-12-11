"use client";

import { useState } from "react";
import { Copy, Mail, MessageCircle } from "lucide-react";
import { Alert, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { cmpMoney } from "@/lib/books/decimal";
import { date, money } from "@/lib/format";
import type { DocumentDetail } from "@/lib/books/types";

type Channel = "email" | "whatsapp";

/** Digits for wa.me: a 10-digit Indian mobile gets the 91 country code; anything else is used as typed (digits only). */
export function waNumber(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  return d;
}

function message(doc: DocumentDetail, noun: string, dueLabel = "Due date"): string {
  const seller = doc.seller.trade_name || doc.seller.legal_name || doc.seller.name;
  const owing = doc.outstanding !== null && cmpMoney(doc.outstanding, "0") > 0 && doc.outstanding !== doc.grand_total;
  return [
    `Dear ${doc.party_name ?? doc.party.name},`,
    "",
    `Here are the details of ${noun} ${doc.number} dated ${date(doc.invoice_date)} from ${seller}:`,
    `Amount: ${money(doc.grand_total)}`,
    doc.due_date ? `${dueLabel}: ${date(doc.due_date)}` : null,
    owing ? `Balance due: ${money(doc.outstanding!)}` : null,
    "",
    "Thank you.",
    seller,
  ].filter((l) => l !== null).join("\n");
}

/** Email / WhatsApp buttons for a posted document. They open the user's own email app or WhatsApp with the message ready;
 *  nothing is sent from eGhai Books. The PDF is saved with Print / Save as PDF and attached by the user. */
export function ShareButtons({ doc, noun, dueLabel }: { doc: DocumentDetail; noun: string; dueLabel?: string }) {
  const toast = useToast();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const subject = `${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${doc.number} from ${doc.seller.trade_name || doc.seller.legal_name || doc.seller.name}`;

  function open(c: Channel) {
    setTo(c === "email" ? doc.party.email ?? "" : doc.party.phone ?? "");
    setText(message(doc, noun, dueLabel));
    setChannel(c);
  }

  function send() {
    if (channel === "whatsapp") {
      const n = waNumber(to);
      window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    } else {
      window.location.href = `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    }
    setChannel(null);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); toast.success("Message copied."); } catch { toast.error("Your browser did not allow copying. Select the text and copy it."); }
  }

  const badPhone = channel === "whatsapp" && to.trim() !== "" && waNumber(to).length < 10;
  const badEmail = channel === "email" && to.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());

  return (
    <>
      <Button variant="secondary" icon={<Mail size={16} aria-hidden />} onClick={() => open("email")}>Email</Button>
      <Button variant="secondary" icon={<MessageCircle size={16} aria-hidden />} onClick={() => open("whatsapp")}>WhatsApp</Button>
      <Modal
        open={channel !== null} onClose={() => setChannel(null)} size="md"
        title={channel === "whatsapp" ? `Send ${doc.number} on WhatsApp` : `Email ${doc.number}`}
        description={channel === "whatsapp"
          ? "Opens WhatsApp (app or web) with this message ready to send. Nothing is sent until you press send there."
          : "Opens your email app with this message ready to send. Nothing is sent until you press send there."}
        footer={
          <>
            <Button variant="ghost" icon={<Copy size={15} aria-hidden />} onClick={() => void copy()}>Copy message</Button>
            <Button variant="secondary" onClick={() => setChannel(null)}>Close</Button>
            <Button onClick={send} disabled={badPhone || badEmail}
              icon={channel === "whatsapp" ? <MessageCircle size={16} aria-hidden /> : <Mail size={16} aria-hidden />}>
              {channel === "whatsapp" ? "Open WhatsApp" : "Open email app"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {channel === "whatsapp" ? (
            <Input label="WhatsApp number" type="tel" inputMode="tel" autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)}
              error={badPhone ? "Enter the full mobile number." : undefined}
              hint={to.trim() ? "A 10-digit Indian number gets +91 added." : "Leave empty to choose the contact in WhatsApp."} />
          ) : (
            <Input label="To" type="email" autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)}
              error={badEmail ? "Enter a valid email address." : undefined}
              hint={to.trim() ? undefined : "No email is saved for this party. Type one, or add it in your email app."} />
          )}
          <Textarea label="Message" rows={9} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} />
          <Alert tone="info">
            To send the {noun} itself, use <strong>Print / Save as PDF</strong> first and attach the saved PDF{channel === "whatsapp" ? " in WhatsApp" : " to the email"}.
          </Alert>
        </div>
      </Modal>
    </>
  );
}
