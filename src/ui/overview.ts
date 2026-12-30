import type { Blueprint, Block } from '../blueprint.ts';
import type { Resources } from '../resources.ts';
import type { Viewer } from '../renderer.ts';
import { showDisplayDiagnostics } from '../display-diagnostics.ts';

// The overview may stay closed for thousands of edits. Only the latest revision matters.
export function overviewPanel(
  summary: HTMLElement,
  diagnostics: HTMLElement,
  viewer: Viewer,
  locate: (b: Block) => void
) {
  let pending: (() => void) | undefined;
  return {
    clear() {
      pending = undefined;
      summary.replaceChildren();
      diagnostics.replaceChildren();
    },
    update(bp: Blueprint, count: number, resources: Resources) {
      pending = () => {
        const name = document.createElement('strong');
        name.textContent = bp.name;
        const list = document.createElement('dl');
        function row(key: string, value: string | number) {
          const label = document.createElement('dt'),
            item = document.createElement('dd');
          label.textContent = key;
          item.textContent = String(value);
          list.append(label, item);
        }
        row('尺寸', bp.size.join(' × '));
        row('非空气方块', count.toLocaleString());
        row('文件方块条目', bp.blocks.length.toLocaleString());
        row('方块状态种类', bp.palette.length);
        row('数据版本', bp.dataVersion ?? '测试数据');
        row('强力胶区域', bp.glue?.length ?? 0);
        row('配方蓝图', bp.recipeBoards?.length ?? 0);
        row('物品展示框', bp.itemFrames?.length ?? 0);
        if (bp.droppedItems?.length) row('掉落物', bp.droppedItems.length + ' 堆');
        if (bp.minecarts?.length) row('普通矿车', bp.minecarts.length);
        summary.replaceChildren(name, list);
        const lines = [...bp.warnings, ...viewer.entityNotes];
        if (bp.dataVersion && resources.dataVersion && bp.dataVersion !== resources.dataVersion)
          lines.push(
            `蓝图数据版本 ${bp.dataVersion} 与当前 Minecraft ${resources.minecraftVersion}（${resources.dataVersion}）不同；按保存状态显示，不进行版本转换。`
          );
        if (!resources.sources.length) lines.push('尚未加载游戏资源；当前以占位体显示。');
        showDisplayDiagnostics(
          diagnostics,
          bp,
          viewer.diagnostics,
          (s) => resources.name(s),
          (s) => resources.versionIssue(s),
          lines,
          locate
        );
      };
    },
    show() {
      pending?.();
      pending = undefined;
    },
  };
}
