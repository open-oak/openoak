"use client";

import { ArchiveRestore, Download, LogOut, Trash2, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { buildVersion } from "../build-version";
import { cn } from "../lib/utils";

const rowGroup = "divide-y divide-border/40 overflow-hidden rounded-[calc(var(--radius,10px)+2px)] border border-border/50 bg-muted/20";

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      <h2 className="mb-2 px-0.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</h2>
      <div className={rowGroup}>{children}</div>
    </section>
  );
}

type RowAction =
  | { onClick: () => void; disabled?: boolean; href?: never; newTab?: never; htmlFor?: never }
  | { href: string; newTab?: boolean; onClick?: never; disabled?: never; htmlFor?: never }
  | { htmlFor?: string; href?: never; newTab?: never; onClick?: never; disabled?: never };

type RowText = { label: string; sublabel?: string | null };

export function SettingsRow({
  label,
  sublabel,
  icon,
  trailing,
  destructive,
  onClick,
  disabled,
  href,
  newTab,
  htmlFor,
}: RowText & RowAction & {
  icon?: ReactNode;
  trailing?: ReactNode;
  destructive?: boolean;
}) {
  const className = cn(
    "flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left",
    (onClick || href || htmlFor) && "cursor-pointer hover:bg-accent/40",
    (onClick || href) && "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
    destructive && "text-destructive",
  );
  const content = (
    <>
      {icon && <span aria-hidden="true" className="shrink-0">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium leading-tight">{label}</span>
        {sublabel && <span className="mt-0.5 block text-xs text-muted-foreground">{sublabel}</span>}
      </span>
      {trailing != null && <span className="shrink-0">{trailing}</span>}
    </>
  );

  if (onClick) return <button type="button" className={cn(className, "disabled:cursor-default disabled:opacity-50")} onClick={onClick} disabled={disabled}>{content}</button>;
  if (href) return <a className={className} href={href} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}>{content}</a>;
  if (htmlFor) return <label className={className} htmlFor={htmlFor}>{content}</label>;
  return <div className={className}>{content}</div>;
}

type DataAction = RowText & { onClick: () => void; disabled?: boolean };

export function DataSection({ recovery, importAction, restoreAction, exportAction }: {
  recovery?: DataAction;
  importAction?: DataAction;
  restoreAction?: DataAction;
  exportAction?: DataAction;
}) {
  return (
    <SettingsSection title="Data">
      {recovery && <SettingsRow {...recovery} icon={<Trash2 className="size-4" />} />}
      {importAction && <SettingsRow {...importAction} sublabel={importAction.sublabel ?? "Open a JSON backup"} icon={<Upload className="size-4" />} />}
      {restoreAction && <SettingsRow {...restoreAction} icon={<ArchiveRestore className="size-4" />} />}
      {exportAction && <SettingsRow {...exportAction} sublabel={exportAction.sublabel ?? "Download a JSON backup"} icon={<Download className="size-4" />} />}
    </SettingsSection>
  );
}

export function AccountSection({ name, email, accountUrl, onSignOut }: {
  name?: string | null;
  email?: string | null;
  accountUrl?: string;
  onSignOut: () => void;
}) {
  return (
    <SettingsSection title="Account">
      <SettingsRow label={name || "Account"} sublabel={email} />
      {accountUrl && <>
        <SettingsRow label="Account settings" href={`${accountUrl}/settings`} />
        <SettingsRow label="AI connections" href={`${accountUrl}/connected-ai`} />
      </>}
      <SettingsRow label="Sign out" icon={<LogOut className="size-4" />} onClick={onSignOut} destructive />
    </SettingsSection>
  );
}

export function AboutSection({ version, revision, legalUrl, onShowLicenses }: {
  version?: string;
  revision?: string;
  legalUrl?: string;
  onShowLicenses: () => void;
}) {
  return (
    <SettingsSection title="About">
      <SettingsRow label="Version" trailing={<span className="font-mono text-xs text-muted-foreground">{buildVersion(version, revision)}</span>} />
      {legalUrl && <SettingsRow label="Terms & privacy" href={legalUrl} newTab />}
      <SettingsRow label="Software licenses" sublabel="Open source acknowledgements" onClick={onShowLicenses} />
    </SettingsSection>
  );
}

export function SoftwareLicenses({ licenses }: {
  licenses: readonly { name: string; author: string; version?: string; license: string }[];
}) {
  return (
    <ul className={rowGroup}>
      {licenses.map(({ name, author, version, license }) => (
        <li key={name}>
          <SettingsRow
            label={name}
            sublabel={version ? `${author} · ${version}` : author}
            trailing={<span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">{license}</span>}
          />
        </li>
      ))}
    </ul>
  );
}
