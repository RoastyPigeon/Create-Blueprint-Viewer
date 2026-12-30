import { directions, Neighborhood, offset, sides } from './neighborhood.ts';
import { isPostbox } from './block-families.ts';
import { packageGates, type PackageGate } from './postal-filters.ts';
import type { Block, Blueprint } from './blueprint.ts';
import { plain } from './nbt.ts';
import { panelSlots } from './factory-panels.ts';
import { textRuns } from './sign-text.ts';
import { matchAddress, addressPattern } from './postal-address.ts';
import type { SavedLink } from './saved-links.ts';
export interface PostalEndpoint {
  block: Block;
  slot?: string;
  send?: string;
  receive?: string;
  sendLabel?: string;
  receiveEnabled?: boolean;
  note?: string;
  kind?: 'packager' | 'repackager' | 'order' | 'port' | 'filter' | 'history';
  gates?: PackageGate[];
}
// Blank is a valid address on a package in transit. It is not evidence that
// an idle packing machine dispatches parcels to every blank receiving port.
export const hasDestination = (e: PostalEndpoint) => !!e.send?.trim();
export const canReceive = (e: PostalEndpoint) => e.receiveEnabled && e.receive !== undefined;
const isString = (v: unknown): v is string => typeof v === 'string';
const port = (id: string) => id === 'create:package_frogport' || isPostbox(id);
export function postalEndpoints(bp: Blueprint, world = new Neighborhood(bp)): PostalEndpoint[] {
  const out: PostalEndpoint[] = [];
  for (const block of bp.blocks) {
    const id = bp.palette[block.state].name,
      n = plain(block.nbt) ?? {};
    if (port(id)) {
      out.push({
        block,
        kind: 'port',
        receive: isString(n.AddressFilter) ? n.AddressFilter : undefined,
        receiveEnabled: n.AcceptsPackages === 1 || n.AcceptsPackages === true,
        note: '发送目的地随包裹变化；接收开关不限制发送。',
      });
    } else if (id === 'create:packager' || id === 'create:repackager') {
      let send = isString(n.SignAddress) ? n.SignAddress : undefined,
        label = '告示牌发货地址（保存值）';
      // Same DOWN, UP, NORTH, SOUTH, WEST, EAST order as Iterate.directions.
      if (!send?.trim())
        for (const side of sides) {
          const b = world.blockAt(offset(block.pos, directions[side]));
          if (!b || !/^minecraft:.*sign$/.test(bp.palette[b.state].name)) continue;
          const data = plain(b.nbt) ?? {};
          for (const face of [
            data.front_text ?? { messages: [data.Text1, data.Text2, data.Text3, data.Text4] },
            data.back_text,
          ]) {
            if (!Array.isArray(face?.messages)) continue;
            const text = face.messages
              .map((v: unknown) =>
                textRuns(v)
                  .map((r) => r.text)
                  .join('')
                  .trim()
              )
              .filter(Boolean)
              .join(' ');
            if (text) {
              send = text;
              label = '相邻告示牌发货地址';
              break;
            }
          }
        }
      if ((n.HasComputerAddress === true || n.HasComputerAddress === 1) && isString(n.ComputerAddress)) {
        send = n.ComputerAddress;
        label = '电脑发货地址（保存值）';
      }
      out.push({
        block,
        kind: id === 'create:repackager' ? 'repackager' : 'packager',
        send,
        sendLabel: label,
      });
    } else if (id === 'create:redstone_requester')
      out.push({
        block,
        kind: 'order',
        send: isString(n.EncodedAddress) ? n.EncodedAddress : undefined,
        sendLabel: '请求寄往',
        note: '显示请求的目的地；请求器本身不搬运包裹。',
      });
    else if (id === 'create:factory_gauge') {
      for (const slot of panelSlots)
        if (n[slot] && Object.keys(n[slot]).length)
          out.push({
            block,
            kind: 'order',
            slot,
            send:
              isString(n[slot].RecipeAddress) && n[slot].RecipeAddress.trim()
                ? n[slot].RecipeAddress
                : undefined,
            sendLabel: '配方请求寄往',
            note: '按当前仪表槽位的配方地址匹配。',
          });
    } else if (id === 'create:stock_ticker')
      out.push({
        block,
        kind: 'history',
        note: isString(n.PreviousAddress)
          ? '上次使用地址：' + (n.PreviousAddress || '空地址') + '；这不是固定发送配置。'
          : '每次下单指定地址，未记录固定发送配置。',
      });
    else if (n.Filter || n.Filters) {
      const gates = packageGates(id, n);
      if (gates.some((g) => g.rules.length)) out.push({ block, kind: 'filter', gates });
    }
  }
  for (const endpoint of out)
    for (const address of [endpoint.send, endpoint.receive])
      if (address !== undefined)
        try {
          addressPattern(address);
        } catch {
          endpoint.note = (endpoint.note ?? '') + ' 地址表达式无法完整展开，仍保留原文。';
        }
  return out;
}
export function selectedPostal(endpoints: PostalEndpoint[], block?: Block, slot?: string) {
  return endpoints.filter((e) => e.block === block && (!slot || e.slot === slot));
}
// Address-only relationships. The route search upgrades these to physical
// paths and handles blank addresses only where a real dispatch is possible.
export function postalLinks(endpoints: PostalEndpoint[], block?: Block, slot?: string): SavedLink[] {
  if (!block) return [];
  const own = selectedPostal(endpoints, block, slot),
    out: SavedLink[] = [],
    seen = new Set<string>();
  const add = (from: PostalEndpoint, to: PostalEndpoint) => {
    if (!hasDestination(from) || !canReceive(to) || !matchAddress(from.send!, to.receive!)) return;
    const key = [from.block.pos, from.slot, to.block.pos, to.slot].join('|');
    if (seen.has(key) || (from.block === to.block && from.slot === to.slot)) return;
    seen.add(key);
    out.push({
      category: 'postal',
      kind: 'address',
      label: '仅地址匹配 · ' + from.send + ' → ' + (to.receive || '空地址'),
      from: { block: from.block, pos: from.block.pos, slot: from.slot, status: 'ok' },
      to: { block: to.block, pos: to.block.pos, slot: to.slot, status: 'ok' },
      owners: [from.block, to.block],
      directed: true,
    });
  };
  for (const self of own)
    for (const other of endpoints) {
      add(self, other);
      add(other, self);
    }
  return out;
}
