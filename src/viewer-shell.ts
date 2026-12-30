import project from '../package.json' with {type:'json'};
import { exporterPanel } from './ui/resource-guide.ts';

const settingsIcon = `<svg class="settings-gear" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
  <path fill="currentColor" fill-rule="evenodd" d="M8.3 1h3.4l.5 2.2 1.2.5 1.9-1.1 2.1 2.1-1.1 1.9.5 1.2 2.2.5v3.4l-2.2.5-.5 1.2 1.1 1.9-2.1 2.1-1.9-1.1-1.2.5-.5 2.2H8.3l-.5-2.2-1.2-.5-1.9 1.1-2.1-2.1 1.1-1.9-.5-1.2-2.2-.5V8.3l2.2-.5.5-1.2-1.1-1.9 2.1-2.1 1.9 1.1 1.2-.5ZM10 6.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 1 0 0-7.2Z"/>
</svg>`;

/**
 * [块] 查看器静态界面
 * 负责: 共享页面结构和初始控件，事件和运行状态由 main.ts 及各面板接管。
 * 接入: 在绑定事件前将 `viewerShell` 写入 #app。主题只改变样式，保留控件 ID。
 */
// 模板换行只用于排版。避免在行内控件之间生成会占宽的空白文本节点。
export const viewerShell = `
<header>
  <div class="brand"><span class="mark" aria-hidden="true"></span>
    <div><h1>机械动力 <span>蓝图查看器</span></h1>
      <small title="编辑暂存在本机，可导出新蓝图，不修改原文件，也不验证机器或红石实际运行。">蓝图工作台 · ${project.version}</small></div></div>
  <div class="blueprint-title" id="blueprint-title" hidden><span id="blueprint-name"></span>
    <button id="close" title="关闭蓝图" aria-label="关闭蓝图">×</button>
  </div>
  <div class="header-actions">
    <label class="appearance"><span>外观</span><select id="theme-picker" aria-label="外观"></select></label>
    <button id="ponder-open" title="问题引导、思索演示与动手练习" aria-haspopup="dialog">思索</button>
    <button id="new-blueprint" aria-haspopup="dialog">新建</button>
    <button id="open" class="primary">＋ 导入文件</button>
    <button id="recent-toggle" aria-expanded="false" aria-controls="recent-list">蓝图列表 ▾</button>
    <div id="recent-list" aria-label="蓝图列表" hidden>
      <div class="menu-tabs" role="tablist">
        <button type="button" role="tab" data-menu-tab="catalog">目录</button>
        <button type="button" role="tab" data-menu-tab="recent">最近</button>
      </div>
      <div data-pane="catalog">
        <div id="local-folder" hidden>
          <div class="menu-pane-head">
            <button id="folder-pick" title="只读当前目录的 .nbt 文件">选择目录</button>
            <button id="folder-grant" hidden>允许读取</button>
            <button id="folder-clear" title="不再记住这个目录，保留原文件" hidden>移除目录</button>
          </div>
          <div class="hint" id="folder-status" role="status"></div>
          <div id="folder-entries"></div>
        </div>
        <div class="menu-pane-head"><span id="folder" class="hint"></span><button id="refresh" class="small-button">刷新</button></div>
        <div id="schematics" class="hint">正在读取列表…</div></div>
      <div data-pane="recent" hidden></div>
    </div>
      <button id="settings-open" class="resource-chip" aria-haspopup="dialog" aria-label="设置" aria-describedby="resource-chip" title="设置 · 游戏资源、编辑快捷键、聚焦距离和流畅度检查">${settingsIcon}<span id="resource-chip">未加载资源</span></button>
  </div>
</header>
<main>
  <aside class="right">
    <div class="side-tabs" role="tablist" aria-label="侧栏">
      <button type="button" role="tab" data-tab="kinetic" hidden>彩虹调试</button>
      <button type="button" role="tab" data-tab="find">查看</button>
      <button type="button" role="tab" data-tab="overview">概览</button>
      <button type="button" role="tab" data-tab="blocks" title="选用方块、预览选区或开启配方书模式">方块库</button>
    </div>
    <section id="kinetic-section" data-panel="kinetic" hidden>
      <div id="kinetic-settings"></div>
    </section>
    <section data-panel="find" class="slice-panel"><h2>剖切</h2>
      <div id="slice-bar" data-open="true" hidden>
        <div class="slice-controls" id="slice-controls">
          <select id="slice-mode" aria-label="查看方式">
            <option value="all">完整结构</option>
            <option value="below">当前层及下方</option>
            <option value="above">当前层及上方</option>
            <option value="single">只看指定层</option>
          </select>
          <fieldset class="cut-axes"><legend class="sr-only">剖切方向</legend>
            <div class="axis-row">
              <label title="X 东西">
              <input type="radio" name="cut-axis" value="0">X</label>
              <label title="Y 上下">
              <input type="radio" name="cut-axis" value="1" checked>Y</label>
              <label title="Z 南北">
              <input type="radio" name="cut-axis" value="2">Z</label>
            </div>
          </fieldset>
          <div class="layer-row">
            <button id="prev" aria-label="上一层" title="上一层">−</button>
            <input id="layer" type="range" min="0" max="0" value="0" aria-label="当前层">
            <button id="next" aria-label="下一层" title="下一层">＋</button><span class="layer-label">第 <output id="layer-value">0</output> 层</span>
            <span class="layer-tubes" aria-hidden="true"></span>
          </div><span class="slice-sep"></span>
            <label class="ghost-option" title="隐藏的层以半透明显示">
            <input id="ghost-layers" type="checkbox">半透明</label><span class="ghost-wrap">
            <input id="ghost-opacity" type="range" min="0" max="100" step="1" value="12" aria-label="隐藏层不透明度" disabled><output id="ghost-opacity-value" for="ghost-opacity">12%</output></span>
            <button id="reset-view-memory" class="icon-button" disabled title="重置视角和剖切" aria-label="重置视角和剖切">↺</button>
            <button type="button" id="view-memory-note" class="info-tip" data-tip="剖切与视角说明">ⓘ</button>
        </div>
      </div><p class="hint" id="slice-empty">打开蓝图后可按层剖开查看。</p>
    </section>
    <section data-panel="find"><h2>查找与数量</h2>
      <div id="block-browser"></div>
    </section>
    <section data-panel="overview"><h2>结构概览</h2>
      <div id="summary" class="hint">尚未打开蓝图</div>
    </section>
    <section data-panel="overview"><h2>显示检查</h2>
      <div id="diagnostics" class="hint">载入后会列出未支持的外观和缺失资源。</div>
    </section>
    <section data-panel="blocks" class="recipe-panel" hidden>
      <div class="library-mode"><input type="checkbox" id="library-recipes" aria-label="配方书模式"><strong>配方书模式</strong><small>点方块选用 · 点「配方」查做法和用途</small></div>
      <div id="block-palette"></div>
      <div id="recipe-book" hidden></div>
    </section>
  </aside>
  <article class="workspace">
    <div class="view-toolbar">
      <div class="tool-group" id="edit-bar" role="group" aria-label="蓝图编辑" hidden>
        <button id="edit-toggle" aria-pressed="false" title="切换查看与编辑，原文件保持不变">编辑</button>
        <button id="edit-undo" title="撤销">撤销</button>
        <button id="edit-redo" title="重做">重做</button>
        <button id="edit-history">历史</button>
        <button id="edit-save" title="在当前浏览器暂存，包括操作历史和视角">暂存</button><button id="edit-download" title="导出为新的结构文件，不覆盖原蓝图">导出 NBT</button><button id="edit-keys" aria-haspopup="dialog">键位</button><button id="edit-more" aria-expanded="false" title="显示历史、暂存、键位和显示工具" hidden>更多工具</button><small id="edit-status">仅本页</small>
      </div>
      <div class="tool-group" role="group" aria-label="镜头"><button data-view="home">整体</button>
        <select id="view-pick" aria-label="固定视角">
          <option value="">视角…</option>
          <option value="top">顶视</option>
          <option value="front">正视 −Z</option>
          <option value="side">侧视 +X</option>
          <option value="floor-toggle">显示 / 隐藏地板</option>
          <option value="floor-down">地板下移一格</option>
          <option value="floor-up">地板上移一格</option>
          <option value="floor-reset">地板恢复贴底</option>
        </select>
          <button disabled id="walk-mode" aria-pressed="false" title="第一人称漫游。点方块顶面或虚拟地板落脚。">漫游</button>
          <label class="walk-option" id="walk-keep-option" hidden title="进入漫游时保留当前的剖切；不勾选时漫游显示完整结构。只在有剖切时出现。">
          <input type="checkbox" id="walk-keep">保留剖切</label>
      </div>
      <div class="tool-group" role="group" aria-label="显示">
        <button id="glue-toggle" aria-pressed="false" disabled title="显示保存的完整强力胶范围；剖切和隐藏方块不会改变粘连范围。鼠标移入区域时显示原版胶水面纹理与粗边框。">强力胶 · 0</button>
        <button id="network-toggle" aria-pressed="false" disabled>链接</button>
        <select id="link-mode" aria-label="链接类型">
          <option value="storage">仓储网络</option>
          <option value="display">显示链接器</option>
          <option value="machine">机器目标</option>
          <option value="factory">工厂仪表</option>
          <option value="postal">邮递地址</option>
          <option value="postal_send" hidden>邮递 · 寄往</option>
          <option value="postal_receive" hidden>邮递 · 接收</option>
          <option value="all">全部已存链接</option>
        </select>
      </div>
      <div class="tool-group rainbow" role="group" aria-label="彩虹调试">
        <button id="kinetic-toggle" aria-pressed="false" aria-controls="kinetic-legend" disabled title="开启或关闭彩虹调试；开启后展开动力、物流、红石、动态结构与效率模式">彩虹调试</button>
        <div id="transmission-mode" class="segmented" role="radiogroup" aria-label="彩虹调试类型" hidden>
          <button type="button" role="radio" data-mode="power" aria-checked="false" title="查看动力网络、转速、应力与模拟动力源">动力</button>
          <button type="button" role="radio" data-mode="transport" aria-checked="false" title="查看推算出的物品走线与流体管路">物流</button>
          <button type="button" role="radio" data-mode="redstone" aria-checked="false" title="查看红石信号路径与强度">红石</button>
          <button type="button" role="radio" data-mode="dynamic" aria-checked="false" title="查看动态结构与模拟组装范围">动态结构</button>
          <button type="button" role="radio" data-mode="efficiency" aria-checked="false" title="估算加工机器与物流元件的吞吐效率">效率</button>
        </div>
      </div>
    </div>
    <div id="resource-banner" class="resource-banner" role="status" hidden><span id="resource-banner-text"></span>
      <button type="button" id="resource-banner-action" class="primary"></button>
      <button type="button" id="resource-banner-close" aria-label="关闭提示" title="关闭提示">×</button>
    </div>
    <div class="overlay-legends">
      <div class="overlay-legend" id="kinetic-legend" hidden></div>
      <div class="overlay-legend" id="network-legend" aria-live="polite" hidden></div></div>
    <div id="viewport"></div>
    <div hidden id="walk-hint"></div>
    <div id="kinetic-impact-tip" role="tooltip" hidden></div>
    <div id="selection-card" role="region" aria-label="选中方块信息" hidden>
      <div class="selection-heading">
        <h3 id="selection-name" aria-live="polite"></h3>
        <button id="selection-recipes" class="selection-recipes" type="button" aria-label="配方书" hidden><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"/><path d="M5 9h4m-4 4h4m6-4h4m-4 4h4" stroke-width="1.4"/></svg></button>
        <button id="selected-actions" aria-label="方块显示选项" title="显示与隐藏"><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" fill-opacity=".22" d="M12 2 2 7v10l10 5z"/><path d="M12 2 2 7v10l10 5V2M2 7l10 5"/><path stroke-dasharray="2 3" d="M12 2l10 5v10l-10 5m0-10 10-5"/></svg></button>
        <button id="focus" disabled aria-label="聚焦方块" title="聚焦方块">◎</button>
        <button id="reset-selection" aria-label="复位悬浮窗" title="复位大小和位置，重新跟随方块">↺</button>
        <button id="dismiss-selection" aria-label="取消选择" title="取消选择">×</button>
      </div>
      <div id="selection-content">
      <div class="selection-coords"><span id="selection-position"></span><button id="peek-slice" type="button">只看这层</button></div>
      <div id="selection-facts"></div>
      <div id="edit-block" hidden></div>
      <div id="selection-signal" hidden></div>
      <div id="selection-impact" hidden></div>
      <div id="selection-efficiency" hidden></div>
      <div id="selection-panels" hidden></div>
      <details class="card-section" data-section="roles" hidden><summary><span>在各网络中</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-roles" hidden></div></div>
      </details>
      <details class="card-section" data-section="config" hidden><summary><span>保存的配置</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-config" hidden></div></div>
      </details>
      <details class="card-section" data-section="logistics" hidden><summary><span>物流</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-logistics" hidden></div></div>
      </details>
      <details class="card-section" data-section="postal" hidden><summary><span>邮递地址</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-postal" hidden></div></div>
      </details>
      <details class="card-section" data-section="clipboard" hidden><summary><span>剪贴板</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-clipboard" hidden></div></div>
      </details>
      <details class="card-section" data-section="sign" hidden><summary><span>告示牌</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-sign" hidden></div></div>
      </details>
      <details class="card-section" data-section="links" hidden><summary><span>连接信息</span><em></em></summary>
        <div class="card-section-body">
          <div id="selection-links" hidden></div></div>
      </details>
      <details id="selection-more"><summary id="selection-more-label">详情</summary><code id="selection-id"></code>
        <div id="details"></div>
      </details>
      </div>
      <button id="resize-selection" aria-label="调整悬浮窗大小" title="拖动调整大小；方向键也可调整">◢</button>
    </div>
    <div id="empty">
      <div class="empty-icon">◇</div><h2>从一张蓝图，看清整座工厂</h2><p>也可以直接把 .nbt 蓝图或资源包拖到这里。</p>
      <ol class="empty-steps">
        <li id="step-resources"><b>1</b><span><strong>加载游戏资源</strong>
          <small>方块按游戏里的样子显示，未加载时用紫色方块占位</small></span>
          <button id="empty-resources" type="button" disabled>一键加载</button>
        </li>
        <li id="step-blueprint"><b>2</b><span><strong>打开蓝图</strong>
          <small>选最近记录、目录蓝图或本机文件</small></span>
          <button id="empty-open" type="button">从列表选择</button>
        </li>
      </ol><button id="ponder-start">初次使用？从这里开始 →</button>
    </div>
    <div id="view-compass" role="img" aria-label="视角罗盘" hidden>
      <div class="compass-dial"><span>北</span><span>东</span><span>南</span><span>西</span></div>
    </div>
      <button type="button" class="info-tip labelled viewport-hint" data-tip="旋转与环顾：左键拖动绕中心旋转 · Ctrl＋左键原地环顾&#10;平移与缩放：右键拖动平移&#10;Shift＋右键点选或拖框多选，右键菜单一起隐藏 · 滚轮缩放&#10;键盘移动：W / S 前后 · A / D 左右 · Q 下降 / E 上升&#10;其他：右键单击方块打开隐藏菜单 · 按住 Ctrl 加速缩放与平移">ⓘ 操作说明</button>
    <output id="drag-report" aria-live="off" hidden></output>
    <div id="busy" hidden>
      <div class="busy-box">
        <div class="busy-line"><span class="spinner"></span><span id="busy-text"></span></div>
        <div class="busy-bar" id="busy-bar" hidden><i id="busy-fill"></i></div></div></div>
  </article>
</main>
<dialog id="settings" aria-labelledby="settings-title">
  <div class="settings-head"><h2 id="settings-title">设置</h2><button type="button" id="settings-close" aria-label="关闭设置">×</button></div>
  <section><h3>游戏资源</h3><label>内置版本<select id="preset" aria-label="内置游戏版本" disabled><option value="">正在读取版本列表…</option>
    </select></label>
      <p id="version">默认不加载，请选择版本后点击加载。</p>
      <button id="instance" class="wide primary" disabled>加载内置资源</button>
      <button id="retry-catalog" class="wide" hidden>重试读取版本列表</button>
      <button id="resources" class="wide">导入整合包资源 ZIP / 手动 JAR</button>
      <div class="import-cache">
        <div><input id="cache-imports" type="checkbox" aria-label="缓存当前资源" aria-describedby="cache-imports-info"><strong>缓存当前资源</strong>
          <button id="cache-imports-clear" type="button" disabled>清除缓存</button></div>
        <small id="cache-imports-info" role="status"></small>
      </div>
    ${exporterPanel}
      <button type="button" class="info-tip labelled" data-tip="内置资源包含原版、Create 和创意传动，点击后才加载。加载内置版本会清除旧资源和手动追加的附属。已有整合包资源导出 ZIP 时，直接拖入即可载入。单独导入模组 JAR 时请先载入原版。更换原版版本会清除旧资源，请随后加载对应模组。后导入的同名资源优先。内置和手动资源共用一份本机缓存，换包成功后自动替换。关闭缓存或在恢复时选「不用了」会删除缓存。清除缓存不影响当前画面、草稿和原文件。">ⓘ 资源说明</button>
      <p class="placeholder-legend"><span class="version-color">■ 蓝色：版本不匹配</span><br><span class="missing-color">■ 紫色：缺资源或外观未支持</span></p>
    <div id="sources" class="small muted">尚未加载资源</div>
  </section>
  <section>
    <h3>编辑</h3>
    <button type="button" id="settings-keys" class="wide" aria-haspopup="dialog">编辑快捷键</button>
  </section>
  <section>
    <h3>聚焦距离</h3>
    <label for="focus-distance">点 ◎ 聚焦时相机离方块 <output id="focus-distance-value">9 格</output></label>
    <input id="focus-distance" class="wide" type="range" min="3" max="32" step="1" value="9">
  </section>
  <section>
    <h3>流畅度检查</h3>
    <button id="performance-check" class="wide">检查当前画面</button>
    <button type="button" id="drag-check" class="wide" aria-pressed="false">开启拖动诊断</button>
    <p class="hint">遇到拖不动时开启，再试一次。只在本页统计最近 6 秒的操作，关闭即清空。</p>
    <p id="performance-result" class="hint">临时旋转当前结构，测量本次画面的流畅度；几秒后恢复视角。</p>
  </section>
</dialog>
<footer><span id="status" role="status" aria-live="polite">正在启动…</span><span id="stats">本地读取 · 不修改原文件</span>
  <button id="projects-open" type="button" aria-haspopup="dialog">本机草稿</button><button id="feedback-open" type="button" aria-haspopup="dialog">反馈</button><button id="about-open" type="button" aria-haspopup="dialog">关于</button>
</footer>
<dialog id="about" aria-labelledby="about-title">
  <form method="dialog"><h2 id="about-title">关于</h2><button aria-label="关闭关于">关闭</button></form>
  <section>
    <h3 data-about="name"></h3>
    <p>原作者：<strong data-about="author"></strong></p>
    <p data-about="website"></p>
    <p data-about="repository"></p>
    <p>非 Minecraft 官方产品，未经 Mojang 或 Microsoft 批准，与其无关联。</p>
    <p>软件许可：GPL-3.0-only</p>
  </section>
  <section><h3>自愿赞助</h3><p>查看器免费使用。喜欢这个项目的话，可以自愿支持原作者。</p><p data-about="afdian"></p></section>
</dialog>
  <input id="nbt-input" type="file" accept=".nbt" hidden>
  <input id="resource-input" type="file" accept=".jar,.zip" multiple hidden>`.replace(/>\n[ \t]*</g, '><');
