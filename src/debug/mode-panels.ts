import { linkButton } from '../list-parts.ts';
import { ITEMS, MIXED, PACKAGES } from '../cargo-kinds.ts';
import { appendSignalControl } from './signal-control.ts';
import { signalNeighbors } from '../redstone-graph.ts';
import { showKineticSettings, showKineticSummary } from '../kinetic-legend.ts';
import { showSimulationPanel, simulationSummary, type SimControls } from '../kinetic-sim-panel.ts';
import { dynamicSummary, showDynamicPanel, type DynamicControls } from '../dynamic-panel.ts';
import { Viewer } from '../renderer.ts';
import { type Blueprint, type Block } from '../blueprint.ts';
import { timeUnits, type TimeUnit } from '../kinetic-efficiency-view.ts';
import { infoTip } from '../info-tip.ts';
import { setBlockLabel } from '../block-label.ts';
import { efficiencyLegend } from '../debug-legends.ts';
interface PanelContext {
  bp: Blueprint;
  name: (block: Block) => string;
  viewer: Viewer;
  selectedBlock?: Block;
  panel: HTMLElement;
  settings: HTMLElement;
  locateBlock: (block: Block) => void;
  redrawKinetic: () => void;
  updateNetworkUI: () => void;
  simControls: SimControls;
  dynamicControls: DynamicControls;
  signalListOpen?: boolean;
  signalListScroll: number;
}
export const panels = {
  transport({
    bp,
    name,
    viewer,
    selectedBlock,
    panel,
    settings,
    locateBlock,
    redrawKinetic,
    updateNetworkUI,
  }: PanelContext) {
    const graph = viewer.kinetic.transport;
    const storagePort =
      selectedBlock && graph?.sharedInventories.find((p) => p.storage.includes(selectedBlock!))?.ports[0];
    const entry = storagePort ?? selectedBlock,
      index = entry && graph?.byBlock.get(entry);
    const group =
      index !== undefined && viewer.kinetic.visibleNetwork('transport', index + 1) ? index : undefined;
    for (const pool of graph?.sharedInventories ?? []) {
      const section = document.createElement('details'),
        heading = document.createElement('summary');
      section.open =
        !!selectedBlock && (pool.storage.includes(selectedBlock) || pool.ports.includes(selectedBlock));
      heading.textContent =
        '结构 ' +
        pool.structure.index +
        ' · 共享库存 · ' +
        pool.storage.length +
        ' 格容器 · ' +
        pool.ports.length +
        ' 个移动式存储接口';
      section.className = 'shared-inventory';
      section.append(heading);
      for (const block of [...pool.ports, ...pool.storage]) {
        const button = document.createElement('button');
        setBlockLabel(button, bp.palette[block.state], name(block), block.pos);
        button.onclick = () => locateBlock(block);
        section.append(button);
      }
      settings.append(section);
    }
    if (viewer.kinetic.signalOverrides.size) {
      const status = document.createElement('p');
      status.textContent = '沿用红石模拟 · 已手动设置 ' + viewer.kinetic.signalOverrides.size + ' 个信号源';
      settings.append(status);
    }
    const sim = viewer.kinetic.simulation;
    if (sim) {
      const status = document.createElement('p');
      status.textContent =
        '沿用模拟动力输入 · ' +
        name(sim.source) +
        ' (' +
        sim.source.pos.join(', ') +
        ') · ' +
        (sim.rpm > 0 ? '+' : '') +
        sim.rpm +
        ' RPM' +
        (viewer.kinetic.result?.conflicts.length ? ' · 动力传递冲突，转向待定' : '');
      settings.append(status);
    }
    const layer = viewer.kinetic.transportLayer,
      fluids = layer === 'all' || layer === 'fluids' ? viewer.kinetic.ensureFluids(bp) : undefined,
      fluidGroup = viewer.kinetic.fluidFocus;
    const want = layer === 'items' ? ITEMS : layer === 'packages' ? PACKAGES : MIXED,
      routeCount =
        graph?.groups.filter(
          (g) => g.some((e) => graph.cargo.edges.get(e)! & want) || (!g.length && layer !== 'packages')
        ).length ?? 0;
    const counts = [
      layer !== 'fluids' ? routeCount + (layer === 'packages' ? ' 组有包裹' : ' 组物品') : '',
      fluids ? fluids.groups.length + ' 组流体' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const title =
      fluidGroup !== undefined
        ? '流体管路 · 第 ' +
          [...(viewer.kinetic.fluidGroups ?? [fluidGroup])]
            .map((i) => i + 1)
            .sort((a, b) => a - b)
            .join('、') +
          ' 组'
        : viewer.kinetic.transportFocus === undefined
          ? '物流走线 · ' + counts
          : viewer.kinetic.transportGroups && viewer.kinetic.transportGroups.size > 1
            ? '物流走线 · 一起选中的 ' + viewer.kinetic.transportGroups.size + ' 组'
            : '物流走线 · 第 ' + (viewer.kinetic.transportFocus + 1) + ' 组';
    panel.textContent = title + ' · 当前可见 ' + viewer.kinetic.transportVisible + ' 段';
    const layerWrap = document.createElement('div');
    layerWrap.className = 'segmented transport-layer';
    layerWrap.setAttribute('role', 'radiogroup');
    layerWrap.setAttribute('aria-label', '显示的路线');
    for (const [key, label] of [
      ['all', '全部'],
      ['items', '物品'],
      ['packages', '包裹'],
      ['fluids', '流体'],
    ] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.textContent = label;
      b.setAttribute('aria-checked', String(layer === key));
      b.onclick = () => {
        viewer.kinetic.transportLayer = key;
        redrawKinetic();
        updateNetworkUI();
      };
      layerWrap.append(b);
    }
    settings.append(layerWrap);
    if (fluidGroup !== undefined) {
      const reset = document.createElement('button');
      reset.textContent = '查看全部物流网络';
      reset.onclick = () => viewer.select();
      panel.append(reset);
    }
    if (group !== undefined && viewer.kinetic.transportFocus !== undefined) {
      const label = document.createElement('label'),
        toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.setAttribute('aria-label', '显示关联的完整线路');
      toggle.checked = viewer.kinetic.options.fullTransport;
      toggle.onchange = () => {
        viewer.setKineticOption('fullTransport', toggle.checked);
        updateNetworkUI();
      };
      label.append(toggle, ' 显示关联的完整线路');
      settings.append(label);
      panel.append(
        toggle.checked ? ' · 完整线路' : viewer.kinetic.focusGroup.length > 1 ? ' · 各自的线路' : ' · 单线路'
      );
      const reset = document.createElement('button');
      reset.textContent = '查看全部物流网络';
      reset.onclick = () => viewer.select();
      panel.append(reset);
    }
    const note = infoTip(
      [
        '• 物品路线：箭头表示可能的运输方向，直线表示方向待定（动力锯确定转向后才显示箭头）。',
        '• 包裹路线：印着箭头的小方盒，没有箭头的盒子表示方向待定；箭头和盒子都有的一段可能混运。打包机两侧是同一张网，背面容器一侧是散装物品。',
        '• 蓝图没有保存在途货物：按打包机、蛙港、邮筒、锁链和过滤器推断，没有进料的容器按散装物品算，从蓝图外送来的包裹看不出来。',
        '• 出口与点选：短虚线标出可能掉落或发射的出口；点选方块可沿进出料方向查看，点保险库任一格看整座进出口。',
        '• 溜槽与分液池：溜槽按风压判断方向，分液池沿进料方向接力；同时支持共享库存查看。',
        '• 流体管路：蓝青色珠串线每格一颗珠，珠间尖角按动力泵朝向（16 格内，泵用菱形标出），冲突或无泵处不画尖角；短虚线是敞口（抽水或排出）。',
        '• 交叠设备：同时在物品和流体路线上的方块（如分液池、工作盆）默认先显示物品路线，可切到「流体」查看。',
      ].join('\n'),
      '图例说明'
    );
    settings.append(note);
  },
  redstone({
    bp,
    name,
    viewer,
    selectedBlock,
    panel,
    settings,
    locateBlock,
    updateNetworkUI,
    signalListOpen,
    signalListScroll,
  }: PanelContext) {
    const graph = viewer.kinetic.redstone,
      at = selectedBlock && (graph?.headToBase.get(selectedBlock) ?? selectedBlock),
      index = at && graph?.byBlock.get(at),
      group = index !== undefined && viewer.kinetic.visibleNetwork('redstone', index + 1) ? index : undefined;
    panel.textContent =
      group === undefined
        ? '红石网络 · ' + (graph?.groups.length ?? 0) + ' 组'
        : '红石网络 · 第 ' + (group + 1) + ' 组';
    settings.append(
      infoTip(
        '金色方块标出信号源，箭头指向接收端。相邻红石粉从强到弱每格减 1，等强或断电时只画连线。沿线看时，⊙ 朝向你，⊗ 远离你。短虚线表示观察或读取目标。向下的虚线箭头表示准连接，设备还需要一次方块更新才会响应。',
        '图例说明'
      )
    );
    const overrides = viewer.kinetic.signalOverrides,
      values = viewer.kinetic.signalValues;
    const redrawSignal = () => {
      viewer.setKineticOption('highlight', viewer.kinetic.options.highlight);
      updateNetworkUI();
    };
    if (graph && values) {
      const addSwitch = (host: HTMLElement, b: Block) =>
        appendSignalControl(host, bp, b, name(b), viewer.kinetic.analysis, redrawSignal);
      const title = document.createElement('strong');
      title.textContent = '模拟触发';
      settings.append(title);
      if (at && graph.sources.has(at)) addSwitch(settings, at);
      const all = document.createElement('details'),
        summary = document.createElement('summary');
      all.id = 'signal-source-list';
      summary.textContent = '全部信号源 · ' + graph.sources.size;
      all.append(summary);
      all.open = signalListOpen ?? (graph.sources.size > 0 && graph.sources.size <= 5);
      const list = document.createElement('div');
      list.className = 'signal-source-list';
      all.append(list);
      for (const b of graph.sources) addSwitch(list, b);
      settings.append(all);
      list.scrollTop = signalListScroll;
      if (overrides.size) {
        const reset = document.createElement('button');
        reset.textContent = '恢复初始状态';
        reset.onclick = () => {
          viewer.kinetic.analysis.setSignal();
          redrawSignal();
        };
        settings.append(reset);
      }
      settings.append(
        infoTip(
          '按搭好后的线路计算强度。可同时开关多个信号源，亮线表示有输出，暗线表示无输出。时序元件沿用保存的输出；问号表示结果待定。',
          '模拟说明'
        )
      );
    }
    if (at && graph && group !== undefined) {
      const pick = document.createElement('select');
      pick.setAttribute('aria-label', '追线方向');
      pick.add(new Option('上下游一起看', 'both'));
      pick.add(new Option('向上游找来源', 'in'));
      pick.add(new Option('向下游看控制对象', 'out'));
      pick.title = '选择单向追线时，以当前方块 ' + at.pos.join(' / ') + ' 为起点';
      pick.value = viewer.kinetic.signalTrace;
      pick.onchange = () => {
        viewer.kinetic.signalTrace = pick.value as typeof viewer.kinetic.signalTrace;
        if (pick.value !== 'both' && viewer.kinetic.focusGroup.length > 1) {
          viewer.select(at);
          return;
        }
        viewer.setKineticOption('highlight', viewer.kinetic.options.highlight);
        updateNetworkUI();
      };
      const trace = document.createElement('label');
      trace.className = 'signal-trace';
      trace.append('追线方向', pick);
      settings.insertBefore(trace, settings.children[1] ?? null);
      const neighbors = signalNeighbors(graph, at, values);
      for (const [links, label] of [
        [neighbors.incoming, '输入'],
        [neighbors.outgoing, '输出'],
        [neighbors.adjacent, '相接'],
      ] as const) {
        if (!links.length) continue;
        const details = document.createElement('details'),
          summary = document.createElement('summary');
        summary.textContent = label + ' · ' + links.length + ' 条相邻连接';
        details.append(summary);
        for (const edge of links) {
          const peer = edge.from === at ? edge.to : edge.from,
            button = linkButton('', () => locateBlock(peer));
          setBlockLabel(
            button,
            bp.palette[peer.state],
            edge.kind + ' · ' + name(peer),
            peer.pos,
            edge.via ? ' · 经 ' + name(edge.via) : ''
          );
          details.append(button);
        }
        settings.append(details);
      }
    }
  },
  efficiency({ viewer, panel, settings, redrawKinetic, updateNetworkUI }: PanelContext) {
    const e = viewer.kinetic.efficiency,
      network = viewer.kinetic.efficiencyUsesNetwork,
      c = viewer.kinetic.efficiencyCounts;
    panel.textContent =
      '效率 · ' +
      c.machines +
      ' 个加工工位 · ' +
      c.logistics +
      ' 处物流 · ' +
      (network ? '按动力网转速' : '固定 ' + e.rpm + ' RPM') +
      (viewer.slice.mode === 'all' ? '' : ' · 剖切范围内');
    const number = (label: string, value: number, min: number, max: number, set: (v: number) => void) => {
      const wrap = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'number';
      box.min = String(min);
      box.max = String(max);
      box.step = '1';
      box.value = String(value);
      box.onkeydown = (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        box.blur();
      };
      box.onchange = () => {
        const v = box.valueAsNumber;
        if (Number.isInteger(v) && v >= min && v <= max) {
          set(v);
          redrawKinetic();
          updateNetworkUI();
        } else box.value = String(value);
      };
      wrap.append(label, box);
      settings.append(wrap);
      return box;
    };
    const title = document.createElement('strong');
    title.textContent = '估算条件';
    settings.append(title);
    const speedMode = document.createElement('div');
    speedMode.className = 'segmented speed-source';
    speedMode.setAttribute('role', 'radiogroup');
    speedMode.setAttribute('aria-label', '转速来源');
    for (const [useNet, label] of [
      [false, '按固定转速'],
      [true, '按动力网实际转速'],
    ] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.textContent = label;
      b.setAttribute('aria-checked', String(network === useNet));
      b.onclick = () => {
        if (network === useNet) return;
        e.useNetwork = useNet;
        redrawKinetic();
        updateNetworkUI();
      };
      speedMode.append(b);
    }
    settings.append(speedMode);
    if (!network) {
      {
        const tip = document.createElement('small');
        tip.className = 'hint';
        tip.textContent = viewer.kinetic.simulation
          ? '按假设转速估算。选「按动力网实际转速」可沿用模拟动力源。'
          : '固定转速仅估算满供上限。即使未接动力也会显示产量。';
        settings.append(tip);
      }
      number('假设转速 RPM ', e.rpm, 1, 256, (v) => {
        e.rpm = v;
      });
    } else {
      const tip = document.createElement('small');
      tip.className = 'hint';
      tip.textContent = viewer.kinetic.simulation
        ? '当前沿用模拟动力源推算的转速；未连入的机器显示未知。'
        : '按蓝图内动力源推算转速；可在「动力」模式放置模拟动力源。';
      settings.append(tip);
    }
    number('动力锯每次件数 ', e.sawBatch, 1, 64, (v) => {
      e.sawBatch = v;
    });
    number('粉碎轮每次件数 ', e.crushStack, 1, 64, (v) => {
      e.crushStack = v;
    });
    const unitWrap = document.createElement('label'),
      unit = document.createElement('select');
    const unitLabels: Record<TimeUnit, string> = {
      tick: '每刻（t）',
      second: '每秒',
      minute: '每分',
      hour: '每时',
    };
    for (const key of Object.keys(timeUnits) as TimeUnit[])
      unit.append(new Option(unitLabels[key], key, false, key === e.unit));
    unit.setAttribute('aria-label', '效率显示单位');
    unit.onchange = () => {
      e.unit = unit.value as TimeUnit;
      redrawKinetic();
      updateNetworkUI();
    };
    unitWrap.append('显示单位 ', unit);
    settings.append(unitWrap);
    settings.append(efficiencyLegend());
    const help = document.createElement('small');
    help.textContent =
      '点机器自动跳到对应标注，点标注查看设备或拆分这一组。翻页只高亮本页设备，其他页的机器也能直接点选。';
    settings.append(help);
    if (viewer.kinetic.splitStations.size) {
      const reset = document.createElement('button');
      reset.textContent = '合并所有已拆开的标注';
      reset.onclick = () => {
        viewer.kinetic.splitStations.clear();
        viewer.kinetic.refreshEfficiency();
      };
      settings.append(reset);
    }
    settings.append(
      infoTip(
        [
          '• 单位：t 是游戏刻（tick），正常运行时 1 秒 20t，1t＝0.05 秒；服务器卡顿时每刻变长，按 t 计的数不变。',
          '• 图标怎么看：圆环转一圈为一轮工作，中间显示速率（不足 1 时改写间隔，如 7.6秒＝每 7.6 秒一次）；细条填满表示 256 RPM 满速；点选方块可看每段用时（t）。',
          '• 估算前提：按 20 TPS、持续供料、出料畅通计算单台理论上限；相邻同速同种机器合并显示；模拟组装的动态结构和被红石停用的元件不计入。',
          `• 加工机器：动力锯仅计固定朝上的锯，配方时长取已加载切割配方常见值（${e.sawDuration}t）；石磨与粉碎轮取常见值（${e.millDuration}t / ${e.crushDuration}t），粉碎轮整堆一起处理；合成器按相连网格估算。`,
          '• 物流元件：整条传送带与整列溜槽只标一处（件数＝堆数×每堆件数）；漏斗计主动取放上限（侧面截带不限）；弹射台按保存目标距离算收回时间；分液池同时标排液与转运。',
        ].join('\n'),
        '估算说明'
      )
    );
  },
  dynamic({ bp, name, viewer, selectedBlock, panel, settings, dynamicControls }: PanelContext) {
    dynamicSummary(panel, viewer.kinetic, selectedBlock, name);
    showDynamicPanel(settings, viewer.kinetic, selectedBlock, dynamicControls, name, bp);
  },
  power({ bp, name, viewer, selectedBlock, panel, settings, updateNetworkUI, simControls }: PanelContext) {
    showKineticSummary(
      panel,
      viewer.kinetic,
      selectedBlock,
      selectedBlock && bp.palette[selectedBlock.state].name
    );
    simulationSummary(panel, viewer.kinetic);
    showKineticSettings(settings, viewer.kinetic, (key, on) => {
      viewer.setKineticOption(key, on);
      if (key === 'sourceCheck') updateNetworkUI();
    });
    showSimulationPanel(settings, viewer.kinetic, simControls, name);
  },
};
