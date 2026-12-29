import { Plus } from "lucide-react";
import { button, Copy } from "./ui.tsx";

const NAME = "LocalField";
/** Opens Claude's own form with the name and address filled in. The person still presses Add there. */
export const claudeLink = (url: string) => `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: NAME, connectorUrl: url })}`;
/** Claude on the web can't reach an address that only exists on this PC. */
export const onlyOnPc = (url: string) => /^http:\/\/(localhost|127\.)/.test(url);

export const AddToClaude = ({ url, className = "" }: { url: string; className?: string }) => (
  <a href={claudeLink(url)} target="_blank" rel="noreferrer" className={button("main", `min-h-12 px-6 text-base ${className}`)}><Plus aria-hidden className="size-5" />Add to Claude</a>
);

/** For when the button opens the Claude app, which can land on its settings without the form. */
export function ClaudeByHand({ url }: { url: string }) {
  return (
    <details className="rounded-xl border border-line bg-panel">
      <summary className="px-4 py-3 font-semibold">No Add button in Claude?</summary>
      <div className="space-y-5 px-4 pb-4">
        <div><p className="mb-2">The Claude app may have opened instead of your browser. Copy this link and paste it into the address bar of a browser where you're signed in to Claude.</p><Copy text={claudeLink(url)} label="Copy link for your browser" /></div>
        <div>
          <p className="mb-2">Or fill in the form yourself. In Claude's settings, open <b>Connectors</b>, choose <b>Add custom connector</b> and enter these.</p>
          <dl className="space-y-2">
            {[["Name", NAME], ["Address", url]].map(([label, value]) => <div key={label} className="flex flex-wrap items-center gap-3"><dt className="w-16 text-sm text-dim">{label}</dt><dd className="code min-w-0 max-sm:order-last max-sm:basis-full sm:flex-1">{value}</dd><Copy text={value} label={`Copy ${label.toLowerCase()}`} /></div>)}
          </dl>
        </div>
      </div>
    </details>
  );
}
