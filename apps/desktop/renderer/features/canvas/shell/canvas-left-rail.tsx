"use client";

import { memo, type ReactNode } from "react";
import { FolderOpen, History, Images, Image as ImageIcon, LayoutGrid, ListTodo, Palette, Type, Video } from "lucide-react";
import { AddNodeMenu } from "./canvas-chrome";

function RailAction({ label, hint = label, children, onClick, disabled, pressed }: {
  label: string; hint?: string; children: ReactNode; onClick: () => void; disabled?: boolean; pressed?: boolean;
}) {
  return <span className="canvas-rail-action">
    <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</button>
    <span className="canvas-tool-hint" role="tooltip">{hint}</span>
  </span>;
}

export const CanvasLeftRail = memo(function CanvasLeftRail({ ready, leaving, connectionsReady, projectsOpen, libraryOpen,
  onAdd, onProjects, onLibrary, onGraphicDesign, onHistory, onTasks, onProjectFiles }: {
  ready: boolean; leaving: boolean; connectionsReady: boolean; projectsOpen: boolean; libraryOpen: boolean;
  onAdd: (type: string) => void; onProjects: () => void; onLibrary: () => void; onGraphicDesign: () => void;
  onHistory: () => void; onTasks: () => void; onProjectFiles: () => void;
}) {
  const disabled = !ready || leaving;
  return <nav className="editor-rail" aria-label="创作工具">
    <div className="canvas-rail-group" role="group" aria-label="添加节点">
      <span className="canvas-rail-action">
        <AddNodeMenu disabled={disabled} generationDisabled={!connectionsReady} onAdd={onAdd} onAssets={onLibrary} />
        <span className="canvas-tool-hint" role="tooltip">添加节点</span>
      </span>
      <RailAction label="新建图片节点" hint="图片生成" disabled={disabled || !connectionsReady} onClick={() => onAdd("image-generation")}><ImageIcon size={20} /></RailAction>
      <RailAction label="新建视频节点" hint="视频生成" disabled={disabled || !connectionsReady} onClick={() => onAdd("video-generation")}><Video size={20} /></RailAction>
      <RailAction label="新建提示词节点" hint="提示词" disabled={disabled} onClick={() => onAdd("prompt")}><Type size={20} /></RailAction>
      <RailAction label="打开平面设计" hint="平面设计 · 海报与宣传图" disabled={!ready} onClick={onGraphicDesign}><Palette size={20} /></RailAction>
    </div>
    <div className="canvas-rail-group" role="group" aria-label="素材与历史">
      <RailAction label="打开画布列表" hint="画布列表" pressed={projectsOpen} onClick={onProjects}><LayoutGrid size={20} /></RailAction>
      <RailAction label="打开节点与素材库" hint="节点与素材库" pressed={libraryOpen} onClick={onLibrary}><Images size={20} /></RailAction>
      <RailAction label="历史生成" hint="生成历史" onClick={onHistory}><History size={20} /></RailAction>
      <RailAction label="项目文件" disabled={!ready} onClick={onProjectFiles}><FolderOpen size={20} /></RailAction>
    </div>
    <div className="canvas-rail-group" role="group" aria-label="任务">
      <RailAction label="打开任务中心" hint="任务中心" onClick={onTasks}><ListTodo size={20} /></RailAction>
    </div>
  </nav>;
});
