"use client";

import { KanbanSquare, PanelLeft, Plus, Settings, Users } from "lucide-react";
import { useId } from "react";
import { Button } from "@openoak/shared/ui/button";
import { Input } from "@openoak/shared/ui/input";
import type { Board, KanbanList } from "@/lib/kanban-data";
import { cn } from "@openoak/shared/lib/utils";
import { ListIcon } from "./primitives";

export function BoardSidebar({
  boards, sharedBoards = {},
  activeBoardId,
  lists,
  boardCounts,
  listCounts,
  glass,
  collapsed,
  mobile,
  newBoardName,
  onNewBoardNameChange,
  onCreateBoard,
  onCreateQuickBoard,
  onSelectBoard,
  onJumpToList,
  onToggleCollapsed,
  onExpand,
  onOpenSettings,
}: {
  boards: Board[]; sharedBoards?: Record<string, boolean>;
  activeBoardId: string;
  lists: KanbanList[];
  boardCounts: Record<string, number>;
  listCounts: Record<string, number>;
  glass: boolean;
  collapsed: boolean;
  mobile: boolean;
  newBoardName: string;
  onNewBoardNameChange: (value: string) => void;
  onCreateBoard: (event: React.FormEvent) => void;
  onCreateQuickBoard: () => void;
  onSelectBoard: (boardId: string) => void;
  onJumpToList: (listId: string) => void;
  onToggleCollapsed: () => void;
  onExpand: () => void;
  onOpenSettings: () => void;
}) {
  const boardNameId = useId();
  const expanded = (
    <div className="sidebar-expanded">
      {!mobile && (
        <div className="sidebar-header">
          <span className="brand-text">OpenKanban</span>
        </div>
      )}

      <div className="sidebar-content app-scroll-region">
        <nav className="sidebar-nav sidebar-group" aria-label="Boards">
          <p className="section-label">Boards</p>
          {boards.map((board) => (
            <button
              key={board.id}
              className={cn("nav-row", board.id === activeBoardId && "nav-row-active")}
              onClick={() => onSelectBoard(board.id)}
              aria-current={board.id === activeBoardId ? "true" : undefined}
            >
              {sharedBoards[board.id] ? <Users className="size-4" aria-label="Shared board" /> : <KanbanSquare className="size-4" aria-hidden="true" />}
              <span>{board.name}</span>
              <strong>{boardCounts[board.id] || 0}</strong>
            </button>
          ))}
        </nav>

        <form className="sidebar-board-form sidebar-group" onSubmit={onCreateBoard}>
          <p className="section-label">New board</p>
          <label className="sr-only" htmlFor={boardNameId}>Board name</label>
          <div className="inline-create-row">
            <Input id={boardNameId} value={newBoardName} onChange={(event) => onNewBoardNameChange(event.target.value)} placeholder="Board name" className="h-10" />
            <Button size="icon-touch" type="submit" aria-label="Create board">
              <Plus className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </form>

        <nav className="sidebar-nav sidebar-columns-nav sidebar-group" aria-label="Board lists">
          <p className="section-label">Lists</p>
          {lists.map((list) => (
            <button key={list.id} className="nav-row" onClick={() => onJumpToList(list.id)}>
              <ListIcon icon={list.icon} />
              <span>{list.name}</span>
              <strong>{listCounts[list.id] || 0}</strong>
            </button>
          ))}
        </nav>
      </div>

      <div className="sidebar-footer">
        {mobile ? null : (
          <button className="nav-row" onClick={onToggleCollapsed} aria-label="Collapse sidebar">
            <PanelLeft className="size-4" aria-hidden="true" />
            <span>Collapse sidebar</span>
          </button>
        )}
        <button className="nav-row" onClick={onOpenSettings}>
          <Settings className="size-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );

  if (mobile) return expanded;

  return (
    <aside className={cn("app-sidebar", collapsed && "app-sidebar-collapsed", glass ? "app-panel-glass" : "app-panel-solid")}>
      <div className="sidebar-rail" aria-label="Collapsed sidebar">
        <div className="rail-header">
          <span className="rail-brand" aria-hidden="true">📋</span>
        </div>

        <div className="rail-content">
          <nav className="rail-nav" aria-label="Boards">
            <div className="rail-section-marker" aria-hidden="true">
              <span />
            </div>
            {boards.map((board) => (
              <Button
                key={board.id}
                type="button"
                variant="ghost"
                size="icon"
                className={cn("rail-button", board.id === activeBoardId && "rail-button-active")}
                onClick={() => onSelectBoard(board.id)}
                aria-label={board.name}
                aria-current={board.id === activeBoardId ? "true" : undefined}
                title={board.name}
              >
                {sharedBoards[board.id] ? <Users className="size-4" aria-label="Shared board" /> : <KanbanSquare className="size-4" aria-hidden="true" />}
              </Button>
            ))}
            <Button type="button" variant="ghost" size="icon" className="rail-button" onClick={onCreateQuickBoard} aria-label="Create board" title="Create board">
              <Plus className="size-4" aria-hidden="true" />
            </Button>
          </nav>
        </div>

        <div className="rail-footer">
          <Button type="button" variant="ghost" size="icon" className="rail-button" onClick={onExpand} aria-label="Expand sidebar" title="Expand sidebar">
            <PanelLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="rail-button" onClick={onOpenSettings} aria-label="Settings" title="Settings">
            <Settings className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {expanded}
    </aside>
  );
}
