// [测] 恢复上一次查看内容
// 查: 状态没保住 | 纯逻辑 | 持久
import test from 'node:test';
import assert from 'node:assert/strict';
import {readSession, readTree, sessionLines, worthResuming, writeSession, type Session} from '../src/session-resume.ts';

const memory = (init:Record<string,string> = {}) => {
  const m = new Map(Object.entries(init));
  return {getItem:(k:string) => m.get(k) ?? null, setItem:(k:string, v:string) => { m.set(k, v); }, removeItem:(k:string) => { m.delete(k); }};
};

test('a saved visit reads back; junk and missing fields are dropped', () => {
  const s = memory();
  const visit:Session = {v:1, at:1, draftId:'edited-copy', blueprint:{id:'url:x', name:'工作站.nbt'}, builtin:'mc1211', dropped:['ATM10.zip'], tab:'recipes', book:{view:{item:'create:cogwheel', tab:'sources'}, label:'齿轮'}, kinetic:'power'};
  writeSession(s, visit);
  assert.deepEqual(readSession(s), visit);
  assert.equal(readSession(memory({'viewer-session':'{bad'})), undefined);
  assert.equal(readSession(memory({'viewer-session':JSON.stringify({v:2, at:1})})), undefined);
  const odd = readSession(memory({'viewer-session':JSON.stringify({v:1, at:1, tab:'nope', dropped:[1,'a.zip'], blueprint:{id:3}})}))!;
  assert.deepEqual(odd, {v:1, at:1, tab:'find', dropped:['a.zip']});
});

test('draft camera and selected slot are only restored for a named draft and valid input', () => {
  const storage = memory();
  const visit: Session = {
    v: 1, at: 1, tab: 'blocks', dropped: [], draftId: 'blank', draftSlot: 8,
    draftView: {
      position: [4, 2, 3], target: [0, 0, 0], up: [0, 1, 0], zoom: 1,
      slice: { axis: 1, mode: 'above', layer: 2 }, ghost: true, opacity: 0.4
    }
  };
  writeSession(storage, visit);
  assert.deepEqual(readSession(storage), visit);
  writeSession(storage, {...visit, draftId: undefined});
  assert.equal(readSession(storage)?.draftView, undefined);
  assert.equal(readSession(storage)?.draftSlot, undefined);
  writeSession(storage, {...visit, draftSlot: 9, draftView: {...visit.draftView!, zoom: -1}});
  assert.equal(readSession(storage)?.draftView, undefined);
  assert.equal(readSession(storage)?.draftSlot, undefined);
  assert.ok(worthResuming(readSession(storage), undefined));
});

test('only a tree left open is offered back', () => {
  assert.equal(readTree(memory({'recipe-tree-last':JSON.stringify({root:'create:cogwheel', batches:2, open:false})})), undefined);
  assert.deepEqual(readTree(memory({'recipe-tree-last':JSON.stringify({root:'create:cogwheel', batches:2.7, open:true, name:'齿轮'})})), {root:'create:cogwheel', batches:2, name:'齿轮'});
});

test('the question is asked only when something would come back', () => {
  const empty:Session = {v:1, at:1, dropped:[], tab:'find'};
  assert.equal(worthResuming(undefined, undefined), false);
  assert.equal(worthResuming(empty, undefined), false);
  assert.equal(worthResuming(empty, {root:'a:b', batches:1}), true);
  assert.equal(worthResuming({...empty, builtin:'mc1201'}, undefined), true);
});

test('the resume prompt offers one cached set and only asks for absent files', () => {
  const s=memory(), files=[new File(['x'],'当前.zip'),new File(['y'],'附属.jar')];
  const visit:Session={v:1,at:2,tab:'find',dropped:files.map(f=>f.name),importId:'one-set'};
  writeSession(s,visit);
  const cached={id:visit.importId!,size:1.5*1024*1024,files};
  assert.deepEqual(readSession(s),visit);
  assert.ok(worthResuming(visit,undefined));
  const full=sessionLines(visit,undefined,cached);
  assert.match(full.items.join(),/当前\.zip.*2 个文件.*1\.5 MiB/);
  assert.doesNotMatch(full.needs,/重新导入/);
  assert.match(full.needs,/不用了.*删除.*保留草稿/);
  const missing=sessionLines({...visit,dropped:[...visit.dropped,'缺少.jar']},undefined,cached);
  assert.match(missing.needs,/缺少\.jar/);
  assert.doesNotMatch(missing.needs,/当前\.zip|附属\.jar/);
});

test('the dialog names what comes back and asks for dropped packs again', () => {
  const lines = sessionLines({v:1, at:1, blueprint:{id:'i', name:'世吞.nbt'}, builtin:'mc1211', dropped:['ATM10.zip'], tab:'kinetic', kinetic:'transport', book:{view:{}, label:'齿轮'}}, {root:'create:precision_mechanism', batches:3, name:'精密构件'});
  assert.deepEqual(lines.items, ['蓝图：世吞.nbt（彩虹调试 · 物流）', '资源：MC 1.21.1 内置资源', '配方书：齿轮', '配方树：精密构件 × 3']);
  assert.match(lines.needs, /ATM10\.zip/);
  assert.equal(sessionLines({v:1, at:1, dropped:[], tab:'overview'}, undefined).needs, '');
  assert.deepEqual(sessionLines({v:1, at:1, dropped:[], tab:'overview'}, undefined).items, ['侧栏：概览']);
});
