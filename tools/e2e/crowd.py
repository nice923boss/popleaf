"""Many phones open a work in the same moment. Measures how long they wait and what it costs the computer.

python crowd.py SCAN_API_URL [--phones 60] [--slow 0.5] [--mbps 4] [--edge] [--uplink 40] [--limit 60]
  --slow    share of phones on a slow line of --mbps megabits
  --uplink  shared line of the computer in megabits (0: no limit)
  --edge    every file is asked for once, as when Cloudflare keeps the copies
"""
import argparse, asyncio, os, random, statistics, sys, time
import aiohttp, psutil

CHUNK = 32 * 1024


class Line:
    """A line everybody shares: each piece waits for its turn on the wire."""
    def __init__(self, mbps):
        self.rate, self.free = mbps * 125_000, 0.0

    async def pass_(self, n):
        if not self.rate:
            return
        now = time.perf_counter()
        self.free = max(now, self.free) + n / self.rate
        await asyncio.sleep(max(0, self.free - now))


async def phone(session, base, files, line, own, ahead, stats):
    todo = random.sample(files, len(files))
    start = time.perf_counter()

    async def worker():
        while todo:
            f = todo.pop()
            for _ in range(80):
                try:
                    async with session.get(f"{base}/d/{f['hash']}.bin", headers={'x-ahead': '1'} if ahead else {}) as r:
                        if r.status == 503:
                            stats['busy'] += 1
                            await r.read()
                            await asyncio.sleep(int(r.headers.get('retry-after', 4)) * random.uniform(0.7, 1.6))
                            continue
                        r.raise_for_status()
                        got = 0
                        async for piece in r.content.iter_chunked(CHUNK):
                            got += len(piece)
                            await line.pass_(len(piece))
                            await own.pass_(len(piece))
                        assert got == f['size'], (got, f)
                        stats['bytes'] += got
                        break
                except aiohttp.ClientError as e:
                    stats['errors'].append(repr(e))
                    await asyncio.sleep(1)
            else:
                stats['errors'].append('gave up')

    await asyncio.gather(*(worker() for _ in range(3)))
    stats['done'].append(time.perf_counter() - start)


async def probe(session, base, slug_url, stats, stop):
    """Somebody else who opens the page meanwhile."""
    while not stop.is_set():
        t = time.perf_counter()
        async with session.get(slug_url) as r:
            await r.read()
        stats['page'].append((time.perf_counter() - t) * 1000)
        await asyncio.sleep(0.25)


def server(port):
    for c in psutil.net_connections('tcp'):
        if c.status == 'LISTEN' and c.laddr.port == port:
            return psutil.Process(c.pid)


async def main():
    p = argparse.ArgumentParser()
    p.add_argument('url'); p.add_argument('--phones', type=int, default=60)
    p.add_argument('--slow', type=float, default=0.5); p.add_argument('--mbps', type=float, default=4)
    p.add_argument('--uplink', type=float, default=0); p.add_argument('--edge', action='store_true')
    p.add_argument('--limit', type=float, default=75)
    a = p.parse_args()
    base = a.url.split('/api/')[0]
    stats = {'busy': 0, 'bytes': 0, 'errors': [], 'done': [], 'page': []}
    line, stop = Line(a.uplink), asyncio.Event()
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=0), timeout=aiohttp.ClientTimeout(total=None)) as s:
        async with s.get(a.url) as r:
            answer = await r.json()
        works = answer.get('works') or [answer]
        files = [f for w in works for f in w['files']]
        size = sum(f['size'] for f in files)
        me = server(int(base.rsplit(':', 1)[1]))
        cpu0, t0, top = sum(me.cpu_times()[:2]), time.perf_counter(), 0
        watcher = asyncio.create_task(probe(s, base, a.url, stats, stop))
        n = 1 if a.edge else a.phones
        crowd = [asyncio.create_task(phone(s, base, files, line, Line(a.mbps if i < n * a.slow else 0), True, stats)) for i in range(n)]
        while any(not c.done() for c in crowd) and time.perf_counter() - t0 < a.limit:
            top = max(top, me.memory_info().rss)
            await asyncio.sleep(0.2)
        left = sum(not c.done() for c in crowd)
        for c in crowd: c.cancel()
        await asyncio.gather(*crowd, return_exceptions=True)
        stop.set(); await watcher
        took = time.perf_counter() - t0
        cpu = (sum(me.cpu_times()[:2]) - cpu0) / took * 100
    d, g = sorted(stats['done']), sorted(stats['page'])
    q = lambda v, k: v[min(len(v) - 1, int(len(v) * k))] if v else float('nan')
    print(f"{n} phones x {size/1e6:.1f} MB: sent {stats['bytes']/1e6:.0f} MB in {took:.1f}s, unfinished {left}, errors {len(stats['errors'])} {stats['errors'][:2]}")
    print(f"  ready after: first {q(d,0):.1f}s  half {q(d,.5):.1f}s  90% {q(d,.9):.1f}s  last {q(d,1):.1f}s; told to wait {stats['busy']} times")
    print(f"  page meanwhile: median {statistics.median(g):.0f} ms, 95% {q(g,.95):.0f} ms; server CPU {cpu:.0f}% of one core, memory {top/1e6:.0f} MB")

asyncio.run(main())
