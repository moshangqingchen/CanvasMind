"use client";

import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, CircleAlert, Clock3, Layers3, LoaderCircle, RefreshCw, X } from "lucide-react";
import type { SupplierRefreshResult } from "../lib/refresh-suppliers";
import { supplierModelChangeCounts } from "../lib/supplier-refresh-report";
import { billingAmount, billingSourceLabel, billingTodayAmount } from "../lib/supplier-billing-display";
import { useDialogFocus } from "./use-dialog-focus";
import styles from "./supplier-refresh-details.module.css";
import { InformationGrid } from "./information-layout";

type RefreshStatus = "updated" | "partial" | "failed" | "empty" | "unconfigured" | "unconfirmed" | "idle";
const STATUS_LABELS: Record<RefreshStatus, string> = {
  updated: "已更新", partial: "局部数据", failed: "刷新失败", empty: "返回模型：0",
  unconfigured: "未配置 Key", unconfirmed: "本次数据：—", idle: "尚未刷新",
};

export function SupplierRefreshIndicator({ status = "idle", running = false, label }: {
  status?: RefreshStatus; running?: boolean; label?: string;
}) {
  const Icon = running ? LoaderCircle : status === "updated" || status === "empty" ? CheckCircle2
    : status === "failed" ? CircleAlert : status === "partial" ? AlertTriangle : Clock3;
  return <span className={styles.indicator} data-status={running ? "running" : status}>
    <Icon size={14} aria-hidden="true" className={running ? styles.spin : undefined} />
    <span>{running ? "正在刷新" : label ?? STATUS_LABELS[status]}</span>
  </span>;
}

function checkedLabel(value?: string) {
  return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString("zh-CN") : "尚未取得刷新记录";
}

export function SupplierRefreshDetails({ supplierName, result, running, canRefresh, onRefresh, onClose }: {
  supplierName: string;
  result?: SupplierRefreshResult;
  running: boolean;
  canRefresh: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const ref = useDialogFocus(true, onClose);
  if (typeof document === "undefined") return null;
  const connections = result?.connections ?? [];
  const groups = result?.groupChanges;
  const firstDiscoveredGroups = groups?.firstDiscovered ?? [];
  const { catalog, keys } = supplierModelChangeCounts(result);
  const directoryChanges = result?.directoryModelChanges ?? [];
  const interfaces = connections.reduce((count, item) => count + item.interfaceChanges.length, 0);
  const prices = connections.reduce((count, item) => count + item.priceChanges.length, 0);
  const keyConnections = connections.filter(item => item.status !== "unconfigured");
  const confirmed = keyConnections.filter(item => item.status === "updated" || item.status === "empty").length;
  const issues = [
    ...(result?.directory && result.directory.status !== "updated" ? [{ name: "供应商目录", message: result.directory.message }] : []),
    ...keyConnections.filter(item => !["updated", "empty"].includes(item.status)).map(item => ({ name: item.name, message: item.message })),
    ...connections.flatMap(item => item.modelIssues?.length ? [{
      name: `${item.name} · 接口`, message: `${item.modelIssues.length} 个模型的接口字段。${item.modelIssues[0]!.message}`,
    }] : []),
    ...connections.flatMap(item => {
      const failedPrices = item.priceIssues?.filter(model => model.failed) ?? [];
      return failedPrices.length ? [{ name: `${item.name} · 价格`, message: `${failedPrices.length} 个模型价格读取未完成。${failedPrices[0]!.message}` }] : [];
    }),
    ...(result?.keySync && result.keySync.status !== "live" ? [{ name: "账号密钥同步", message: result.keySync.message }] : []),
    ...(result?.billing && ["failed", "partial"].includes(result.billing.status) ? [{ name: "余额与累计消耗", message: result.billing.error ?? result.billing.unitNote ?? "部分数据尚未读取，已有数值保留。" }] : []),
    ...(result?.billing?.todayStatus === "failed" ? [{ name: "今日消耗", message: result.billing.todayError ?? "读取未完成，保留上次数据。" }] : []),
  ];
  const groupChangeCount = (groups?.added.length ?? 0) + (groups?.missing.length ?? 0) + (groups?.renamed.length ?? 0);
  const changesAvailable = Boolean(result && !result.snapshotOnly);
  const groupChangesKnown = groupChangeCount + firstDiscoveredGroups.length > 0 || result?.directory?.groupsComparable;
  const billingSource = billingSourceLabel(result?.billing);
  return createPortal(<div className={`${styles.backdrop} neural-settings`} onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby="supplier-refresh-title"
      aria-describedby="supplier-refresh-description" tabIndex={-1} className={styles.modal}>
      <header className={styles.header}>
        <div><p>供应商状态</p><h2 id="supplier-refresh-title">供应商刷新详情</h2></div>
        <button className={styles.close} type="button" aria-label="关闭刷新详情" onClick={onClose}><X size={19} /></button>
      </header>
      <div className={styles.body}>
        <section className={styles.hero} aria-label="刷新概况">
          <div className={styles.heroHeading}><h3>{supplierName}</h3><SupplierRefreshIndicator status={result?.status} running={running} /></div>
          <p id="supplier-refresh-description">{running ? "正在读取此供应商的目录与已保存连接，完成后结果会更新在这里。" : result?.message ?? "尚未保存刷新记录。配置供应商后，可单独刷新并查看具体变化。"}</p>
          <small>{result?.checkedAt ? `最近读取：${checkedLabel(result.checkedAt)}` : "尚未取得刷新记录"}</small>
          {result?.snapshotOnly && <p className={styles.note}>仅展示已保存状态；刷新后可查看本次变化。</p>}
          <div className={styles.metrics}>
            <div><span>Key 读取成功</span><strong>{confirmed}<small> / {keyConnections.length}</small></strong></div>
            <div><span>官网新增 / 未再返回</span><strong>{changesAvailable && result?.directory?.status === "updated"
              ? <>{catalog.added || (result.directory.modelsComparable ? 0 : "—")}<small> / {catalog.missing || (result.directory.modelsComparable ? 0 : "—")}</small></> : "—"}</strong>
              {catalog.first > 0 && <small>首次发现 {catalog.first}</small>}</div>
            <div><span>Key 新增 / 未再返回</span><strong>{changesAvailable && confirmed
              ? <>{keys.added || (result?.keysComparable ? 0 : "—")}<small> / {keys.missing || (result?.keysComparable ? 0 : "—")}</small></> : "—"}</strong>
              {keys.first > 0 && <small>首次发现 {keys.first}</small>}</div>
            <div><span>接口 / 价格变化</span><strong>{changesAvailable && (interfaces || prices || result?.keysComparable) ? <>{interfaces}<small> / {prices}</small></> : "—"}</strong></div>
          </div>
        </section>
        {changesAvailable && directoryChanges.length > 0 && <section className={styles.section} aria-label="官网型号变化">
          <div className={styles.sectionHeading}><h3>官网型号变化</h3><small>{directoryChanges.length} 个分组</small></div>
          <p>按分组和完整型号对比。各组 Key 的可见范围单独列在「连接与模型」。</p>
          {catalog.first > 0 && <p>首次发现的型号缺少完整旧目录，无法确认何时新增。</p>}
          <div className={styles.modelChanges}>{directoryChanges.map(change => (
            <details key={change.supplierGroupId || change.id} open={directoryChanges.length < 4}>
              <summary>
                <strong>{change.label}</strong>{change.label !== change.id && <> · <code>{change.id}</code></>}
                {change.supplierGroupId && <> · 编号 {change.supplierGroupId}</>}
                {change.added.length > 0 && <> · 新增 {change.added.length}</>}
                {change.missing.length > 0 && <> · 未再返回 {change.missing.length}</>}
                {change.firstDiscovered.length > 0 && <> · 首次发现 {change.firstDiscovered.length}</>}
              </summary>
              {([["added", "新增"], ["missing", "未再返回"], ["firstDiscovered", "首次发现"]] as const).map(([key, label]) =>
                change[key].length > 0 && <div key={key} className={styles.directoryIds} data-change={key}>
                  <span>{label}</span><div>{change[key].map(id => <code key={id}>{id}</code>)}</div>
                </div>)}
            </details>
          ))}</div>
        </section>}
        {issues.length > 0 && <section className={styles.issues} aria-label="待处理事项">
          <h3><CircleAlert size={17} />读取详情（{issues.length}）</h3>
          <ul>{issues.map((issue, index) => <li key={`${issue.name}:${index}`}><strong>{issue.name}</strong><p>{issue.message}</p></li>)}</ul>
        </section>}
        {result?.directory && <section className={styles.section} aria-label="目录读取结果">
          <div className={styles.sectionHeading}><h3><Layers3 size={17} />供应商目录</h3><SupplierRefreshIndicator status={result.directory.status} /></div>
          <p>{result.directory.message}</p>
          {result.directory.checkedAt && <small>读取时间：{checkedLabel(result.directory.checkedAt)}</small>}
        </section>}
        {result?.keySync && <section className={styles.section} aria-label="密钥同步详情">
          <div className={styles.sectionHeading}><h3>账号密钥同步</h3><SupplierRefreshIndicator status={result.keySync.status === "live" ? "updated" : result.keySync.status} /></div>
          <p>{result.keySync.message}</p>
          <div className={styles.inlineCounts}><span>自动填入 <strong>{result.keySync.imported}</strong></span><span>保留已有 <strong>{result.keySync.preserved}</strong></span><span>跳过 <strong>{result.keySync.skipped}</strong></span></div>
        </section>}
        {result?.billing && <section className={styles.section} aria-label="账务读取结果">
          <div className={styles.sectionHeading}><h3>余额与消耗</h3><SupplierRefreshIndicator status={result.billing.status === "live" ? "updated" : ["partial", "failed"].includes(result.billing.status) ? result.billing.status as "partial" | "failed" : "unconfirmed"} /></div>
          <div className={styles.inlineCounts}><span>余额 <strong>{billingAmount(result.billing.balance, result.billing.balanceUnit ?? result.billing.unit)}{result.billing.status === "failed" && result.billing.balance !== undefined ? "（上次）" : ""}</strong></span><span>累计消耗 <strong>{billingAmount(result.billing.used, result.billing.usedUnit ?? result.billing.unit)}{result.billing.status === "failed" && result.billing.used !== undefined ? "（上次）" : ""}</strong></span><span>今日消耗 <strong>{billingTodayAmount(result.billing)}</strong></span></div>
          {result.billing.unitNote && <p>{result.billing.unitNote}</p>}
          {result.billing.lastSuccessAt && <small>{result.billing.status === "failed" ? "上次成功" : "数据更新"}：{checkedLabel(result.billing.lastSuccessAt)}</small>}
          {billingSource && <p className={styles.note}>{billingSource}</p>}
          {result.billing.error && <p>{result.billing.error}</p>}
          {result.billing.todayError && <p>今日消耗：{result.billing.todayError}</p>}
        </section>}
        {groups && groupChangesKnown && !result?.snapshotOnly && <section className={styles.section} aria-label="分组变化详情">
          <div className={styles.sectionHeading}><h3>分组变化</h3><small>{[
            ...(groupChangeCount ? [`${groupChangeCount} 项变化`] : []),
            ...(firstDiscoveredGroups.length ? [`首次发现 ${firstDiscoveredGroups.length}`] : []),
          ].join("；") || "未发现变化"}</small></div>
          {groupChangeCount + firstDiscoveredGroups.length > 0 ? <div className={styles.groupChanges}>
            {firstDiscoveredGroups.length > 0 && <div><h4>首次发现分组（{firstDiscoveredGroups.length}）</h4><p>缺少完整旧基线，无法确认何时新增。</p><ul>{firstDiscoveredGroups.map(item => <li key={item.id}><strong>{item.label}</strong><code>{item.id}</code></li>)}</ul></div>}
            {groupChangeCount > 0 && <>
            <div><h4>新增分组（{groups.added.length}）</h4>{groups.added.length ? <ul>{groups.added.map(item => <li key={item.id}><strong>{item.label}</strong><code>{item.id}</code></li>)}</ul> : <p>无新增</p>}</div>
            <div><h4>未再返回（{groups.missing.length || (result?.directory?.groupsComparable ? 0 : "—")}）</h4>{groups.missing.length ? <ul>{groups.missing.map(item => <li key={item.id}><strong>{item.label}</strong><code>{item.id}</code></li>)}</ul> : <p>{result?.directory?.groupsComparable ? "无缺失" : "目录不完整"}</p>}</div>
            <div><h4>名称变化（{groups.renamed.length}）</h4>{groups.renamed.length ? <ul>{groups.renamed.map(item => <li key={item.id}><strong>{item.before} → {item.after}</strong><code>{item.id}</code></li>)}</ul> : <p>无更名</p>}</div>
            </>}
          </div> : <p>未发现公开分组变化。</p>}
          <p className={styles.note}>未再返回的分组保留在历史中；手动分组和自定义模型保持已有配置。</p>
        </section>}
        <section className={styles.section} aria-label="连接与模型详情">
          <div className={styles.sectionHeading}><h3>连接与模型</h3><small>{keyConnections.length} 个已配置 Key{connections.length > keyConnections.length && <> · {connections.length - keyConnections.length} 项未配置</>}</small></div>
          {connections.length ? <div className={styles.connections}>{connections.map(item => <article key={item.id} className={styles.connection}>
            <div className={styles.connectionHeading}><div><h4>{item.name}</h4></div><SupplierRefreshIndicator status={item.status} /></div>
            <InformationGrid items={[
              { label: "分组", value: item.group ?? item.groupId ?? "未指定分组" }, { label: "已保存模型", value: item.modelCount },
              ...(item.checkedAt ? [{ label: "最近尝试", value: checkedLabel(item.checkedAt) }] : []),
              ...(item.lastSuccessAt ? [{ label: "上次成功", value: checkedLabel(item.lastSuccessAt) }] : []),
            ]} />
            <p>{item.message}</p>
            {!!item.modelIssues?.length && <details className={styles.modelIssues}>
              <summary><SupplierRefreshIndicator status="unconfirmed" label={`接口字段（${item.modelIssues.length} 个模型）`} /></summary>
              <ul>{item.modelIssues.map(model => <li key={model.id}><strong>{model.name}</strong><code>{model.id}</code><p>{model.message}</p></li>)}</ul>
            </details>}
            {!!item.priceIssues?.length && <details className={styles.modelIssues}>
              <summary><SupplierRefreshIndicator status={item.priceIssues.some(model => model.failed) ? "partial" : "unconfirmed"}
                label={`价格记录（${item.priceIssues.length} 个模型）`} /></summary>
              <ul>{item.priceIssues.map(model => <li key={model.id}><strong>{model.name}</strong><code>{model.id}</code><p>{model.message}</p></li>)}</ul>
            </details>}
            {changesAvailable && item.modelAddedIds.length + (item.modelFirstDiscoveredIds?.length ?? 0) + item.modelRemovedModels.length + item.interfaceChanges.length + item.priceChanges.length > 0 && <div className={styles.modelChanges}>
              {!!item.modelFirstDiscoveredIds?.length && <details open><summary>首次发现模型（{item.modelFirstDiscoveredIds.length}）</summary><p>缺少同一身份的完整旧基线，无法确认何时新增。</p><ul>{item.modelFirstDiscoveredIds.map(id => <li key={id}><code>{id}</code></li>)}</ul></details>}
              {item.modelAddedIds.length > 0 && <details open><summary>新增模型（{item.modelAddedIds.length}）</summary><ul>{item.modelAddedIds.map(id => <li key={id}><code>{id}</code></li>)}</ul></details>}
              {item.modelRemovedModels.length > 0 && <details open><summary>未再返回的模型（{item.modelRemovedModels.length}）</summary><ul>{item.modelRemovedModels.map(model => <li key={model.id}><strong>{model.name}</strong><code>{model.id}</code></li>)}</ul></details>}
              {item.interfaceChanges.length > 0 && <details open><summary>接口变化（{item.interfaceChanges.length}）</summary><ul>{item.interfaceChanges.map(model => <li key={model.id}><strong>{model.name}</strong><code>{model.id}</code><span>{model.before} → {model.after}</span></li>)}</ul></details>}
              {item.priceChanges.length > 0 && <details open><summary>价格变化（{item.priceChanges.length}）</summary><ul>{item.priceChanges.map(model => <li key={model.id}><strong>{model.name}</strong><code>{model.id}</code><span>{model.before} → {model.after}</span></li>)}</ul></details>}
            </div>}
          </article>)}</div> : <p>尚未保存连接。可在供应商配置中添加分组与 Key，再读取实际可用模型。</p>}
        </section>
      </div>
      <footer className={styles.footer}><p>刷新会更新已保存目录与连接资料；未完成的项目保留上次配置。</p><div>
        <button type="button" disabled={!canRefresh || running} onClick={onRefresh} className={styles.refresh}><RefreshCw size={15} className={running ? styles.spin : undefined} />{running ? "正在刷新…" : "重新刷新此供应商"}</button>
        <button type="button" onClick={onClose}>完成</button>
      </div></footer>
    </section>
  </div>, document.body);
}
