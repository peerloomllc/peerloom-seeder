// A fixed UDP port for the DHT and swarm, for a forwarded port (#25).

const test = require('node:test')
const assert = require('node:assert/strict')
const dgram = require('node:dgram')
const createTestnet = require('@hyperswarm/testnet')
const { createSeeder } = require('..')
const { SeederProcess } = require('../host/seeder-process')
const { tmpDirs, bareBuild } = require('./helpers')

// A UDP port free right now: bind 0, read it, let it go.
function freePort () {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4')
    s.bind(0, () => { const { port } = s.address(); s.close(() => resolve(port)) })
  })
}

test('#25: a fixed port', async (t) => {
  const testnet = await createTestnet(3)
  const dirs = tmpDirs()
  const open = []
  t.after(async () => {
    for (const close of open.reverse()) { try { await close() } catch {} }
    await testnet.destroy()
    dirs.clean()
  })

  await t.test('the seeder listens on the port it is given', async () => {
    const port = await freePort()
    const logs = []
    const s = await createSeeder({ dataDir: dirs.make(), bootstrap: testnet.bootstrap, port, log: (l) => logs.push(l) })
    open.push(() => s.close())
    assert.equal((await s.status()).udpPort, port)
    assert.ok(logs.includes('listening on UDP port ' + port))
  })

  await t.test('a port in use falls back to a free one and says so', async () => {
    const busy = dgram.createSocket('udp4')
    const port = await new Promise((resolve) => busy.bind(0, () => resolve(busy.address().port)))
    open.push(() => new Promise((resolve) => busy.close(resolve)))
    const logs = []
    const s = await createSeeder({ dataDir: dirs.make(), bootstrap: testnet.bootstrap, port, log: (l) => logs.push(l) })
    open.push(() => s.close())
    const got = (await s.status()).udpPort
    assert.notEqual(got, port)
    assert.ok(logs.includes('UDP port ' + port + ' is taken, using ' + got + ' instead'))
  })

  await t.test('without one, any free port', async () => {
    const s = await createSeeder({ dataDir: dirs.make(), bootstrap: testnet.bootstrap })
    open.push(() => s.close())
    assert.ok((await s.status()).udpPort > 0)
  })

  await t.test('the Bare seeder takes --port from the host', async () => {
    const { bare, bundle } = bareBuild()
    const port = await freePort()
    const p = new SeederProcess({ barePath: bare, bundlePath: bundle, dataDir: dirs.make(), bootstrap: testnet.bootstrap, dhtPort: port })
    open.push(() => p.stop())
    await p.start()
    assert.equal((await p.call('status')).udpPort, port)
  })

  await t.test('a bad port is refused', async () => {
    await assert.rejects(createSeeder({ dataDir: dirs.make(), bootstrap: testnet.bootstrap, port: 70000 }), /1 to 65535/)
  })
})
