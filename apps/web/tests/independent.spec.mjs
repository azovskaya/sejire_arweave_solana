import { test, expect } from '@playwright/test';
import { createCipheriv, createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import Arweave from 'arweave';
import { coerceTreeStore } from '../src/lib/treeJson.ts';
import { deriveKeysFromWords, recoverText } from '../../../tools/recovery/recover.mjs';
import { installRouteMock, drainRouteMocks } from './helpers/routeDrain.mjs';

const ORIGIN = 'http://127.0.0.1:5193';
const { vectors } = JSON.parse(await readFile(new URL('../../../tools/recovery/public-vectors.json', import.meta.url), 'utf8'));
const vector = vectors[0], vault = JSON.parse(vector.expectedPlaintext);
const tree = vault.trees[vault.active_tree_id];
function syntheticCurrentDraft() {
  // The historical public vector omits optional person/meta fields. Seed the
  // current editor draft in its canonical shape before taking an exact-byte
  // baseline; archive versions remain the original immutable vector bytes.
  const current = coerceTreeStore({ ...tree, meta: { ...tree.meta, id: 'current-unsaved-tree', title: 'Synthetic current draft' } });
  if (!current) throw Error('Invalid synthetic current draft');
  return current;
}
const kit = { schema: 'sejire/recovery-kit/v1', format: 'sejire/envelope/v1', archiveText: vector.archiveText,
  archiveDigest: vector.archiveDigest, archiveBytes: vector.archiveBytes, receipt: null };
const ar = Arweave.init({ host: 'arweave.net', port: 443, protocol: 'https' });
let jwk, owner;
test.beforeAll(async () => {
  // An ephemeral, never-funded test key. No real wallet or network is used.
  jwk = generateKeyPairSync('rsa', { modulusLength: 4096 }).privateKey.export({ format: 'jwk' });
  owner = await ar.wallets.jwkToAddress(jwk);
});
const json = (route, value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
const text = (route, body, status = 200) => route.fulfill({ status, contentType: 'text/plain', body });

async function install(context, page, { draft = false, wallet = false, unavailable = false, seedOnce = false, draftTree = tree } = {}) {
  const state = { signs: 0, posts: [], external: [], denied: [], header: null, raw: null, bytesVisible: !unavailable, chunks: 0, reject: false, versions: [], onlyNode: null };
  await context.addInitScript(({ tree, draft, seedOnce }) => {
    localStorage.setItem('sejire.locale', 'ru');
    if (draft) {
      if (!seedOnce || !localStorage.getItem('sejire.draft.tree.v1')) localStorage.setItem('sejire.draft.tree.v1', JSON.stringify(tree));
      sessionStorage.setItem('sejire.lastScreen', 'work');
    }
  }, { tree: draftTree, draft, seedOnce });
  if (wallet) {
    await page.exposeBinding('__syntheticDirectSignature', async (_source, raw) => {
      state.signs++;
      if (state.reject) throw Error(typeof state.reject === 'string' ? state.reject : 'Synthetic wallet unavailable');
      const tx = ar.transactions.fromRaw(raw);
      await ar.transactions.sign(tx, jwk);
      const signed = tx.toJSON();
      state.raw = Buffer.from(signed.data, 'base64url').toString('utf8');
      return signed;
    });
    await context.addInitScript(({ owner, publicKey }) => {
      window.arweaveWallet = {
        connect: async () => {}, getActiveAddress: async () => owner, getActivePublicKey: async () => publicKey,
        sign: async transaction => window.__syntheticDirectSignature(transaction.toJSON()),
        dispatch: () => { throw Error('Bundled dispatch must not be used'); },
      };
    }, { owner, publicKey: jwk.n });
  }
  await context.routeWebSocket('**/*', route => {
    const url = new URL(route.url());
    if (url.host !== new URL(ORIGIN).host) state.external.push('WEBSOCKET ' + url.origin + url.pathname);
    state.denied.push('websocket'); route.close({ code: 1008, reason: 'Synthetic offline test' });
  });
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === ORIGIN) return route.continue();
    state.external.push(req.method() + ' ' + url.origin + url.pathname);
    if (state.onlyNode && url.origin !== state.onlyNode) {
      state.denied.push('unexpected default gateway ' + url.origin + url.pathname);
      return route.abort('blockedbyclient');
    }
    const allowed = ['arweave.net', 'turbo-gateway.com', 'node.test.example'];
    if (!allowed.includes(url.hostname)) { state.denied.push(url.origin + url.pathname); return route.abort('blockedbyclient'); }
    if (url.pathname === '/info') return json(route, { network: 'arweave.N.1' });
    if (/^\/price\/\d+$/.test(url.pathname)) return text(route, '1000000');
    if (/^\/wallet\/[^/]+\/balance$/.test(url.pathname)) return text(route, '999999999999');
    if (url.pathname === '/tx_anchor') return text(route, 'a'.repeat(64));
    if (url.pathname === '/graphql') return json(route, { data: { transactions: { edges: state.versions.map(node => ({ node })) } } });
    if (req.method() === 'POST') {
      state.posts.push(url.pathname);
      if (url.pathname === '/tx') {
        state.header = req.postDataJSON(); expect(state.header.data).toBe('');
        return json(route, {}, 202);
      }
      if (url.pathname === '/chunk') { state.chunks++; return json(route, {}, 200); }
      state.denied.push('unexpected write ' + url.pathname); return route.abort('blockedbyclient');
    }
    const id = state.header?.id;
    if (id && url.pathname === `/tx/${id}`) return json(route, state.header);
    if (id && url.pathname === `/tx/${id}/status`) return state.chunks
      ? json(route, { number_of_confirmations: 3, block_height: 1, block_indep_hash: 'b'.repeat(64) }) : json(route, {}, 202);
    if (id && [`/raw/${id}`, `/${id}`, `/tx/${id}/data`].includes(url.pathname)) {
      if (!state.bytesVisible) return text(route, '<html>temporarily unavailable</html>'.repeat(300), 404);
      return text(route, url.pathname.endsWith('/data') ? Buffer.from(state.raw).toString('base64url') : state.raw);
    }
    return json(route, {}, 404);
  });
  return state;
}

async function prepareNew(page, { prepared = true } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Создать 12 слов SEJIRE', exact: true }).click();
  await expect(page.locator('.seed-grid li')).toHaveCount(12);
  const words = await page.locator('.seed-grid li').allTextContents();
  const phrase = words.map(value => value.replace(/^\s*\d+\.\s*/, '').trim()).join(' ');
  await page.getByRole('button', { name: 'Я записал', exact: false }).click();
  await page.getByRole('dialog').getByRole('textbox').fill(phrase);
  await page.getByRole('dialog').getByRole('button', { name: 'Далее', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  if (prepared) await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  return phrase;
}
async function journal(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('sejire-direct-arweave-v1', 1);
    req.onsuccess = () => { const db = req.result, read = db.transaction('operations').objectStore('operations').getAll();
      read.onsuccess = () => { db.close(); resolve(read.result); }; read.onerror = () => { db.close(); reject(Error('journal read failed')); }; };
    req.onerror = () => reject(Error('journal open failed'));
  }));
}

async function restoreFile(page, archiveText = vector.archiveText) {
  await page.goto('/#/restore');
  await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
  await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({
    name: 'synthetic-vault.json', mimeType: 'application/json', buffer: Buffer.from(archiveText),
  });
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
}

async function syntheticNativeVersion(contents, parentTxId = null) {
  const keys = await deriveKeysFromWords(vector.words), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.encKey, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(contents)), cipher.final(), cipher.getAuthTag()]);
  keys.seed.fill(0); keys.master.fill(0); keys.encKey.fill(0);
  const envelope = { ...JSON.parse(vector.archiveText), iv: iv.toString('base64'), ciphertext: encrypted.toString('base64') };
  const raw = JSON.stringify(envelope), data = Buffer.from(raw);
  const tx = await ar.createTransaction({ data, owner: jwk.n, reward: '1000', last_tx: 'A'.repeat(64) });
  const tags = [
    { name: 'App-Name', value: 'SEJIRE' }, { name: 'Type', value: 'vault-envelope' },
    { name: 'Schema', value: 'sejire/envelope/v1' }, { name: 'Protocol-Version', value: 'sejire/v0.3' },
    { name: 'Vault-Id', value: vector.expectedVaultId }, { name: 'Archive-Bytes', value: String(data.length) },
    { name: 'Archive-SHA256', value: createHash('sha256').update(data).digest('hex') },
    ...(parentTxId ? [{ name: 'Parent-Tx', value: parentTxId }] : []),
  ];
  for (const tag of tags) tx.addTag(tag.name, tag.value);
  await ar.transactions.sign(tx, jwk);
  return { raw, envelope, header: { ...tx.toJSON(), data: '' },
    listed: { id: tx.id, block: { timestamp: 1, height: 1 }, tags } };
}

async function selectionState(page) {
  return page.evaluate(vaultId => ({
    cache: localStorage.getItem('sejire.envelope.' + vaultId),
    draft: localStorage.getItem('sejire.draft.tree.v1'),
    session: sessionStorage.getItem('sejire.vaultSession.v1'),
  }), vector.expectedVaultId);
}

async function openInlineBasePicker(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const before = await selectionState(page);
  await page.getByRole('button', { name: 'У меня уже есть 12 слов', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').fill(vector.words);
  await page.getByRole('dialog').getByRole('button', { name: 'Далее', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.locator('.independent-base-selection')).toBeVisible();
  return before;
}

async function selectInlineFile(page, archiveText = vector.archiveText) {
  const picker = page.locator('.independent-base-selection');
  await picker.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({
    name: 'synthetic-complete-base.json', mimeType: 'application/json', buffer: Buffer.from(archiveText),
  });
  await picker.getByRole('button', { name: 'Открыть архив', exact: true }).click();
}

async function openVersions(page) {
  await page.locator('summary[aria-label="Ещё"]').click();
  await page.getByRole('button', { name: 'Версии сейфа', exact: true }).click();
  await expect(page.locator('.vault-version-item').first()).toBeVisible();
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`independent landing and encrypted-file restoration have no external runtime calls at ${viewport.width}px`, async ({ page, context }, testInfo) => {
    const state = await install(context, page); await page.setViewportSize(viewport);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(page.locator('[data-deployment-profile="decentralized-direct-arweave"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /SOL|промокод|Помочь другим/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Открыть по 12 словам', exact: true }).click();
    await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
    await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({ name: 'synthetic-kit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(kit)) });
    await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
    const stored = await page.evaluate(() => ({ draft: JSON.parse(localStorage.getItem('sejire.draft.tree.v1')), session: JSON.parse(sessionStorage.getItem('sejire.vaultSession.v1')) }));
    expect(stored.draft.meta.id).toBe(tree.meta.id); expect(stored.session.vaultId).toBe(vector.expectedVaultId); expect(stored.session.headTxId).toBeNull();
    expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]); expect(state.denied).toEqual([]); expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: testInfo.outputPath(`independent-${viewport.width}.png`), fullPage: true });
  });
}

for (const route of ['#/protocol', '#/admin', '#/fund-admin']) {
  test(`Arweave-only ${route} explains archive ownership without a server login or changing old orders`, async ({ page, context }) => {
    const state = await install(context, page, { draft: true, wallet: true });
    const legacyKey = 'sejire.fundAttempt.v1.protocol-route-synthetic';
    const legacyValue = '{"synthetic":true,"signed":"keep-original-bytes","status":"unknown"}';
    await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: legacyKey, value: legacyValue });
    await page.goto('/' + route);
    await expect(page.getByRole('heading', { name: 'Ваш архив — под вашим управлением', exact: true })).toBeVisible();
    await expect(page.getByText('Сервисной платы в SOL и сохранения за счёт общего промокода в этой версии нет.', { exact: false })).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Подключить кошелёк|Подписать|Войти|Изменить промокод/ })).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), legacyKey)).toBe(legacyValue);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sejire.draft.tree.v1')))).toMatchObject(tree);
    if (route === '#/protocol') {
      await page.getByRole('button', { name: 'На главную', exact: true }).click();
      await page.getByRole('button', { name: 'Как работает протокол SEJIRE', exact: true }).click();
      await expect(page).toHaveURL(/#\/protocol$/);
      await expect(page.getByRole('heading', { name: 'Ваш архив — под вашим управлением', exact: true })).toBeVisible();
    }
    expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]); expect(state.denied).toEqual([]);
  });
}

test('direct save resumes one signed transaction after reload and portable import, and restores by known ID', async ({ page, context, browser }) => {
  const state = await install(context, page, { draft: true, wallet: true, unavailable: true });
  const phrase = await prepareNew(page);
  await page.getByRole('button', { name: 'Подключить кошелёк и узнать цену', exact: true }).click();
  await page.getByRole('button', { name: /Подписать и отправить/ }).click();
  await expect.poll(() => state.chunks).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Продолжить ту же загрузку', exact: true })).toBeEnabled();
  const before = (await journal(page))[0];
  expect(before.state).toBe('confirming'); expect(before.lastError).toBe('archive_unavailable');
  expect(before.archiveText).not.toContain(phrase); expect(JSON.stringify(before)).not.toContain(phrase);
  expect(state.signs).toBe(1); expect(state.posts.filter(path => path === '/tx')).toHaveLength(1);
  expect(state.header.data_size).toBe(String(Buffer.byteLength(state.raw)));
  expect(createHash('sha256').update(state.raw).digest('hex')).toBe(before.archiveDigest);
  await page.reload();
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  state.bytesVisible = true;
  await page.getByRole('button', { name: 'Продолжить ту же загрузку', exact: true }).click();
  await expect(page.getByText('Подтверждено и проверено', { exact: true })).toBeVisible();
  const after = (await journal(page))[0];
  expect(after.txId).toBe(before.txId); expect(after.signedTx).toEqual(before.signedTx); expect(after.archiveText).toBe(before.archiveText);
  expect(state.signs).toBe(1); expect(state.posts.filter(path => path === '/tx')).toHaveLength(1); expect(state.denied).toEqual([]);
  const clean = await browser.newContext({ locale: 'ru-RU', serviceWorkers: 'block' });
  try {
    const nextPage = await clean.newPage(), next = await install(clean, nextPage);
    next.header = state.header; next.raw = state.raw; next.chunks = 1;
    await nextPage.goto('/#/save');
    await nextPage.getByLabel('Открыть файл продолжения загрузки', { exact: true }).setInputFiles({
      name: 'synthetic-signed-attempt.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ schema: 'sejire/direct-arweave-package/v1', operation: before })),
    });
    await expect(nextPage.getByText('Транзакция подписана', { exact: true })).toBeVisible();
    expect(next.posts).toEqual([]); expect(next.external).toEqual([]); expect(next.signs).toBe(0);
    await nextPage.getByRole('button', { name: 'Продолжить ту же загрузку', exact: true }).click();
    await expect(nextPage.getByText('Подтверждено и проверено', { exact: true })).toBeVisible();
    const restoredAttempt = (await journal(nextPage))[0];
    expect(restoredAttempt.txId).toBe(before.txId); expect(restoredAttempt.signedTx).toEqual(before.signedTx); expect(next.signs).toBe(0);
    const writes = next.posts.length;
    await nextPage.goto('/#/restore');
    await nextPage.getByLabel('12 слов SEJIRE', { exact: true }).fill(phrase);
    await nextPage.getByLabel('ID транзакции Arweave (необязательно)', { exact: true }).fill(before.txId);
    await nextPage.getByRole('button', { name: 'Открыть архив', exact: true }).click();
    await expect(nextPage.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
    expect(next.posts).toHaveLength(writes); expect(next.signs).toBe(0); expect(next.denied).toEqual([]);
    expect(await nextPage.evaluate(() => JSON.parse(sessionStorage.getItem('sejire.vaultSession.v1')).headTxId)).toBe(before.txId);
  } finally { await clean.close(); }
});

test('offline multitreed archive stays complete when saved locally and cancellation never requires payment', async ({ page, context }) => {
  const state = await install(context, page);
  await page.goto('/#/restore');
  await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
  await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({ name: 'synthetic-multitree.json', mimeType: 'application/json', buffer: Buffer.from(vector.archiveText) });
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const first = (await journal(page))[0];
  const opened = await recoverText(first.archiveText, vector.words);
  const entire = JSON.parse(new TextDecoder().decode(opened.plaintext));
  expect(Object.keys(entire.trees).sort()).toEqual(Object.keys(vault.trees).sort());
  for (const [id, previous] of Object.entries(vault.trees)) if (id !== vault.active_tree_id) expect(entire.trees[id]).toEqual(previous);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать комплект восстановления', exact: true }).click();
  const download = await downloadEvent, downloaded = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(downloaded.archiveText).toBe(first.archiveText); expect(JSON.stringify(downloaded)).not.toContain(vector.words);
  await page.getByRole('button', { name: 'Оставить только локальную копию', exact: true }).click();
  await expect(page.getByText('Оставлена локальная копия', { exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Назад', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const all = await journal(page);
  expect(all).toHaveLength(2); expect(all.find(op => op.id === first.id).archiveText).toBe(first.archiveText);
  expect(all.find(op => op.id === first.id).state).toBe('cancelled'); expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]); expect(state.denied).toEqual([]);
});

test('fragment navigation before the first route subscription still opens restoration without changing the draft', async ({ page, context }) => {
  const state = await install(context, page, { draft: true }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(() => {
    const add = window.addEventListener;
    window.addEventListener = function (type, listener, options) {
      if (type === 'hashchange') {
        window.addEventListener = add;
        // Deliver a real fragment event immediately before the first listener
        // is attached, modeling navigation while the app is still mounting.
        window.__draftBeforeEarlyFragment = localStorage.getItem('sejire.draft.tree.v1');
        const oldURL = location.href;
        history.replaceState(null, '', location.pathname + location.search + '#/restore');
        window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }));
      }
      return add.call(this, type, listener, options);
    };
  });
  await page.goto('/');
  await expect(page).toHaveURL(/\/#\/restore$/);
  await expect(page.getByLabel('12 слов SEJIRE', { exact: true })).toBeVisible();
  // Booting an old draft fills optional empty fields before navigation. Keep
  // every original field and compare the actual stored bytes across the event.
  const before = await page.evaluate(() => window.__draftBeforeEarlyFragment);
  expect(typeof before).toBe('string');
  expect(JSON.parse(before)).toMatchObject(tree);
  const after = await selectionState(page);
  expect(after.draft).toBe(before);
  expect(after.session).toBeNull();
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
  expect(state.denied).toEqual([]); expect(errors).toEqual([]);
});

test('two tabs cannot silently replace a selected complete archive before saving, and reopening restores the full choice', async ({ page, context }) => {
  const state = await install(context, page), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  expect(Object.keys(vault.trees).length).toBeGreaterThan(1);
  const earlier = await syntheticNativeVersion({ ...vault, trees: { [vault.active_tree_id]: tree } });
  await restoreFile(page);
  const selected = await selectionState(page);
  expect(JSON.parse(selected.session).cacheDigest).toMatch(/^[a-f0-9]{64}$/);

  const other = await context.newPage();
  other.on('pageerror', error => errors.push(error.message));
  let replacements = 0;
  const acceptReplacement = async dialog => { replacements++; expect(dialog.type()).toBe('confirm'); await dialog.accept(); };
  page.on('dialog', acceptReplacement); other.on('dialog', acceptReplacement);
  try {
    // Explicitly transfer the one-writer draft before normal restoration in
    // the other tab. Its cache is shared; the original file choice is tab-local.
    await page.getByRole('button', { name: 'Освободить черновик', exact: true }).click();
    await restoreFile(other, earlier.raw);
    const conflict = await selectionState(page);
    expect(conflict.session).toBe(selected.session);
    expect(JSON.parse(conflict.cache)).toEqual(earlier.envelope);
    expect(conflict.draft).toBe(selected.draft);
    expect(JSON.parse((await selectionState(other)).session).cacheDigest).not.toBe(JSON.parse(selected.session).cacheDigest);

    await other.getByRole('button', { name: 'Освободить черновик', exact: true }).click();
    await page.getByRole('button', { name: 'Продолжить здесь', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Откройте нужный файл или локальную версию заново');
    await expect(page.getByText('Подготовлено локально', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Подключить кошелёк|Подписать и отправить/ })).toHaveCount(0);
    expect(await journal(page)).toEqual([]);
    expect(await selectionState(page)).toEqual(conflict);

    // The recovery action is explicit and uses the original complete file.
    await page.goto('/');
    await restoreFile(page);
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
    await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
    const operations = await journal(page); expect(operations).toHaveLength(1);
    const recovered = JSON.parse(new TextDecoder().decode((await recoverText(operations[0].archiveText, vector.words)).plaintext));
    expect(Object.keys(recovered.trees).sort()).toEqual(Object.keys(vault.trees).sort());
    for (const [id, original] of Object.entries(vault.trees)) {
      expect(recovered.trees[id].commits).toEqual(original.commits);
      expect(recovered.trees[id].versions).toEqual(original.versions);
      if (id !== vault.active_tree_id) expect(recovered.trees[id]).toEqual(original);
    }
    expect(operations[0].parentTxId).toBeNull(); expect(operations[0].signedTx).toBeNull();
    expect(replacements).toBe(2);
    expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
    expect(state.denied).toEqual([]); expect(errors).toEqual([]);
  } finally { await other.close(); }
});

test('legacy order blocks a fresh AR signature and remains byte-for-byte unchanged', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, wallet: true });
  await page.goto('/');
  const previous = { id: '1'.repeat(32), version: 2, intent: { kind: 'preservation' }, localCompletion: 'pending', synthetic: true };
  await page.evaluate(row => new Promise((resolve, reject) => {
    const req = indexedDB.open('sejire-checkout-journal', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('operations', { keyPath: 'id' }); req.result.createObjectStore('session', { keyPath: 'id' }); };
    req.onsuccess = () => { const db = req.result, tx = db.transaction('operations', 'readwrite'); tx.objectStore('operations').put(row);
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(Error('fixture write failed')); };
    req.onerror = () => reject(Error('fixture open failed'));
  }), previous);
  await page.reload();
  await expect(page.getByText(/В этом браузере найден прежний заказ/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Подключить кошелёк|Подписать и отправить/ })).toHaveCount(0);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
  const unchanged = await page.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('sejire-checkout-journal', 1);
    req.onsuccess = () => { const db = req.result, read = db.transaction('operations').objectStore('operations').getAll(); read.onsuccess = () => { db.close(); resolve(read.result[0]); }; };
  }));
  expect(unchanged).toEqual(previous);
});

test('a damaged portable kit is refused without any network request', async ({ page, context }) => {
  const state = await install(context, page);
  await page.goto('/#/restore');
  await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
  await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({ name: 'synthetic-tampered.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...kit, archiveBytes: kit.archiveBytes + 1 })) });
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sejire.draft.tree.v1'))).toBeNull();
  expect(state.posts).toEqual([]); expect(state.external).toEqual([]); expect(state.denied).toEqual([]);
});

test('tree-file import refuses invalid fields and history before replacing the draft, then retains valid history exactly', async ({ page, context }) => {
  const state = await install(context, page, { draft: true }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  const before = await selectionState(page), fileInput = page.locator('input[type="file"][accept="application/json,.json"]');
  let confirmations = 0;
  page.on('dialog', async dialog => { confirmations++; expect(dialog.type()).toBe('confirm'); await dialog.accept(); });
  const personId = Object.keys(tree.draft.persons)[0], commitId = Object.keys(tree.commits)[0];
  const cases = [
    { ...tree, draft: { persons: { ...tree.draft.persons, [personId]: { ...tree.draft.persons[personId], born: 1990 } } } },
    { ...tree, draft: { persons: { ...tree.draft.persons, [personId]: { ...tree.draft.persons[personId], place: { label: { text: 'Synthetic place' } } } } } },
    { ...tree, commits: { ...tree.commits, [commitId]: { ...tree.commits[commitId], snapshot: null } } },
  ];
  for (let index = 0; index < cases.length; index++) {
    await fileInput.setInputFiles({ name: `synthetic-invalid-${index}.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(cases[index])) });
    await expect(page.locator('.toast')).toContainText('Неверные данные древа или истории');
    expect(await selectionState(page)).toEqual(before);
    expect(confirmations).toBe(0);
  }
  await fileInput.setInputFiles({ name: 'synthetic-complete-vault.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(vault)) });
  await expect(page.locator('.toast')).toContainText('Файл содержит полный сейф');
  expect(await selectionState(page)).toEqual(before); expect(confirmations).toBe(0);

  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      if (this.name === 'synthetic-unreadable.json') return Promise.reject(Error('Synthetic file read failure'));
      return read.call(this);
    };
  });
  await fileInput.setInputFiles({ name: 'synthetic-unreadable.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.locator('.toast')).toContainText('Не удалось прочитать файл');
  expect(await selectionState(page)).toEqual(before); expect(confirmations).toBe(0);

  const imported = { ...tree, meta: { ...tree.meta, title: 'Synthetic verified tree import' } };
  await fileInput.setInputFiles({ name: 'synthetic-valid-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) });
  await expect(page.locator('.toast')).toContainText('Загружено:');
  const after = await selectionState(page), opened = JSON.parse(after.draft);
  expect(confirmations).toBe(1); expect(opened.meta.title).toBe(imported.meta.title);
  expect(opened.commits).toEqual(tree.commits); expect(opened.versions).toEqual(tree.versions);
  expect(Object.keys(opened.draft.persons).sort()).toEqual(Object.keys(tree.draft.persons).sort());
  expect(after.session).toBe(before.session); expect(after.cache).toBe(before.cache);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
  expect(state.denied).toEqual([]); expect(errors).toEqual([]);
});

test('tree-file import preserves the previous draft when browser storage is full', async ({ page, context }) => {
  const state = await install(context, page, { draft: true }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  const before = await selectionState(page);
  page.on('dialog', dialog => dialog.accept());
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === 'sejire.draft.tree.v1') throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await page.locator('input[type="file"][accept="application/json,.json"]').setInputFiles({
    name: 'synthetic-quota-import.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...tree, meta: { ...tree.meta, title: 'Must not replace the existing tree' } })),
  });
  await expect(page.locator('.toast')).toContainText('Черновик не влез в память браузера');
  expect(await selectionState(page)).toEqual(before);
  await expect(page.getByText('Must not replace the existing tree', { exact: true })).toHaveCount(0);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
  expect(errors).toEqual([]);
});

test('existing words require an explicit complete archive when a newer signed version has no bytes, without replacing the draft', async ({ page, context }) => {
  const current = syntheticCurrentDraft();
  const state = await install(context, page, { draft: true, wallet: true, draftTree: current });
  const older = await syntheticNativeVersion({ ...vault, trees: { [vault.active_tree_id]: tree } });
  const newer = await syntheticNativeVersion(vault, older.header.id);
  newer.listed.block = { timestamp: 2, height: 2 };
  state.header = older.header; state.raw = older.raw; state.versions = [newer.listed, older.listed];
  state.onlyNode = 'https://node.test.example';
  await installRouteMock(context, async route => {
    const url = new URL(route.request().url());
    if (url.origin === state.onlyNode && url.pathname === `/tx/${newer.header.id}`) return json(route, newer.header);
    // The new header exists, but all routes for its encrypted bytes remain 404.
    return route.fallback();
  });
  let prompts = 0;
  page.on('dialog', async dialog => { prompts++; await dialog.dismiss(); });
  try {
    const before = await openInlineBasePicker(page);
    expect(await selectionState(page)).toEqual(before); expect(await journal(page)).toEqual([]);
    expect(state.external).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
    const picker = page.locator('.independent-base-selection');
    await picker.locator('details > summary').click();
    await picker.locator('input[type="url"]').fill(state.onlyNode);
    await picker.getByRole('button', { name: 'Открыть архив', exact: true }).click();
    await expect(picker.locator('.direct-history-list li')).toHaveCount(1);
    await expect(picker.locator('.direct-history-list')).toContainText(older.header.id);
    expect(await selectionState(page)).toEqual(before); expect(await journal(page)).toEqual([]);
    // Explicitly choose the complete offline A+B copy; this choice only sets
    // the next save's base and must never install its active tree as the draft.
    await selectInlineFile(page);
    await expect(picker).toHaveCount(0);
    expect(await selectionState(page)).toEqual(before); expect(await journal(page)).toEqual([]);
    await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
    await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
    const [prepared] = await journal(page);
    expect(prepared.state).toBe('prepared'); expect(prepared.parentTxId).toBeNull();
    const next = JSON.parse(new TextDecoder().decode((await recoverText(prepared.archiveText, vector.words)).plaintext));
    expect(Object.keys(next.trees).sort()).toEqual([...Object.keys(vault.trees), current.meta.id].sort());
    for (const [id, original] of Object.entries(vault.trees)) expect(next.trees[id]).toEqual(original);
    expect(next.trees[current.meta.id]).toEqual(JSON.parse(before.draft));
    expect((await selectionState(page)).draft).toBe(before.draft);
    expect(prompts).toBe(0); expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
  } finally { await drainRouteMocks(context); }
});

test('inline base selection rejects invalid vault keys and binds a changed phrase without changing the current draft', async ({ page, context }) => {
  const current = syntheticCurrentDraft();
  const state = await install(context, page, { draft: true, wallet: true, draftTree: current });
  const invalid = await syntheticNativeVersion({ ...vault, trees: { ...vault.trees, prototype: tree } });
  const before = await openInlineBasePicker(page);
  await selectInlineFile(page, invalid.raw);
  await expect(page.getByRole('alert')).toContainText('Файл повреждён');
  expect(await selectionState(page)).toEqual(before); expect(await journal(page)).toEqual([]);
  const other = vectors[1], otherVault = JSON.parse(other.expectedPlaintext);
  await page.locator('.independent-base-selection').getByRole('textbox', { name: '12 слов SEJIRE', exact: true }).fill(other.words);
  await selectInlineFile(page, other.archiveText);
  await expect(page.locator('.independent-base-selection')).toHaveCount(0);
  expect(await selectionState(page)).toEqual(before); expect(await journal(page)).toEqual([]);
  expect(await page.evaluate(vaultId => localStorage.getItem('sejire.envelope.' + vaultId), other.expectedVaultId)).toBeNull();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const [prepared] = await journal(page);
  expect(prepared.vaultId).toBe(other.expectedVaultId);
  const next = JSON.parse(new TextDecoder().decode((await recoverText(prepared.archiveText, other.words)).plaintext));
  expect(next.vault_id).toBe(other.expectedVaultId);
  for (const [id, original] of Object.entries(otherVault.trees)) expect(next.trees[id]).toEqual(original);
  expect(next.trees[current.meta.id]).toEqual(JSON.parse(before.draft));
  expect((await selectionState(page)).draft).toBe(before.draft);
  expect(state.external).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
});

test('a selection change during encryption leaves a non-signable attempt and supports choosing the full archive again', async ({ page, context }) => {
  const current = syntheticCurrentDraft();
  const concurrent = { ...tree, meta: { ...tree.meta, id: 'concurrent-complete-tree', title: 'Synthetic concurrent tree' } };
  const fullVault = { ...vault, trees: { ...vault.trees, [concurrent.meta.id]: concurrent } };
  const newer = await syntheticNativeVersion(fullVault);
  const state = await install(context, page, { draft: true, wallet: true, draftTree: current });
  const before = await openInlineBasePicker(page);
  await selectInlineFile(page);
  await expect(page.locator('.independent-base-selection')).toHaveCount(0);
  await page.evaluate(({ vaultId, archiveText }) => {
    const subtle = crypto.subtle, encrypt = subtle.encrypt.bind(subtle);
    subtle.encrypt = (...args) => {
      subtle.encrypt = encrypt;
      localStorage.setItem('sejire.envelope.' + vaultId, archiveText);
      return encrypt(...args);
    };
  }, { vaultId: vector.expectedVaultId, archiveText: newer.raw });
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Не удалось подтвердить выбранную локальную версию');
  const failed = await journal(page);
  expect(failed).toHaveLength(1); expect(failed[0].state).toBe('cancelled');
  expect(failed[0].signedTx).toBeNull(); expect(failed[0].signingIntent).toBeNull();
  expect(await selectionState(page)).toEqual({ ...before, cache: newer.raw });
  await expect(page.getByRole('button', { name: /Подключить кошелёк|Подписать и отправить/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Выбрать архив заново', exact: true }).click();
  await selectInlineFile(page, newer.raw);
  await expect(page.locator('.independent-base-selection')).toHaveCount(0);
  expect(await selectionState(page)).toEqual({ ...before, cache: newer.raw });
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const operations = await journal(page), prepared = operations.find(operation => operation.state === 'prepared');
  expect(operations).toHaveLength(2); expect(operations.find(operation => operation.id === failed[0].id).state).toBe('cancelled');
  const next = JSON.parse(new TextDecoder().decode((await recoverText(prepared.archiveText, vector.words)).plaintext));
  for (const [id, original] of Object.entries(fullVault.trees)) expect(next.trees[id]).toEqual(original);
  expect(next.trees[current.meta.id]).toEqual(JSON.parse(before.draft));
  expect((await selectionState(page)).draft).toBe(before.draft);
  expect(state.external).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
});

test('inline local selection cannot bind an older decrypt result to a concurrently replaced complete cache', async ({ page, context }) => {
  const current = syntheticCurrentDraft();
  const concurrent = { ...tree, meta: { ...tree.meta, id: 'concurrent-complete-tree', title: 'Synthetic concurrent tree' } };
  const fullVault = { ...vault, trees: { ...vault.trees, [concurrent.meta.id]: concurrent } };
  const newer = await syntheticNativeVersion(fullVault);
  const state = await install(context, page, { draft: true, wallet: true, draftTree: current });
  state.onlyNode = 'https://node.test.example';
  const before = await openInlineBasePicker(page);
  await page.evaluate(({ vaultId, archiveText }) => {
    localStorage.setItem('sejire.envelope.' + vaultId, archiveText);
  }, { vaultId: vector.expectedVaultId, archiveText: vector.archiveText });
  const picker = page.locator('.independent-base-selection');
  await picker.locator('details > summary').click();
  await picker.locator('input[type="url"]').fill(state.onlyNode);
  await picker.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  const openLocal = picker.getByRole('button', { name: 'Текущая локальная копия', exact: true });
  await expect(openLocal).toBeVisible();
  await page.evaluate(({ vaultId, archiveText }) => {
    const subtle = crypto.subtle, decrypt = subtle.decrypt.bind(subtle);
    subtle.decrypt = (...args) => {
      subtle.decrypt = decrypt;
      localStorage.setItem('sejire.envelope.' + vaultId, archiveText);
      return decrypt(...args);
    };
  }, { vaultId: vector.expectedVaultId, archiveText: newer.raw });
  await openLocal.click();
  await expect(picker.getByRole('alert')).toContainText('Не удалось подтвердить выбранную локальную версию');
  expect(await selectionState(page)).toEqual({ ...before, cache: newer.raw });
  expect(await journal(page)).toEqual([]);
  // Choosing the local copy again reads and binds the current A2 bytes; the
  // stale A1 object still held by the discovery screen is never used as base.
  await openLocal.click();
  await expect(picker).toHaveCount(0);
  expect(await selectionState(page)).toEqual({ ...before, cache: newer.raw });
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const [prepared] = await journal(page);
  const next = JSON.parse(new TextDecoder().decode((await recoverText(prepared.archiveText, vector.words)).plaintext));
  for (const [id, original] of Object.entries(fullVault.trees)) expect(next.trees[id]).toEqual(original);
  expect(next.trees[current.meta.id]).toEqual(JSON.parse(before.draft));
  expect((await selectionState(page)).draft).toBe(before.draft);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
});

test('declining an older network version preserves the selected full vault and the next local export', async ({ page, context }) => {
  const state = await install(context, page);
  const earlier = await syntheticNativeVersion({ ...vault, trees: { [vault.active_tree_id]: tree } });
  state.header = earlier.header; state.raw = earlier.raw; state.versions = [earlier.listed];
  await restoreFile(page);
  const before = await selectionState(page);
  await openVersions(page);
  const confirmation = page.waitForEvent('dialog');
  const opening = page.locator('.vault-version-item').first().click();
  await (await confirmation).dismiss();
  await opening;
  await expect(page.locator('.vault-version-item').first()).toBeEnabled();
  expect(await selectionState(page)).toEqual(before);
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const operation = (await journal(page))[0];
  const next = JSON.parse(new TextDecoder().decode((await recoverText(operation.archiveText, vector.words)).plaintext));
  expect(Object.keys(next.trees).sort()).toEqual(Object.keys(vault.trees).sort());
  for (const [id, original] of Object.entries(vault.trees)) if (id !== vault.active_tree_id) expect(next.trees[id]).toEqual(original);
  expect(operation.parentTxId).toBeNull(); expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
});

test('opening a local_ version adopts its complete vault without inventing a network parent', async ({ page, context }) => {
  const state = await install(context, page);
  const earlier = await syntheticNativeVersion({ ...vault, trees: { [vault.active_tree_id]: tree } });
  await restoreFile(page, earlier.raw);
  await page.evaluate(({ vaultId, envelope }) => {
    localStorage.setItem('sejire.vaultArchive.v1.' + vaultId, JSON.stringify([{
      id: 'local_synthetic_full_vault', vaultId, savedAt: new Date(0).toISOString(), parentId: null, source: 'export', envelope,
    }]));
  }, { vaultId: vector.expectedVaultId, envelope: JSON.parse(vector.archiveText) });
  await openVersions(page);
  const confirmation = page.waitForEvent('dialog');
  const opening = page.locator('.vault-version-item').first().click();
  await (await confirmation).accept();
  await opening;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const selected = await selectionState(page);
  expect(JSON.parse(selected.session)).toEqual(expect.objectContaining({ vaultId: vector.expectedVaultId, headTxId: null, source: 'local' }));
  expect(JSON.parse(selected.session).cacheDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.parse(selected.cache)).toEqual(JSON.parse(vector.archiveText));
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  const operation = (await journal(page))[0];
  const next = JSON.parse(new TextDecoder().decode((await recoverText(operation.archiveText, vector.words)).plaintext));
  expect(Object.keys(next.trees).sort()).toEqual(Object.keys(vault.trees).sort());
  for (const [id, original] of Object.entries(vault.trees)) if (id !== vault.active_tree_id) expect(next.trees[id]).toEqual(original);
  expect(operation.parentTxId).toBeNull(); expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
});

test('a gateway cannot bind an old valid ciphertext to an unsigned network version', async ({ page, context }) => {
  const state = await install(context, page);
  const earlier = await syntheticNativeVersion({ ...vault, trees: { [vault.active_tree_id]: tree } });
  state.header = { ...earlier.header, signature: '' }; state.raw = earlier.raw; state.versions = [earlier.listed];
  let confirmations = 0;
  page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
  await restoreFile(page);
  const before = await selectionState(page);
  await openVersions(page);
  await page.locator('.vault-version-item').first().click();
  await expect(page.getByRole('dialog').locator('.form-error')).toBeVisible();
  await expect(page.locator('.vault-version-item').first()).toBeEnabled();
  expect(await selectionState(page)).toEqual(before); expect(confirmations).toBe(0);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
});

async function denyVaultSessionWrites(context) {
  await context.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key === 'sejire.vaultSession.v1') {
        throw new DOMException('Synthetic session storage failure', 'QuotaExceededError');
      }
      return write.call(this, key, value);
    };
  });
}

test('restoration does not claim success when the selected vault session cannot be persisted', async ({ page, context }) => {
  const state = await install(context, page); await denyVaultSessionWrites(context);
  await page.goto('/#/restore');
  const before = await selectionState(page);
  await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
  await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({
    name: 'synthetic-vault.json', mimeType: 'application/json', buffer: Buffer.from(vector.archiveText),
  });
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Браузер не смог сохранить');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toHaveCount(0);
  expect(await selectionState(page)).toEqual(before);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
});

test('a failed preparation session write retains the encrypted attempt and never offers a payment as successful preparation', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, wallet: true }); await denyVaultSessionWrites(context);
  const phrase = await prepareNew(page, { prepared: false });
  await expect(page.getByRole('alert')).toContainText('Браузер не смог сохранить');
  await expect(page.getByText('Подготовлено локально', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Подключить кошелёк|Подписать и отправить/ })).toHaveCount(0);
  const operations = await journal(page); expect(operations).toHaveLength(1);
  expect(operations[0].state).toBe('cancelled'); expect(operations[0].signedTx).toBeNull();
  expect(JSON.stringify(operations)).not.toContain(phrase);
  const recovered = JSON.parse(new TextDecoder().decode((await recoverText(operations[0].archiveText, phrase)).plaintext));
  expect(recovered.trees[tree.meta.id].commits).toEqual(tree.commits);
  expect(await page.evaluate(() => sessionStorage.getItem('sejire.vaultSession.v1'))).toBeNull();
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
});

test('both PDF downloads work with every external service blocked', async ({ page, context }) => {
  const state = await install(context, page), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await restoreFile(page);
  for (const type of ['classic', 'shezhire']) {
    await page.locator('summary[aria-label="Ещё"]').click();
    const event = page.waitForEvent('download');
    if (type === 'classic') await page.getByRole('button', { name: 'Древо в PDF', exact: true }).click();
    else {
      await page.getByRole('button', { name: 'Шежіре PDF', exact: true }).click();
      await page.locator('.shezhire-template-option').first().click();
    }
    const download = await event, bytes = await readFile(await download.path());
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.subarray(-32).toString()).toContain('%%EOF');
  }
  expect(state.external).toEqual([]); expect(state.denied).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(errors).toEqual([]);
});

test('imported deep ancestry survives all four PDF downloads with the network blocked', async ({ page, context }) => {
  const state = await install(context, page, { draft: true });
  const people = {};
  const paternalNames = [];
  for (let generation = 1; generation <= 32; generation++) {
    const id = `p${generation}`, name = `Ата${String(generation).padStart(2, '0')}`;
    paternalNames.push(name);
    people[id] = { id, name, sex: 'M', parents: generation === 32 ? [] : [`p${generation + 1}`] };
  }
  people.p1.parents.push('m1');
  people.m1 = { id: 'm1', name: 'Айғаным', sex: 'F', parents: [] };
  const imported = { schema: 'sejire/tree-export/v1',
    store: { meta: { ...tree.meta, title: 'Терең шежіре' }, draft: { persons: people }, versions: {}, commits: {} },
    guide: { step: 'done', selfId: 'p1' } };
  await page.goto('/');
  await expect(page.locator('summary[aria-label="Ещё"]')).toBeVisible();
  page.on('dialog', dialog => dialog.accept());
  await page.locator('input[type=file][accept="application/json,.json"]').setInputFiles({
    name: 'deep-tree.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)),
  });
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('sejire.draft.tree.v1')).meta.title)).toBe(imported.store.meta.title);

  for (const template of [null, 'Қолжазба', 'Тізім', 'Баспалдақ']) {
    await page.locator('summary[aria-label="Ещё"]').click();
    const downloading = page.waitForEvent('download');
    if (template) {
      await page.getByRole('button', { name: 'Шежіре PDF', exact: true }).click();
      await page.getByRole('button', { name: new RegExp(template) }).click();
    } else {
      await page.getByRole('button', { name: 'Древо в PDF', exact: true }).click();
    }
    const download = await downloading;
    expect(await download.failure()).toBeNull();
    const body = execFileSync('pdftotext', ['-raw', await download.path(), '-'], { encoding: 'utf8' });
    const joined = body.replace(/\s+/gu, '');
    for (const name of paternalNames) expect(joined, template || 'classic').toContain(name);
    if (template) expect(joined).not.toContain('Айғаным');
    else expect(joined).toContain('Айғаным');
    expect(body.split('\f').length - 1).toBeGreaterThan(1);
  }
  expect(state.external).toEqual([]);
  expect(state.posts).toEqual([]);
});

test('the offline decoder link downloads the exact standalone HTML from the real static server', async ({ page, context }) => {
  const state = await install(context, page);
  await page.goto('/#/restore');
  const recovery = page.getByRole('link', { name: 'Скачать автономный расшифровщик', exact: true });
  expect(await recovery.evaluate(link => link.href)).toBe(ORIGIN + '/recovery/recovery.html');
  const event = page.waitForEvent('download');
  await recovery.click();
  const download = await event;
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toBe('sejire-recovery.html');
  const downloaded = await readFile(await download.path());
  expect(downloaded.equals(await readFile(new URL('../../../tools/recovery/recovery.html', import.meta.url)))).toBe(true);
  expect(state.external).toEqual([]); expect(state.denied).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
});

test('a sandboxed manifest fallback loads independent assets and the exact offline decoder under its manifest path', async ({ page, context }) => {
  const host = `https://${'a'.repeat(52)}.arweave.net`, prefix = '/' + 'M'.repeat(43);
  const requested = [], denied = [], errors = [];
  await context.addInitScript(() => localStorage.setItem('sejire.locale', 'ru'));
  page.on('pageerror', error => errors.push(error.message));
  await context.routeWebSocket('**/*', route => { denied.push(route.url()); route.close({ code: 1008, reason: 'Synthetic offline test' }); });
  await installRouteMock(context, async route => {
    const url = new URL(route.request().url());
    if (url.origin !== host || !url.pathname.startsWith(prefix + '/')) { denied.push(url.origin + url.pathname); return route.abort('blockedbyclient'); }
    requested.push(url.pathname);
    const path = url.pathname === prefix + '/unknown/deep/route' ? '/' : url.pathname.slice(prefix.length);
    // The browser sees the manifest origin. The fixture reads static files
    // from the local preview with that server's own Host header.
    const response = await context.request.get(ORIGIN + path + url.search, { maxRedirects: 0 });
    return route.fulfill({ response });
  });
  try {
    await page.goto(host + prefix + '/unknown/deep/route#/restore');
    await expect(page.locator('base')).toHaveAttribute('href', prefix + '/');
    const recovery = page.getByRole('link', { name: 'Скачать автономный расшифровщик', exact: true });
    expect(await recovery.evaluate(link => link.href)).toBe(host + prefix + '/recovery/recovery.html');
    // Chromium cancels downloads answered by route.fulfill (Playwright #28253).
    // Check this virtual gateway's actual resolved response bytes here, and
    // keep the native browser download assertion in the real-server test above.
    const decoder = await recovery.evaluate(async link => {
      const response = await fetch(link.href, { credentials: 'omit' });
      return { status: response.status, url: response.url, text: await response.text() };
    });
    expect(decoder.status).toBe(200);
    expect(decoder.url).toBe(host + prefix + '/recovery/recovery.html');
    expect(Buffer.from(decoder.text).equals(await readFile(new URL('../../../tools/recovery/recovery.html', import.meta.url)))).toBe(true);
    await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
    await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({
      name: 'synthetic-vault.json', mimeType: 'application/json', buffer: Buffer.from(vector.archiveText),
    });
    await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
    expect(requested.some(path => path.startsWith(prefix + '/assets/') && path.endsWith('.js'))).toBe(true);
    expect(denied).toEqual([]); expect(errors).toEqual([]);
  } finally {
    await drainRouteMocks(context);
  }
});

test('a chosen custom node remains usable through restore, versions, preparation and reload with default gateways blocked', async ({ page, context }) => {
  const state = await install(context, page, { wallet: true });
  const custom = 'https://node.test.example', remote = await syntheticNativeVersion(vault);
  state.onlyNode = custom; state.header = remote.header; state.raw = remote.raw; state.versions = [remote.listed];
  await page.goto('/#/restore');
  await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
  await page.getByLabel('ID транзакции Arweave (необязательно)', { exact: true }).fill(remote.header.id);
  await page.locator('.independent-restore details > summary').click();
  await page.locator('.independent-restore input[type="url"]').fill(custom);
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
  await openVersions(page);
  const confirmation = page.waitForEvent('dialog');
  const opening = page.locator('.vault-version-item').first().click();
  await (await confirmation).accept(); await opening;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовить зашифрованную копию', exact: true }).click();
  await expect(page.getByText('Подготовлено локально', { exact: true })).toBeVisible();
  await expect(page.locator('.direct-node input[type="url"]')).toHaveValue(custom);
  await page.getByRole('button', { name: 'Подключить кошелёк и узнать цену', exact: true }).click();
  await expect(page.getByRole('button', { name: /Подписать и отправить/ })).toBeVisible();
  const before = (await journal(page))[0];
  expect(before.parentTxId).toBe(remote.header.id); expect(before.quote.node).toBe(custom);
  const next = JSON.parse(new TextDecoder().decode((await recoverText(before.archiveText, vector.words)).plaintext));
  expect(Object.keys(next.trees).sort()).toEqual(Object.keys(vault.trees).sort());
  for (const [id, original] of Object.entries(vault.trees)) if (id !== vault.active_tree_id) expect(next.trees[id]).toEqual(original);
  await page.reload();
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(page.locator('.direct-node input[type="url"]')).toHaveValue(custom);
  await page.getByRole('button', { name: 'Обновить цену', exact: true }).click();
  await expect.poll(async () => (await journal(page))[0].revision).toBeGreaterThan(before.revision);
  await expect(page.getByRole('button', { name: 'Обновить цену', exact: true })).toBeEnabled();
  const after = (await journal(page))[0];
  expect(after.id).toBe(before.id); expect(after.archiveText).toBe(before.archiveText); expect(after.quote.node).toBe(custom);
  expect(state.external.length).toBeGreaterThan(0);
  expect(state.external.every(request => request.split(' ')[1].startsWith(custom + '/'))).toBe(true);
  expect(state.denied).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
});

test('a valid but wrong archive phrase cannot replace any local state or trigger a network fallback', async ({ page, context }) => {
  const state = await install(context, page);
  await page.goto('/#/restore');
  const before = await selectionState(page);
  // The accessible name stays constant after editing. The wrapping label's
  // raw descendant text can also include a controlled textarea's defaultValue.
  const archiveWords = page.getByRole('textbox', { name: '12 слов SEJIRE', exact: true });
  await page.getByLabel('Зашифрованный архив, комплект или квитанция', { exact: true }).setInputFiles({
    name: 'synthetic-kit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(kit)),
  });
  await archiveWords.fill(vectors[1].words);
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('не относится к этим словам');
  expect(await selectionState(page)).toEqual(before);
  expect(state.external).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
  // The selected encrypted bytes remain available for a deliberate correction.
  await expect(page.getByText('synthetic-kit.json', { exact: true })).toBeVisible();
  await expect(archiveWords).toBeEditable();
  await archiveWords.fill(vector.words);
  await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
  const after = await selectionState(page);
  expect(JSON.parse(after.cache)).toEqual(JSON.parse(vector.archiveText));
  expect(JSON.stringify(after)).not.toContain(vector.words);
  expect(state.external).toEqual([]); expect(state.signs).toBe(0); expect(state.posts).toEqual([]);
});

test('leaving restoration while a verified network archive is delayed cannot later replace the draft or session', async ({ page, context }) => {
  const state = await install(context, page, { draft: true });
  const remote = await syntheticNativeVersion(vault);
  state.header = remote.header; state.raw = remote.raw;
  let releaseResponse, sawRequest, navigationDone = false, prompts = 0;
  const gate = new Promise(resolve => { releaseResponse = resolve; });
  const requested = new Promise(resolve => { sawRequest = resolve; });
  const matcher = new RegExp('^https://(?:arweave\\.net|turbo-gateway\\.com)/(?:raw/)?' + remote.header.id + '$');
  await context.route(matcher, async route => {
    sawRequest(); await gate;
    try { await text(route, remote.raw); }
    catch (error) { if (!navigationDone) throw error; } // An aborted read may already be gone.
  });
  page.on('dialog', async dialog => { prompts++; await dialog.accept(); });
  try {
    await page.goto('/#/restore');
    const before = await selectionState(page);
    await page.getByLabel('12 слов SEJIRE', { exact: true }).fill(vector.words);
    await page.getByLabel('ID транзакции Arweave (необязательно)', { exact: true }).fill(remote.header.id);
    await page.getByRole('button', { name: 'Открыть архив', exact: true }).click();
    await requested;
    await page.evaluate(() => { location.hash = ''; });
    await expect(page.locator('.independent-restore')).toHaveCount(0);
    navigationDone = true; releaseResponse();
    // Observe beyond completion of the small, deliberately delayed response.
    // No subsequent screen action may be caused by an unmounted restore flow.
    await page.waitForTimeout(1_000);
    expect(prompts).toBe(0);
    expect(await selectionState(page)).toEqual(before);
    expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.denied).toEqual([]);
  } finally { releaseResponse(); await context.unrouteAll({ behavior: 'wait' }); }
});

test('an unavailable IndexedDB journal blocks preparation and wallet access while preserving the editor draft', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, wallet: true });
  await context.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    window.__deniedDirectJournal = 0;
    IDBFactory.prototype.open = function (name, ...args) {
      if (name === 'sejire-direct-arweave-v1') {
        window.__deniedDirectJournal++;
        throw new DOMException('Synthetic journal access denied', 'SecurityError');
      }
      return open.call(this, name, ...args);
    };
  });
  await page.goto('/');
  // An unreadable journal is treated as potentially pending. The editor
  // therefore offers its existing-operation action before it shows the error.
  const resume = page.getByRole('button', { name: 'Продолжить сохранение', exact: true });
  await expect(resume).toBeEnabled();
  // Mount also persists the normalized historical draft. Take the exact-byte
  // baseline after startup, before any click, and check all original fields.
  const before = await selectionState(page);
  expect(JSON.parse(before.draft)).toMatchObject(tree);
  await resume.click();
  await expect(page.getByRole('alert')).toContainText('Не удалось проверить прежние заказы');
  await expect(page.getByRole('button', { name: /Создать 12 слов SEJIRE|Подключить кошелёк|Подписать и отправить/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.__deniedDirectJournal)).toBeGreaterThan(0);
  expect(await selectionState(page)).toEqual(before);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
});

test('a definitive Wander decline keeps the same encrypted backup and requires an explicit second signing action', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, wallet: true });
  await prepareNew(page);
  await page.getByRole('button', { name: 'Подключить кошелёк и узнать цену', exact: true }).click();
  const before = (await journal(page))[0];
  state.reject = 'User failed to sign the transaction manually';
  await page.getByRole('button', { name: /Подписать и отправить/ }).click();
  await expect(page.getByRole('alert')).toContainText('Кошелёк отклонил запрос');
  await expect(page.getByRole('button', { name: /Подписать и отправить/ })).toBeEnabled();
  const declined = (await journal(page))[0];
  expect(declined.state).toBe('prepared'); expect(declined.signingIntent).toBeNull();
  expect(declined.archiveText).toBe(before.archiveText); expect(declined.id).toBe(before.id);
  expect(state.signs).toBe(1); expect(state.posts).toEqual([]);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать комплект восстановления', exact: true }).click();
  const download = await downloadEvent;
  expect(await download.failure()).toBeNull();
  expect(JSON.parse(await readFile(await download.path(), 'utf8')).archiveText).toBe(before.archiveText);
  expect(state.signs).toBe(1); expect(state.posts).toEqual([]);
  state.reject = false;
  await page.getByRole('button', { name: /Подписать и отправить/ }).click();
  await expect(page.getByText('Подтверждено и проверено', { exact: true })).toBeVisible();
  const completed = (await journal(page))[0];
  expect(completed.id).toBe(before.id); expect(completed.archiveText).toBe(before.archiveText);
  expect(state.signs).toBe(2); expect(state.posts.filter(path => path === '/tx')).toHaveLength(1);
  expect(state.denied).toEqual([]);
});

test('the independent build preserves the final raw profile input across immediate reload', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, seedOnce: true });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('button.person-card[data-card]').first().dispatchEvent('click');
  await expect(page.locator('.person-panel.is-open')).toBeVisible();
  const name = await page.locator('.person-panel input').first().inputValue();
  const before = JSON.parse((await selectionState(page)).draft);
  const person = Object.values(before.draft.persons).find(person => person.name === name);
  expect(person).toBeTruthy();
  const note = 'Последние введённые символы: Әә — пробел ';
  const reloading = page.waitForEvent('domcontentloaded');
  await page.locator('.person-panel textarea').evaluate((field, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    location.reload();
  }, note);
  await reloading;
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  const after = JSON.parse((await selectionState(page)).draft);
  expect(after.draft.persons[person.id].notes).toBe(note);
  expect(after.commits).toEqual(before.commits); expect(after.versions).toEqual(before.versions);
  expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
  expect(state.denied).toEqual([]); expect(errors).toEqual([]);
});

test('independent editor ownership transfers between two real tabs without replacing the latest draft', async ({ page, context }) => {
  const state = await install(context, page, { draft: true, seedOnce: true });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  const before = JSON.parse((await selectionState(page)).draft);
  const other = await context.newPage(); other.on('pageerror', error => errors.push(error.message));
  try {
    await other.goto('/');
    await expect(other.locator('.draft-access-notice')).toContainText('открыт в другой вкладке');
    await expect(other.getByRole('button', { name: 'Сохранить', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Освободить черновик', exact: true }).click();
    await other.getByRole('button', { name: 'Продолжить здесь', exact: true }).click();
    await other.locator('button.person-card[data-card]').first().dispatchEvent('click');
    await expect(other.locator('.person-panel.is-open')).toBeVisible();
    const name = await other.locator('.person-panel input').first().inputValue();
    const person = Object.values(before.draft.persons).find(person => person.name === name);
    const note = 'Последняя версия принадлежит второй вкладке';
    await other.locator('.person-panel textarea').fill(note);
    await other.locator('.person-panel-head button').click();
    await page.getByRole('button', { name: 'Продолжить здесь', exact: true }).click();
    await expect(page.locator('.draft-access-notice')).toContainText('открыт в другой вкладке');
    expect(JSON.parse((await selectionState(page)).draft).draft.persons[person.id].notes).toBe(note);
    await other.close();
    // Closing a document enqueues Web Locks cleanup on the lock task queue.
    // Observe that cleanup before the app's explicit, non-waiting ifAvailable
    // request; page.close() alone is not the lock manager's acknowledgement.
    await expect.poll(() => page.evaluate(async () =>
      (await navigator.locks.query()).held.filter(lock => lock.name === 'sejire.draft-writer.v1').length
    ), { message: 'The closed tab must release its actual draft writer lock' }).toBe(0);
    await page.getByRole('button', { name: 'Продолжить здесь', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
    expect(await page.evaluate(async () =>
      (await navigator.locks.query()).held.filter(lock => lock.name === 'sejire.draft-writer.v1').map(lock => lock.mode)
    )).toEqual(['exclusive']);
    const latest = JSON.parse((await selectionState(page)).draft);
    expect(latest.draft.persons[person.id].notes).toBe(note);
    expect(latest.commits).toEqual(before.commits); expect(latest.versions).toEqual(before.versions);
    expect(state.signs).toBe(0); expect(state.posts).toEqual([]); expect(state.external).toEqual([]);
    expect(state.denied).toEqual([]); expect(errors).toEqual([]);
  } finally { if (!other.isClosed()) await other.close(); }
});
