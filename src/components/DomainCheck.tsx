import type { Messages } from "@/i18n/messages";

/**
 * Asked before paying for the own-domain add-on: the add-on only connects a domain
 * the owner already has, so they must own one and add the DNS record themselves.
 * The required tick stops the pay buttons until they say they have one.
 */
export default function DomainCheck({ t }: { t: Messages["paidAddons"]["domainCheck"] }) {
  return (
    <div className="notice warn stack-tight domain-check">
      <strong>{t.title}</strong>
      <span className="small">{t.text}</span>
      <span className="small">{t.noDomain}</span>
      <label className="row domain-check-tick">
        <input type="checkbox" name="hasDomain" required />
        <span>{t.confirm}</span>
      </label>
    </div>
  );
}
