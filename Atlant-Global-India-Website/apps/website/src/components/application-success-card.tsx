import { useState, type MouseEvent } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";

type ApplicationBranding = "website" | "careers" | "franchise";

interface ApplicationSuccessCardProps {
  applicationType: string;
  referenceNumber?: string | null;
  heading?: string;
  message?: string;
  branding?: ApplicationBranding;
}

const defaultMessage =
  "Thank you for your interest in joining Atlant Global India. We have received your job application and will review your details. If your profile matches our requirements, our recruitment team will contact you.";

async function copyText(value: string, textNode: HTMLElement | null): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through to the compatibility copy method.
    }
  }

  const selection = window.getSelection();
  const previousSelection = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const range = document.createRange();
  const input = document.createElement("textarea");
  input.value = value;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand("copy");
  input.remove();
  if (previousFocus?.isConnected) previousFocus.focus();
  if (selection && previousSelection) {
    selection.removeAllRanges();
    selection.addRange(previousSelection);
  } else {
    selection?.removeAllRanges();
  }
  if (!copied) {
    textNode?.focus();
    throw new Error("Unable to copy the reference number. Select and copy it manually.");
  }
}

export function ApplicationSuccessCard({
  applicationType,
  referenceNumber,
  heading = "Application Submitted Successfully!",
  message = defaultMessage,
  branding = "website",
}: ApplicationSuccessCardProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  const copyReference = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!referenceNumber) return;
    setCopyError("");
    try {
      await copyText(referenceNumber, event.currentTarget.parentElement?.querySelector(".application-reference-number") ?? null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : "Unable to copy the reference number.");
    }
  };

  return (
    <section
      className={`application-success-card application-success-${branding}`}
      role="status"
      aria-live="polite"
      aria-labelledby="application-success-title"
    >
      <span className="application-success-check" aria-hidden="true"><Check size={18} strokeWidth={3} /></span>
      <span className="application-success-eyebrow">{applicationType}</span>
      <h2 id="application-success-title">{heading}</h2>
      <p className="application-success-message">{message}</p>
      {referenceNumber && <>
        <div className="application-success-divider" />
        <span className="application-reference-label">Your application reference number</span>
        <strong className="application-reference-number" tabIndex={-1}>{referenceNumber}</strong>
        <button className="application-copy-reference" type="button" onClick={copyReference}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? "Copied!" : "Copy Reference"}
        </button>
        {copyError && <p className="application-copy-error" role="alert">{copyError}</p>}
        <p className="application-reference-footer">
          Please keep this reference number for future communication regarding your application.
        </p>
      </>}
      <span className="application-success-brand" aria-label="Atlant Global India">
        <ShieldCheck size={14} aria-hidden="true" /> Atlant Global India
      </span>
    </section>
  );
}
