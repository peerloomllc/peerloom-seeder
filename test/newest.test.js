// "Keep only the newest entry" for selected cores: permission checks, input
// validation, trimming existing and later blocks to 1, skipping the 90-day
// cleanup, scoping to the owning space, dropping records with the space and
// reloading after restart.

const test = require('node:test')
const assert = require('node:assert/strict')
const b4a = require('b4a')
const Corestore = require('corestore')
const Hyperbee = require('hyperbee')
const createTestnet = require('@hyperswarm/testnet')
const { createSeeder, createPeering, pair, createAsker } = require('..')
const { tmpDirs, waitFor, device, sleep } = require('./helpers')

const hex = (buf) => b4a.toString(buf, 'hex')
const DAY = 24 * 3600 * 1000

async function heldBlocks (seeder, key, len) {
  const c = seeder.peer.store.get({ key })
  await c.ready()
  const out = []
  for (let i = 0; i < Math.max(c.length, len); i++) out.push(await c.has(i))
  await c.close()
  return out
}

test('newest', async (t) => {
  const testnet = await createTestnet(3)
  const dirs = tmpDirs()
  const open = []
  const seederDir = dirs.make()
  let seeder = await createSeeder({ dataDir: seederDir, bootstrap: testnet.bootstrap })
  t.after(async () => {
    for (const close of open.reverse()) { try { await close() } catch {} }
    try { await seeder.close() } catch {}
    await testnet.destroy()
    dirs.clean()
  })

  async function member () {
    const d = device(testnet.bootstrap, dirs.make())
    const peering = createPeering({ dht: d.swarm.dht, store: d.store, keyPair: d.swarm.keyPair, keys: [seeder.seederKey] })
    const asker = createAsker({ dht: () => d.swarm.dht, keyPair: d.swarm.keyPair })
    open.push(async () => { await peering.close(); await d.close() })
    return { ...d, peering, asker }
  }

  const A = await member()
  const B = await member()
  const stranger = await member()
  await pair({ swarm: A.swarm, link: seeder.openPairing().link, app: 'PearCircle' })
  await pair({ swarm: B.swarm, link: seeder.openPairing().link, app: 'PearCircle' })
  seeder.closePairing()
  const seederKey = hex(seeder.seederKey)

  const spaceCore = A.store.get({ name: 'space-a' })
  const normalCore = A.store.get({ name: 'normal-a' })
  const posCore = A.store.get({ name: 'pos-a' })
  const prePosCore = A.store.get({ name: 'pre-pos-a' })
  const neverCore = A.store.get({ name: 'never-uploaded' })
  await Promise.all([spaceCore.ready(), normalCore.ready(), posCore.ready(), prePosCore.ready(), neverCore.ready()])
  const space = hex(spaceCore.key)

  await spaceCore.append([b4a.from('space-0')])
  await normalCore.append(['n0', 'n1', 'n2'].map((x) => b4a.from(x)))
  await posCore.append(Array.from({ length: 10 }, (_, i) => b4a.from('pos-' + i)))
  await prePosCore.append(Array.from({ length: 10 }, (_, i) => b4a.from('pre-' + i)))

  A.peering.addCoreBackground(spaceCore, { target: spaceCore.key, referrer: spaceCore.key })
  A.peering.addCoreBackground(normalCore, { target: normalCore.key, referrer: spaceCore.key })
  A.peering.addCoreBackground(posCore, { target: posCore.key, referrer: spaceCore.key })

  await waitFor('seeder holds space, normal and pos cores', async () => {
    if (!seeder.allowedSpaces().includes(space)) return false
    const n = await heldBlocks(seeder, normalCore.key, 3)
    const p = await heldBlocks(seeder, posCore.key, 10)
    return n.every(Boolean) && p.every(Boolean)
  })

  // Space B registered by B only.
  const spaceBCore = B.store.get({ name: 'space-b' })
  await spaceBCore.append(['b0', 'b1', 'b2', 'b3'].map((x) => b4a.from(x)))
  B.peering.addCoreBackground(spaceBCore, { target: spaceBCore.key, referrer: spaceBCore.key })
  const spaceB = hex(spaceBCore.key)
  await waitFor('seeder holds space B', async () => {
    return seeder.allowedSpaces().includes(spaceB) && (await heldBlocks(seeder, spaceBCore.key, 4)).every(Boolean)
  })

  await t.test('refuses unpaired devices, unknown spaces, non-registrants and invalid input', async () => {
    await assert.rejects(stranger.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: [hex(posCore.key)] }), /paired/)
    await assert.rejects(A.asker.ask(seederKey, { t: 'newest', bootstrap: 'f'.repeat(64), cores: [hex(posCore.key)] }), /does not hold/)
    await assert.rejects(B.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: [hex(posCore.key)] }), /back that up/)
    await assert.rejects(A.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: 'not-an-array' }), /list of core keys/)
    await assert.rejects(A.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: ['short'] }), /list of core keys/)
  })

  await t.test('trims an existing 10-entry core to 1 block and updates storage usage', async () => {
    const before = await seeder.peer.db.getCoreRecord(posCore.key)
    const r = await A.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: [hex(posCore.key), hex(prePosCore.key), hex(neverCore.key)] })
    assert.equal(r.count, 3)
    const blocks = await heldBlocks(seeder, posCore.key, 10)
    assert.deepEqual(blocks, [false, false, false, false, false, false, false, false, false, true])
    const after = await seeder.peer.db.getCoreRecord(posCore.key)
    assert.equal(after.blocksCleared, 9)
    assert.ok(after.bytesCleared > 0)
    assert.ok(after.bytesAllocated < before.bytesAllocated)
  })

  await t.test('trims cores uploaded after the newest request and later appends', async () => {
    A.peering.addCoreBackground(prePosCore, { target: prePosCore.key, referrer: spaceCore.key })
    await waitFor('prePosCore registered on seeder', async () => {
      const rec = await seeder.peer.db.getCoreRecord(prePosCore.key)
      return rec && rec.length === 10
    })
    await waitFor('prePosCore holds only newest block', async () => {
      const blocks = await heldBlocks(seeder, prePosCore.key, 10)
      return blocks[9] === true && blocks.slice(0, 9).every((x) => !x)
    })

    await posCore.append([b4a.from('pos-10'), b4a.from('pos-11')])
    await waitFor('posCore keeps only block 11 after appends', async () => {
      const rec = await seeder.peer.db.getCoreRecord(posCore.key)
      if (!rec || rec.length < 12) return false
      const blocks = await heldBlocks(seeder, posCore.key, 12)
      return blocks[11] === true && blocks.slice(0, 11).every((x) => !x)
    })
  })

  await t.test('retention skips newest cores after 90+ days while clearing normal cores', async () => {
    await A.asker.ask(seederKey, { t: 'retain', bootstrap: space, days: 90 })
    const t0 = Date.now()
    await seeder.runRetention(t0)
    // Add one retainmark for posCore manually via another retain call isn't possible because it is already newest;
    // verify the normal core clears while posCore keeps block 11.
    await normalCore.append([b4a.from('n3')])
    await waitFor('normalCore block 3 on seeder', async () => (await heldBlocks(seeder, normalCore.key, 4))[3] === true)
    await seeder.runRetention(t0 + 91 * DAY)
    assert.deepEqual(await heldBlocks(seeder, normalCore.key, 4), [false, false, false, true])
    assert.equal((await heldBlocks(seeder, posCore.key, 12))[11], true)
    assert.equal((await heldBlocks(seeder, prePosCore.key, 10))[9], true)
  })

  await t.test('cannot trim a core belonging only to another space', async () => {
    const r = await A.asker.ask(seederKey, { t: 'newest', bootstrap: space, cores: [hex(spaceBCore.key)] })
    assert.equal(r.count, 1)
    await sleep(500)
    assert.deepEqual(await heldBlocks(seeder, spaceBCore.key, 4), [true, true, true, true])
    await spaceBCore.append(b4a.from('b4'))
    await waitFor('spaceB block 4 arrives', async () => (await heldBlocks(seeder, spaceBCore.key, 5))[4] === true)
    assert.deepEqual(await heldBlocks(seeder, spaceBCore.key, 5), [true, true, true, true, true])
  })

  await t.test('restarting keeps newest rules active', async () => {
    await seeder.close()
    seeder = await createSeeder({ dataDir: seederDir, bootstrap: testnet.bootstrap })
    await posCore.append(b4a.from('pos-12'))
    A.peering.bump()
    const conn = A.swarm.dht.connect(seeder.seederKey, { keyPair: A.swarm.keyPair })
    conn.on('error', () => {})
    A.store.replicate(conn)
    try {
      await waitFor('posCore keeps only block 12 after restart', async () => {
        const rec = await seeder.peer.db.getCoreRecord(posCore.key)
        if (!rec || rec.length < 13) return false
        const blocks = await heldBlocks(seeder, posCore.key, 13)
        return blocks[12] === true && blocks.slice(0, 12).every((x) => !x)
      })
    } finally {
      conn.destroy()
    }
    await seeder.runRetention(Date.now() + 200 * DAY)
    assert.equal((await heldBlocks(seeder, posCore.key, 13))[12], true)
  })

  await t.test('runDrops removes newest records for the dropped space', async () => {
    await seeder.scheduleDrop(space, 0)
    await waitFor('space dropped', async () => !seeder.allowedSpaces().includes(space))
    await seeder.close()
    const checkStore = new Corestore(seederDir + '/seeder-state')
    const state = new Hyperbee(checkStore.get({ name: 'state' }), { keyEncoding: 'utf-8', valueEncoding: 'json' })
    await state.ready()
    const left = []
    for await (const { key } of state.createReadStream({ gt: 'newest/' + space + '/', lt: 'newest/' + space + '/~' })) left.push(key)
    await state.close()
    await checkStore.close()
    assert.deepEqual(left, [])
    // Reopen so t.after closes cleanly.
    seeder = await createSeeder({ dataDir: seederDir, bootstrap: testnet.bootstrap })
  })
})
