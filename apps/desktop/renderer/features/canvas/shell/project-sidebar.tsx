"use client";

import { useEffect, useState } from "react";
import { FolderOpen, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import { type ProjectSummaryView, type RenameProjectResult } from "../../../lib/client-api";
import { ProjectActionDialog, type ProjectActionDialogState } from "../../../components/project-action-dialog";

interface ProjectContextMenuState {
  project: ProjectSummaryView;
  returnFocus: HTMLElement | null;
  x: number;
  y: number;
}

export function ProjectSidebar({
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onCreateProject,
  onCleanupProject,
  onOpenProjectFolder,
  onRenameProject,
  onDeleteProject,
}: {
  projects: ProjectSummaryView[];
  activeProjectId: string;
  onClose: () => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (title: string) => Promise<void>;
  onCleanupProject: (projectId: string) => Promise<void>;
  onOpenProjectFolder: (projectId: string) => Promise<void>;
  onRenameProject: (
    projectId: string,
    title: string,
  ) => Promise<RenameProjectResult>;
  onDeleteProject: (projectId: string) => Promise<string | undefined>;
}) {
  const [creating, setCreating] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [contextMenu, setContextMenu] =
    useState<ProjectContextMenuState | null>(null);
  const [dialogAction, setDialogAction] =
    useState<ProjectActionDialogState | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      setContextMenu(null);
      contextMenu.returnFocus?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [contextMenu]);

  const submit = async () => {
    const title = draftTitle.trim();
    if (!title || busy) return;
    setBusy(true);
    setError("");
    try {
      await onCreateProject(title);
      setDraftTitle("");
      setCreating(false);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "项目创建失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <aside
        className="project-sidebar mobile-open"
        aria-label="项目列表"
      >
      <div className="project-sidebar-head">
        <div className="project-sidebar-title"><span>项目</span><small>{projects.length}</small></div>

          <button
            className="icon-button"
            type="button"
            onClick={() => {
              setCreating((current) => !current);
              setError("");
            }}
            aria-label="新建项目"
            title="新建项目"
          >
            <MessageSquarePlus size={16} />
          </button>

      </div>
      {creating ? (
        <form
          className="project-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <input
            autoFocus
            value={draftTitle}
            onChange={(event) => setDraftTitle(event.target.value)}
            placeholder="项目名称"
            maxLength={160}
            disabled={busy}
          />
          <div>
            <button className="button primary small" type="submit" disabled={!draftTitle.trim() || busy}>
              创建
            </button>
            <button
              className="button small"
              type="button"
              onClick={() => setCreating(false)}
              disabled={busy}
            >
              取消
            </button>
          </div>
        </form>
      ) : null}
      <div className="project-list" role="list">
        {projects.map((project) => (
          <div
            className={`project-row ${project.id === activeProjectId ? "active" : ""}`}
            key={project.id}
            role="listitem"
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setContextMenu({
                project,
                returnFocus: event.currentTarget.querySelector<HTMLButtonElement>(".project-row-main"),
                x: Math.min(event.clientX, Math.max(8, window.innerWidth - 232)),
                y: Math.min(event.clientY, Math.max(8, window.innerHeight - 160)),
              });
            }}
          >
            <button
              className="project-row-main"
              type="button"
              onClick={() => project.id === activeProjectId ? onClose() : onSelectProject(project.id)}
              aria-current={project.id === activeProjectId ? "page" : undefined}
              title={project.title}
            >
              <span className="project-row-icon"><MessageSquarePlus size={14} /></span>
              <span className="project-row-copy">
                <strong>{project.title}</strong>
                <small>{new Date(project.updatedAt).toLocaleDateString("zh-CN")}</small>
              </span>
            </button>
          </div>
        ))}
      </div>
      {contextMenu ? (
        <>
          <button
            className="project-context-menu-backdrop"
            type="button"
            aria-label="关闭项目菜单"
            onClick={() => setContextMenu(null)}
          />
          <div
            className="project-context-menu"
            role="menu"
            aria-label={`${contextMenu.project.title} 的项目操作`}
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <span>{contextMenu.project.title}</span>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                setDialogAction({
                  mode: "rename",
                  project: contextMenu.project,
                  returnFocus: contextMenu.returnFocus,
                });
                setContextMenu(null);
                setError("");
              }}
            >
              <Pencil size={14} /> 重命名项目
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                const projectId = contextMenu.project.id;
                setContextMenu(null);
                setBusy(true);
                setError("");
                void onOpenProjectFolder(projectId)
                  .catch((nextError) => {
                    setError(
                      nextError instanceof Error
                        ? nextError.message
                        : "项目文件夹打开失败",
                    );
                  })
                  .finally(() => setBusy(false));
              }}
            >
              <FolderOpen size={14} /> 查看项目文件夹
            </button>
            <div className="project-context-menu-divider" />
            <button
              className="danger"
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                const project = contextMenu.project;
                setContextMenu(null);
                setDialogAction({ mode: "delete", project, returnFocus: contextMenu.returnFocus });
                setError("");
              }}
            >
              <Trash2 size={14} /> 删除项目
            </button>
          </div>
        </>
      ) : null}
      <div className="project-sidebar-foot">
        <button
          className="button danger small"
          type="button"
          onClick={(event) => {
            const project = projects.find((item) => item.id === activeProjectId);
            if (project) setDialogAction({ mode: "cleanup", project, returnFocus: event.currentTarget });
          }}
          disabled={busy || !activeProjectId}
        >
          <Trash2 size={13} /> 清理本项目草稿
        </button>
        {error ? <span className="field-note" role="alert">{error}</span> : null}
      </div>
      </aside>
      {dialogAction ? (
        <ProjectActionDialog
          key={`${dialogAction.mode}:${dialogAction.project.id}:${dialogAction.project.title}`}
          action={dialogAction}
          onClose={() => setDialogAction(null)}
          onRename={async (projectId, title) => {
            await onRenameProject(projectId, title);
          }}
          onDelete={async (projectId) => {
            await onDeleteProject(projectId);
          }}
          onCleanup={onCleanupProject}
        />
      ) : null}
    </>
  );
}
