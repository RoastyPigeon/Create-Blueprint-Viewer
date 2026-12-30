// Shared by the settings download panel and the two resource entry points in 思索.
export const exportSteps = [
  '在设置里展开「下载整合包资源导出模组」，按游戏版本和加载器下载 JAR，放入该整合包的 mods 文件夹。',
  '启动整合包并进入存档。按 Esc，点暂停菜单左上角的「导出查看器资源」。',
  '导出完成会打开 blueprint-viewer-exports 文件夹。同一天多次导出时，选编号最大的 ZIP。把它原样拖进查看器，或在设置里点「导入整合包资源 ZIP / 手动 JAR」。',
];

export const exporterPanel = `    <details class="exporter-download"><summary>下载整合包资源导出模组 · 1.7.1</summary>
      <ul>
        <li><a download href="./downloads/viewer-export-1.20.1-Forge_47.4.13.jar">1.20.1 · Forge（JAR）</a></li>
        <li><a download href="./downloads/viewer-export-1.21.1-NeoForge_21.1.264.jar">1.21.1 · NeoForge（JAR）</a></li>
      </ul>
      <ol class="export-steps">${exportSteps.map((step) => `<li>${step}</li>`).join('')}</ol>
      <p class="hint">ZIP 包含模型、贴图、当前存档生效的配方、酿造表、包裹名单、物品名称、多方块尺寸和绑定目标。文件名包含实例名、游戏版本、加载器、日期。同一天导出的多份 ZIP 依次标为 v1、v2、v3。更新模组或改配方后，请重新导出并导入。</p>
    </details>`;
