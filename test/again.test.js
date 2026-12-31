// Cores the seeder's store knows without listing them: dropped ones that
// come back, and ones first seen as another core's referrer. And a space's
// view cores, which name no space, are dropped with it.

const test = require('node:test')
const assert = require('node:assert/strict')
const b4a = require('b4a')
const createTestnet = require('@hyperswarm/testnet')
const { createSeeder, createPeering, pair } = require('..')
const { sleep, tmpDirs, waitFor, device } = require('./helpers')

const hex = (buf) => b4a.toString(buf, 'hex')
const LATER = 8 * 24 * 3600 * 1000 // past the week a drop waits

test('cores the store knows but does not list', async (t) => {
  const testnet = await createTestnet(3)
  const dirs = tmpDirs()
  const open = []
  const dataDir = dirs.make()
  let seeder = await createSeeder({ dataDir, bootstrap: testnet.bootstrap })
  t.after(async () => {
    for (const close of open.reverse()) { try { await close() } catch {} }
    try { await seeder.close() } catch {}
    await testnet.destroy()
    dirs.clean()
  })

  const d = device(testnet.bootstrap, dirs.make())
  open.push(() => d.close())
  const connect = () => {
    const p = createPeering({ dht: d.swarm.dht, store: d.store, keyPair: d.swarm.keyPair, keys: [seeder.seederKey] })
    open.push(() => p.close())
    return p
  }
  const pairUp = async () => { await pair({ swarm: d.swarm, link: seeder.openPairing().link }); seeder.closePairing() }
  const core = async (name) => {
    const c = d.store.get({ name })
    await c.append([b4a.from(name + ' 1'), b4a.from(name + ' 2')])
    return c
  }
  const listed = (c) => seeder.peer.db.getCoreRecord(c.key)
  const held = async (c) => {
    if (!(await listed(c))) return false
    const s = seeder.peer.store.get({ key: c.key })
    await s.ready()
    const ok = s.contiguousLength >= c.length
    await s.close()
    return ok
  }

  const space = await core('space')
  await pairUp()
  let peering = connect()
  peering.addCoreBackground(space, { referrer: space.key })
  await waitFor('the first backup', () => held(space))

  await t.test('a dropped space is backed up again when the device comes back', async () => {
    await seeder.forgetDevice(d.key)
    await peering.close()
    assert.equal(await seeder.runDrops(Date.now() + LATER), 1)
    assert.equal(await listed(space), null)
    await pairUp()
    peering = connect()
    peering.addCoreBackground(space, { referrer: space.key })
    await waitFor('the second backup', () => held(space))
    const { bytes } = (await seeder.devices()).find((x) => x.deviceKey === d.key)
    assert.equal(bytes, space.byteLength, 'and counted')
    await space.append(b4a.from('space 3'))
    await waitFor('a later block', () => held(space))
  })

  await t.test('also one an older seeder left out, after a restart', async () => {
    await peering.close()
    seeder.peer.db.deleteCore(space.key)
    await seeder.peer.flush()
    await seeder.close()
    seeder = await createSeeder({ dataDir, bootstrap: testnet.bootstrap })
    assert.equal(await listed(space), null)
    peering = connect()
    peering.addCoreBackground(space, { referrer: space.key })
    await waitFor('the backup', () => held(space))
  })

  await t.test('a space first seen as a referrer', async () => {
    const other = await core('other')
    const picture = await core('picture')
    peering.addCoreBackground(picture, { referrer: other.key })
    await waitFor('the picture', () => held(picture))
    // On the next connection the seeder's store learns the length.
    await peering.close()
    peering = connect()
    peering.addCoreBackground(picture, { referrer: other.key })
    await sleep(1000)
    peering.addCoreBackground(other, { referrer: other.key })
    await waitFor('the space', () => held(other))
  })

  await t.test('view cores are dropped with a space registered just before', async () => {
    const fresh = await core('fresh')
    const view = await core('view')
    // As blind-peering sends an Autobase: the writers, then the views.
    const channel = [...peering.blindPeers.values()][0].channel
    channel.addCores({ priority: 1, referrer: fresh.key, announce: false, cores: [{ key: fresh.key, length: 2 }] })
    channel.addCores({ priority: 1, referrer: null, announce: false, cores: [{ key: view.key, length: 2 }] })
    await waitFor('both', async () => (await held(fresh)) && (await held(view)))
    await seeder.scheduleDrop(hex(fresh.key), 0)
    await waitFor('both gone', async () => !(await listed(fresh)) && !(await listed(view)), { timeout: 5000 })
  })
})
