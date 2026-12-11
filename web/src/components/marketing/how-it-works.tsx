const STEPS = [
  { title: "Register", text: "Create your account with your name, email, mobile number and a strong password." },
  { title: "Verify your email", text: "Confirm your address with the link or 6-digit code we email you." },
  { title: "Set up business & GST", text: "Enter your business details, address, PAN and GST registration, and tell us what you sell." },
  { title: "Start your free trial", text: "Pick a plan and your workspace is created, with a standard chart of accounts and a financial year." },
  { title: "Invite your team", text: "Add colleagues and your accountant with roles that limit what each person can do." },
];

/** Ordered workflow from sign-up to a working workspace. */
export function HowItWorks() {
  return (
    <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
      {STEPS.map((s, i) => (
        <li key={s.title} className="relative">
          <span className="num flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white" aria-hidden="true">{i + 1}</span>
          <h3 className="mt-3 text-base font-semibold text-ink"><span className="sr-only">Step {i + 1}: </span>{s.title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
