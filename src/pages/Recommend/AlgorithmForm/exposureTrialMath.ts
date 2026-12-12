/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/** 组合数 C(n, k)；n≤15 时用递推乘法即可精确，避免溢出。 */
export function binomial(n: number, k: number): number {
  if (k < 0 || k > n || n < 0) return 0
  let result = 1
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i
  return Math.round(result)
}

export interface RandomExposureMetrics { N: number; k: number; p: number; combos: number }

/** 随机计算口径：本批实际抽取数 k、单批被抽中概率 P=k/N、组合数 C(N,k)。 */
export function randomExposureMetrics(n: number, s: number): RandomExposureMetrics {
  const N = Math.max(0, Math.floor(n))
  const k = Math.min(Math.max(0, Math.floor(s)), N)
  const p = N > 0 ? k / N : 0
  return { N, k, p, combos: binomial(N, k) }
}

export interface RoundRobinRow { request: number; shown: string[]; queueAfter: string[] }
export interface RoundRobinResult { rows: RoundRobinRow[]; exposure: { name: string; count: number }[]; maxDiff: number }

/** 轮询计算模拟：按加入顺序排成队列，每请求取队首 k=min(s,N) 家展示并整体移至队尾；返回逐次序列与累计曝光差。 */
export function simulateRoundRobin(n: number, s: number, requests: number): RoundRobinResult {
  const N = Math.max(0, Math.floor(n))
  const names = Array.from({ length: N }, (_, i) => String.fromCharCode(65 + (i % 26)))
  const k = Math.min(Math.max(0, Math.floor(s)), N)
  const rounds = Math.max(0, Math.floor(requests))
  let queue = [...names]
  const counts = new Map<string, number>(names.map(name => [name, 0]))
  const rows: RoundRobinRow[] = []
  for (let r = 0; r < rounds; r += 1) {
    const shown = k > 0 ? queue.slice(0, k) : []
    queue = k > 0 ? [...queue.slice(k), ...shown] : queue
    shown.forEach(name => counts.set(name, (counts.get(name) ?? 0) + 1))
    rows.push({ request: r + 1, shown, queueAfter: [...queue] })
  }
  const exposure = names.map(name => ({ name, count: counts.get(name) ?? 0 }))
  const values = exposure.map(item => item.count)
  const maxDiff = values.length ? Math.max(...values) - Math.min(...values) : 0
  return { rows, exposure, maxDiff }
}
