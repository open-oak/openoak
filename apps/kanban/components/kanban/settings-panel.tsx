"use client";

import { createContext, useContext, useId, useState } from "react";
import { SettingsDialog } from "@openoak/shared/chrome/settings-dialog";
import {
  AboutSection, AccountSection, DataSection, SettingsRow, SettingsSection, SoftwareLicenses,
} from "@openoak/shared/chrome/settings-sections";
import type { KanbanList } from "@/lib/kanban-data";
import { authClient } from "@/lib/auth-client";
import { licenses } from "./constants";

const AccountUrlContext = createContext<string | undefined>(undefined);

export function SettingsAccountProvider({ accountUrl, children }: { accountUrl: string; children: React.ReactNode }) {
  return <AccountUrlContext.Provider value={accountUrl}>{children}</AccountUrlContext.Provider>;
}

export function SettingsPanel({
  open, name, email,
  boardCount, onClose, canDeleteBoard = true,
  onDeleteBoard,
  doneList,
  onExportBoards, onImportBoards, onOpenArchive,
}: {
  open: boolean;
  name?: string | null;
  email?: string | null;
  boardCount: number; canDeleteBoard?: boolean;
  onClose: () => void;
  onDeleteBoard: () => void;
  doneList?: { id?: string; lists: KanbanList[]; onChange: (listId: string | null) => void };
  onExportBoards: () => void;
  onImportBoards: () => void;
  onOpenArchive?: () => void;
}) {
  const [showLicenses, setShowLicenses] = useState(false);
  const accountUrl = useContext(AccountUrlContext);
  const doneListId = useId();

  function close() {
    setShowLicenses(false);
    onClose();
  }

  async function signOut() {
    await authClient.signOut();
    window.localStorage.removeItem("openkanban-offline-account");
    const accountUrl = process.env.NEXT_PUBLIC_ACCOUNT_URL?.trim();
    window.location.assign(accountUrl ? `${accountUrl}/login` : "/login");
  }

  return (
    <SettingsDialog
      open={open}
      onClose={close}
      title={showLicenses ? "Software licenses" : "Settings"}
      description={showLicenses ? "Open source acknowledgements" : undefined}
      onBack={showLicenses ? () => setShowLicenses(false) : undefined}
      returnFocus={(opener) => {
        const label = opener?.closest(".sidebar-expanded") ? "Open menu" : "Board actions";
        const triggers = document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`);
        Array.from(triggers).find((trigger) => trigger.getClientRects().length > 0)?.focus();
      }}
      className="max-md:top-[var(--kanban-viewport-offset-top,0px)] max-md:h-[var(--kanban-viewport-height,100dvh)]"
    >
      {showLicenses ? <SoftwareLicenses licenses={licenses} /> : <>
        {(doneList || canDeleteBoard) && (
          <SettingsSection title="Board">
            {doneList && (
              <SettingsRow
                label="Done list"
                htmlFor={doneListId}
                trailing={
                  <select id={doneListId} className="h-10 max-w-48 rounded-lg border border-input bg-card px-2.5 text-base md:text-sm" value={doneList.id ?? ""} onChange={(event) => doneList.onChange(event.target.value || null)}>
                    <option value="">None</option>
                    {doneList.lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
                  </select>
                }
              />
            )}
            {canDeleteBoard && (
              <SettingsRow
                label={boardCount > 1 ? "Delete board" : "Reset board"}
                sublabel={boardCount > 1 ? "Remove the active board" : "Clear the only board"}
                destructive
                onClick={onDeleteBoard}
              />
            )}
          </SettingsSection>
        )}

        <DataSection
          recovery={onOpenArchive ? { label: "Archive", sublabel: "View and restore archived cards", onClick: onOpenArchive } : undefined}
          importAction={{ label: "Import boards", onClick: onImportBoards }}
          exportAction={{ label: "Export boards", onClick: onExportBoards }}
        />
        <AccountSection name={name} email={email} accountUrl={accountUrl} onSignOut={signOut} />
        <AboutSection
          version={process.env.NEXT_PUBLIC_APP_VERSION}
          revision={process.env.NEXT_PUBLIC_BUILD_REVISION}
          legalUrl={process.env.NEXT_PUBLIC_LEGAL_URL?.trim()}
          onShowLicenses={() => setShowLicenses(true)}
        />
      </>}
    </SettingsDialog>
  );
}
