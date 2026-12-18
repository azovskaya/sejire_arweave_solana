import type { SejireKeys } from './crypto/keys';
import { emptyVault, openEnvelope, type VaultV1 } from './crypto/vault';
import { parseEnvelope } from './crypto/envelope';
import { coerceTreeStore } from './treeJson';
import { getVaultSession, vaultEnvelopeDigest } from './vaultSession/session';
import { captureVaultPreparation, type VaultPreparationSnapshot } from './vaultSession/selection';
import { assertDraftWriteToken } from './draftOwnership';
import { reconcileIndependentCompletions } from './independentFinalization';
import { retrieveNativeVault } from './recovery/historicalNative';
import { requireDirect } from './directArweave/errors';
import { listDirectOperations } from './directArweave/journal';
import { verifyDirectSigned } from './directArweave/transaction';
import { sha256, verifyArchiveBinding } from './directArweave/format';
import type { DirectOperation } from './directArweave/types';

function validVault(vault: VaultV1 | null, vaultId: string, allowEmpty = false): vault is VaultV1 {
  return Boolean(vault && vault.schema === 'sejire/vault/v1' && vault.vault_id === vaultId &&
    vault.trees && typeof vault.trees === 'object' && !Array.isArray(vault.trees) &&
    (allowEmpty || Object.keys(vault.trees).length > 0) && Object.entries(vault.trees).every(([id, tree]) =>
      !['__proto__', 'constructor', 'prototype'].includes(id) && coerceTreeStore(tree)) &&
    (vault.active_tree_id === null || Object.hasOwn(vault.trees, vault.active_tree_id)));
}

async function cachedPreparation(keys: SejireKeys, knownParent: string | null, operations: DirectOperation[], cachedText: string | null) {
  const preparation = operations.find(operation => ['prepared', 'cancelled'].includes(operation.state) &&
    operation.archiveText === cachedText);
  if (!preparation) return null;
  // localStorage is shared between tabs, sessionStorage is not. A cancelled
  // free preparation can therefore be newer than this tab's network session.
  // Use only its exact journaled bytes, never an arbitrary generic cache.
  await verifyArchiveBinding(preparation);
  requireDirect(preparation.id === await sha256(new TextEncoder().encode(
    `sejire/direct-arweave/v1\0${preparation.vaultId}\0${preparation.archiveDigest}`)), 'storage_conflict');
  requireDirect(preparation.parentTxId === knownParent, 'storage_conflict');
  const vault = await openEnvelope(keys, parseEnvelope(JSON.parse(preparation.archiveText)));
  if (!validVault(vault, keys.vaultId)) throw Error('invalid_archive');
  return { vault, parentTxId: knownParent };
}

/** Bind asynchronous decryption/retrieval to the exact local selection it read.
 * The caller also uses this snapshot for the final cache/session write, so a
 * change during loading or later encryption cannot be mistaken for our base. */
async function readSelectedBase<T>(vaultId: string, read: (snapshot: VaultPreparationSnapshot) => Promise<T>) {
  const selectionSnapshot = captureVaultPreparation(vaultId);
  const value = await read(selectionSnapshot);
  assertDraftWriteToken(selectionSnapshot.draftToken);
  const after = captureVaultPreparation(vaultId);
  if (after.cache !== selectionSnapshot.cache || after.session !== selectionSnapshot.session) throw Error('vault_selection_changed');
  return { value, selectionSnapshot };
}

/** An explicitly opened offline snapshot is the user's chosen complete vault.
 * Replacing it with an older network version would silently drop other trees. */
export async function loadIndependentVaultForPublish(keys: SejireKeys, options: { parentTxId?: string | null; freshKey?: boolean } = {}) {
  const before = getVaultSession();
  const matchingSession = before?.vaultId === keys.vaultId;
  if (!options.freshKey && matchingSession && options.parentTxId !== undefined) {
    // A render-time prop must not move an already selected vault back to an
    // older HEAD. Explicit version selection changes the session first.
    requireDirect(options.parentTxId === before.headTxId, 'storage_conflict');
  }
  const requested = !options.freshKey && matchingSession && options.parentTxId === undefined
    ? { ...options, parentTxId: before.headTxId } : options;
  if (!options.freshKey && before?.vaultId === keys.vaultId && before.source !== 'file' && before.source !== 'local') {
    // Preserve an existing local preparation before completion reconciliation
    // can advance a stale network session or replace its generic cache.
    const prepared = await readSelectedBase(keys.vaultId, async snapshot => cachedPreparation(keys, requested.parentTxId ?? null,
      await listDirectOperations({ vaultId: keys.vaultId }), snapshot.cache));
    if (prepared.value) return { ...prepared.value, selectionSnapshot: prepared.selectionSnapshot };
  }
  if (!options.freshKey) await reconcileIndependentCompletions(keys.vaultId);
  // Reconciliation may legitimately advance a completed version. Capture the
  // stable selection after it, before any asynchronous read of the next base.
  const loaded = await readSelectedBase(keys.vaultId, async snapshot => {
    const session = getVaultSession();
    const adjusted = before?.vaultId === keys.vaultId && session?.vaultId === keys.vaultId &&
      requested.parentTxId === before.headTxId ? { ...requested, parentTxId: session.headTxId } : requested;
    if (!options.freshKey && session?.vaultId === keys.vaultId &&
        (session.source === 'file' || session.source === 'local')) {
      let envelope;
      try { envelope = parseEnvelope(JSON.parse(snapshot.cache ?? 'null')); }
      catch { throw Error('invalid_archive'); }
      // Older tabs without a digest cannot prove which complete archive was
      // selected. Require an explicit reopen instead of binding an arbitrary cache.
      if (vaultEnvelopeDigest(envelope) !== session.cacheDigest) throw Error('vault_selection_changed');
      const vault = await openEnvelope(keys, envelope);
      if (!validVault(vault, keys.vaultId)) throw Error('invalid_archive');
      return { vault, parentTxId: session.headTxId };
    }
    // Only the caller that generated brand-new words may start an empty vault.
    if (options.freshKey) {
      let cached: VaultV1 | null = null;
      try { if (snapshot.cache) cached = await openEnvelope(keys, parseEnvelope(JSON.parse(snapshot.cache))); }
      catch { /* Fresh words have no required prior archive. */ }
      return { vault: validVault(cached, keys.vaultId, true) ? cached : emptyVault(keys.vaultId), parentTxId: null };
    }
    const suppliedParent = adjusted.parentTxId ?? null;
    const knownParent = suppliedParent && session?.headTxId === suppliedParent && session.vaultId !== keys.vaultId
      ? null : suppliedParent;
    const operations = await listDirectOperations({ vaultId: keys.vaultId });
    const prepared = await cachedPreparation(keys, knownParent, operations, snapshot.cache);
    if (prepared) return prepared;
    if (knownParent) {
      // A completed local journal keeps the original signed header and exact
      // ciphertext. Re-verify that binding so a new local backup remains possible
      // offline, without trusting a generic cache or an unproven version label.
      const journaled = operations.find(operation =>
        operation.txId === knownParent && operation.state === 'complete');
      if (journaled) {
        await verifyDirectSigned(journaled);
        const vault = await openEnvelope(keys, parseEnvelope(JSON.parse(journaled.archiveText)));
        if (!validVault(vault, keys.vaultId)) throw Error('invalid_archive');
        return { vault, parentTxId: knownParent };
      }
      // A known network version must be bound to its native transaction, not just
      // to a digest supplied by the same gateway. If its metadata is unavailable,
      // leave the selected version and local cache intact; an older discovered
      // version must never silently replace this HEAD during a new save.
      const verified = await retrieveNativeVault(knownParent, keys);
      return { vault: verified.vault, parentTxId: knownParent };
    }
    // An index can omit a newer version or expose its header before its bytes.
    // Neither the first downloadable candidate nor an unselected generic cache
    // is permission to build the next full vault on an older snapshot. Restore
    // lets the owner choose a verified version/file explicitly; an empty or
    // unavailable index must not silently create a new vault under existing words.
    throw Error('vault_selection_required');
  });
  return { ...loaded.value, selectionSnapshot: loaded.selectionSnapshot };
}
