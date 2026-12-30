import { linkButton, posText } from './list-parts.ts';
import type { Block, Blueprint, State } from './blueprint.ts';
import { blockIcon } from './block-label.ts';
import type { KineticMode, KineticOverlay } from './kinetic-overlay.ts';
import { formatSU, stressNeed } from './kinetic-stress.ts';
import { referenceImpact } from './kinetic-targets.ts';
import { infoTip } from './info-tip.ts';

// Things worth a look, gathered from every 彩虹调试 view. Each issue names where it is and
// which view explains it. These are hints from saved data and default configs, not proof of failure.
export type Severity = 'error' | 'warn' | 'info';
export interface Issue {
  mode: KineticMode;
  severity: Severity;
  text: string;
  blocks: Block[];
  newExits?: Block[];
}

export function collectIssues(overlay: KineticOverlay, bp: Blueprint, name: (b: Block) => string): Issue[] {
  const issues: Issue[] = [];
  overlay.ensureNetworks(bp);
  const data = overlay.data;
  if (data) {
    const looseMotors: Block[] = [];
    const isolated: Block[] = [];
    for (const group of data.groups) {
      if (group.nodes.length < 2) {
        const block = group.nodes[0]?.block;
        if (block && bp.palette[block.state].name === 'create:creative_motor') looseMotors.push(block);
        else if (block) isolated.push(block);
        continue;
      }
      const info = overlay.powerInfo(bp, group);
      if (!info) continue;
      const machines = group.nodes.filter((n) => referenceImpact(bp.palette[n.block.state].name));
      const anchor = (machines[0] ?? group.nodes[0]).block;
      if (!info.sources.length) {
        // A bare shaft line without machines is usually a fragment; only report networks that drive something.
        if (machines.length) {
          const need = stressNeed(bp, group, group.nodes[0]);
          issues.push({
            mode: 'power',
            severity: 'warn',
            blocks: machines.map((n) => n.block),
            text:
              `第 ${group.index} 网有 ${machines.length} 台机器，但没有动力源（按蓝图，不含模拟输入）` +
              (need.uniform && need.perRpm!==undefined ? `，需要 ${formatSU(need.perRpm)}/RPM` : ''),
          });
        }
        continue;
      }
      const r = info.result;
      if (r?.conflicts.length)
        issues.push({
          mode: 'power',
          severity: 'error',
          blocks: r.conflicts.map((c) => c.b.block),
          text: `第 ${group.index} 网转速冲突 ${r.conflicts.length} 处，游戏中会损坏部件`,
        });
      if (r?.overspeed.length)
        issues.push({
          mode: 'power',
          severity: 'error',
          blocks: r.overspeed.map((n) => n.block),
          text: `第 ${group.index} 网有 ${r.overspeed.length} 个部件超过 256 RPM`,
        });
      if (info.stress?.overstressed)
        issues.push({
          mode: 'power',
          severity: 'error',
          blocks: machines.length ? machines.map((n) => n.block) : [anchor],
          text: `第 ${group.index} 网应力过载：需要 ${formatSU(info.stress.stress)}，只有 ${formatSU(info.stress.capacity!)}`,
        });
      if (info.known.length > 1 && !r?.conflicts.length)
        issues.push({
          mode: 'power',
          severity: 'info',
          blocks: info.known.map((s) => s.node.block),
          text: `第 ${group.index} 网有 ${info.known.length} 个动力源，转速一致`,
        });
    }
    if (data.unknown.size)
      issues.push({
        mode: 'power',
        severity: 'info',
        blocks: [],
        text:
          '查看器还不认识这些部件的传动连接（不是蓝图错误，只是没法算进动力网）：' +
          [...data.unknown].map(([id, n]) => id + ' × ' + n).join('、'),
      });
    if (looseMotors.length) issues.push({
      mode: 'power', severity: 'info', blocks: looseMotors,
      text: '创造马达没有接通其他传动元件，请检查输出面和轴向',
    });
    if (isolated.length) issues.push({
      mode: 'power', severity: 'info', blocks: isolated,
      text: isolated.length + ' 个动力元件单独成网。要联动，请检查轴口是否相对或齿轮是否啮合。',
    });
  }
  // Structures whose parts also carry rotation from outside: assembling tears that network apart.
  for (const s of overlay.dynamic?.structures ?? []) {
    if (overlay.assembled.has(s) || !data) continue;
    const members = new Set(s.members);
    const torn = s.members.filter((b) => {
      const g = data.byBlock.get(b);
      return g && b !== s.anchor && g.nodes.some((n) => !members.has(n.block) && n.block !== s.anchor);
    });
    if (torn.length)
      issues.push({
        mode: 'dynamic',
        severity: 'info',
        blocks: torn,
        text: `第 ${s.index} 处动态结构（${name(s.anchor)} ${posText(s.anchor)}）里有 ${torn.length} 个传动部件连着结构外的动力网，组装后会断开`,
      });
  }
  const transport = overlay.ensureTransport(bp);
  const drops = [...transport.exits.keys()].filter(
    (b) => bp.palette[b.state].name !== 'create:weighted_ejector'
  );
  const launches = [...transport.exits.keys()].filter(
    (b) => bp.palette[b.state].name === 'create:weighted_ejector'
  );
  if (launches.length)
    issues.push({
      mode: 'transport',
      severity: 'info',
      blocks: launches,
      newExits: [],
      text: launches.length + ' 处弹射落点没有接收端，物品可能掉落（不影响相邻设备取料）',
    });
  if (drops.length)
    issues.push({
      mode: 'transport',
      severity: 'info',
      blocks: drops,
      newExits: [],
      text: `${drops.length} 处出口前方没有接收端，物品可能掉在地上。点选出口，沿箭头检查下一格。可接传送带，或在带尾前方高一格处放箱子，再点朝带尾的箱子侧面装安山漏斗。仍可导出蓝图。`,
    });
  const graph = overlay.ensureRedstone(bp);
  const links = bp.blocks.filter((b) => bp.palette[b.state].name === 'create:redstone_link');
  const wireless = (b: Block, list: Map<Block, { kind: string }[]>) =>
    (list.get(b) ?? []).some((e) => e.kind === '无线');
  const deaf = links.filter(
    (b) => bp.palette[b.state].properties.receiver === 'true' && !wireless(b, graph.incoming)
  );
  const mute = links.filter(
    (b) => bp.palette[b.state].properties.receiver !== 'true' && !wireless(b, graph.outgoing)
  );
  if (deaf.length)
    issues.push({
      mode: 'redstone',
      severity: 'warn',
      blocks: deaf,
      text: `${deaf.length} 个无线红石接收端在蓝图内找不到同频率的发送端`,
    });
  if (mute.length)
    issues.push({
      mode: 'redstone',
      severity: 'info',
      blocks: mute,
      text: `${mute.length} 个无线红石发送端在蓝图内没有同频率的接收端`,
    });
  const values = overlay.analysis.ensureSignalValues(bp);
  if (values.unknown.size)
    issues.push({
      mode: 'redstone',
      severity: 'info',
      blocks: [...values.unknown],
      text: `${values.unknown.size} 个红石元件的输出取决于时序，静态推算给不出结果`,
    });
  const order: Record<Severity, number> = { error: 0, warn: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

/**
 * Selection and clipping do not change connectivity. A redstone toggle, assembly or
 * virtual motor produces a new route graph. Only compare consecutive graphs of the
 * same blueprint; opening a different file must not mark all its exits as new.
 */
export function issueReader() {
  const previous = new WeakMap<
    Blueprint,
    { routes: ReturnType<KineticOverlay['ensureTransport']>; issues: Issue[] }
  >();
  return (overlay: KineticOverlay, bp: Blueprint, name: (block: Block) => string) => {
    const routes = overlay.ensureTransport(bp);
    const old = previous.get(bp);
    if (old?.routes === routes) return old.issues;
    const issues = collectIssues(overlay, bp, name);
    if (old)
      for (const issue of issues) {
        if (issue.newExits) issue.newExits = issue.blocks.filter((b) => !old.routes.exits.has(b));
      }
    previous.set(bp, { routes, issues });
    return issues;
  };
}

const marks: Record<Severity, string> = { error: '✖', warn: '▲', info: '●' };
const modeNames: Record<KineticMode, string> = {
  power: '动力',
  transport: '物流',
  redstone: '红石',
  dynamic: '动态结构',
  efficiency: '效率',
};
const openState: { value?: boolean } = {};
// Locating redraws the list, so where the stepping is has to outlive it.
const steps = new WeakMap<Block, Map<string, number>>();
export function showIssueList(
  host: HTMLElement,
  issues: Issue[],
  locate: (b: Block, mode: KineticMode, group: Block[]) => void,
  stateOf?: (b: Block) => State
) {
  const details = document.createElement('details'),
    summary = document.createElement('summary');
  const count = (s: Severity) => issues.filter((i) => i.severity === s).length;
  const urgent = count('error') + count('warn') > 0;
  details.className = 'issue-list' + (count('error') ? ' has-error' : count('warn') ? ' has-warn' : '');
  details.open = openState.value ?? urgent;
  // Only the user's own click is remembered; the toggle event also fires when the list opens by itself.
  summary.onclick = () => {
    openState.value = !details.open;
  };
  summary.textContent = issues.length
    ? '问题清单 · ' + ([['error','错误'],['warn','注意'],['info','提示']] as const).filter(([level])=>count(level)).map(([level,title])=>`${count(level)} 项${title}`).join(' · ')
    : '问题清单 · 未发现问题';
  details.append(summary);
  for (const issue of issues) {
    const row = document.createElement('div');
    row.className = 'issue ' + issue.severity;
    const mark = document.createElement('b');
    mark.textContent = marks[issue.severity];
    const text = document.createElement('span');
    text.textContent = `[${modeNames[issue.mode]}] ${issue.text}`;
    row.append(mark);
    // The first block of the issue as an icon, so rows read at a glance.
    if (stateOf && issue.blocks.length) row.append(blockIcon(stateOf(issue.blocks[0])));
    row.append(text);
    if (issue.blocks.length) {
      // Every part at once, or one after another.
      const n = issue.blocks.length,
        key = issue.mode + '|' + issue.text;
      let mine = steps.get(issue.blocks[0]);
      if (!mine) steps.set(issue.blocks[0], (mine = new Map()));
      let index = mine.get(key) ?? 0;
      const go = linkButton('', () => {
        const at = index;
        if (n > 1) {
          index = (at + 1) % n;
          mine.set(key, index);
          label();
        }
        locate(issue.blocks[at], issue.mode, []);
      });
      const label = () => {
        go.textContent = n < 2 ? '定位' : `逐个 ${index + 1}/${n}`;
      };
      label();
      const actions = document.createElement('span');
      actions.className = 'issue-actions';
      if (n > 1)
        actions.append(linkButton(`全部 ${n} 处`, () => locate(issue.blocks[0], issue.mode, issue.blocks)));
      const added = issue.newExits;
      if (added?.length)
        actions.append(
          linkButton('定位新增 ' + added.length + ' 处', () => locate(added[0], issue.mode, added))
        );
      actions.append(go);
      row.append(actions);
    }
    details.append(row);
  }
  summary.append(
    ' ',
    infoTip(
      '按蓝图保存的数据和默认配置推算，只是排查线索；点「定位」会切换到对应视图并选中方块；涉及多处时可以全部一起标出，也可以逐个查看。'
    )
  );
  host.prepend(details);
}
