// Use real browser file handles in an isolated origin. Stub only the OS chooser.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: process.env.VIEWER_BROWSER || 'chrome' });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.showDirectoryPicker = async (options) => {
      if (options.mode !== 'read') throw Error('Unexpected access');
      if (window.cancelPick) throw new DOMException('Cancel', 'AbortError');
      return (await navigator.storage.getDirectory()).getDirectoryHandle(window.testFolderName || '蓝图');
    };
  });
  await page.goto('http://127.0.0.1:' + Number(process.env.VIEWER_TEST_PORT || 4173) + '/');
  const menu = page.locator('#recent-toggle');
  const entries = page.locator('#folder-entries button');
  const fixture = await readFile(new URL('../tests/fixtures/efficiency-tests.nbt', import.meta.url));
  await page.evaluate(
    async (bytes) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('蓝图', { create: true });
      await root.getDirectoryHandle('空目录', { create: true });
      await dir.getDirectoryHandle('sub.nbt', { create: true });
      await dir.getFileHandle('说明.txt', { create: true });
      const file = await dir.getFileHandle('机器2.NBT', { create: true });
      const writer = await file.createWritable();
      await writer.write(new Uint8Array(bytes));
      await writer.close();
    },
    [...fixture]
  );
  const show = async () => {
    await page.locator('#busy').waitFor({ state: 'hidden' });
    await menu.click();
    await page.locator('#folder-pick').waitFor();
  };
  await show();
  await page.locator('#folder-pick').click();
  await entries.first().waitFor();
  assert.deepEqual(await entries.allTextContents(), ['机器2.NBT']);
  await menu.click();
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('蓝图');
    await dir.getFileHandle('机器10.nbt', { create: true });
  });
  await show();
  await entries.nth(1).waitFor();
  assert.deepEqual(await entries.allTextContents(), ['机器2.NBT', '机器10.nbt']);
  await page.reload();
  await show();
  await entries.nth(1).waitFor();
  await entries.first().click();
  await page.locator('#blueprint-name').filter({ hasText: '机器2.NBT' }).waitFor();
  await show();
  await page.evaluate(() => (window.cancelPick = true));
  await page.locator('#folder-pick').click();
  assert.equal(await entries.count(), 2);
  await page.evaluate(() => {
    window.cancelPick = false;
    window.testFolderName = '空目录';
  });
  await page.locator('#folder-pick').click();
  await page.locator('#folder-status').filter({ hasText: '没有 .nbt' }).waitFor();
  await page.locator('#folder-clear').click();
  await page.locator('#folder-clear').waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('.resume-dialog button').filter({ hasText: '不用了' }).click();
  await show();
  await page.locator('#folder-pick').filter({ hasText: '选择目录' }).waitFor();
  assert.equal(await entries.count(), 0);
  assert.deepEqual(errors, []);
  console.log('目录筛选、重新扫描、刷新恢复、打开蓝图、取消选择、切换和移除通过');
} finally {
  await browser.close();
}
