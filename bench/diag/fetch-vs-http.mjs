import http from 'node:http'
const agent = new http.Agent({ keepAlive: true, maxSockets: 4 })
const get = (url) => new Promise((resolve, reject) => {
  http.get(url, { agent }, (res) => { let n = 0; res.on('data', (c) => (n += c.length)); res.on('end', () => resolve(n)) }).on('error', reject)
})
const url = 'http://localhost:3200/api/test'
const time = async (fn, n = 40) => { const t = []; for (let i = 0; i < n; i++) { const s = performance.now(); await fn(); t.push(performance.now() - s) } t.sort((a, b) => a - b); return { p50: t[n >> 1].toFixed(2), p95: t[Math.floor(n * 0.95)].toFixed(2) } }
await get(url); await fetch(url)
console.log('fetch localhost      ', await time(async () => (await fetch(url)).text()))
console.log('fetch 127.0.0.1      ', await time(async () => (await fetch(url.replace('localhost', '127.0.0.1'))).text()))
console.log('node:http keep-alive ', await time(() => get(url)))
console.log('node:http 127.0.0.1  ', await time(() => get(url.replace('localhost', '127.0.0.1'))))
