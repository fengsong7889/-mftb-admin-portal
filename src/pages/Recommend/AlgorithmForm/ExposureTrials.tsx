/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import { Num, TrialModal, TrialTrigger } from '../TrafficAlgorithmConfig/trialCalc'
import { RandomExposureFormulaPart, RandomExposureNotesPart, RoundRobinFormulaPart, RoundRobinNotesPart } from './FormulaExamples'
import { randomExposureMetrics, simulateRoundRobin } from './exposureTrialMath'

/** 合并入口外壳：单一「算法口径与试算」按钮 → 双栏弹窗（左=公式与口径，右=参数代入验算）。
 *  只读教学与可交互试算不再分列两个按钮；两者均不写表单、不触发曝光或扣量。 */
function DocTrialShell({ title, formula, children }: { title: string; formula: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { t } = useTranslation()
  const label = t('recommend:docTrialButton', { defaultValue: '算法口徑與試算' })
  return (
    <>
      <TrialTrigger aria={`${label}：${title}`} label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title={`${title} · ${label}`} width="min(1160px, calc(100vw - 48px))">
        <div className="doc-trial__grid">
          <div className="doc-trial__col">
            <div className="doc-trial__module">
              <div className="doc-trial__module-title">公式與口徑</div>
              <div className="algorithm-formula-examples__body">{formula}</div>
            </div>
          </div>
          <div className="doc-trial__col">{children}</div>
        </div>
      </TrialModal>
    </>
  )
}

/** 随机计算（无敌星星·商家曝光策略）合并入口：左栏沿用教学公式内容，右栏输入 N、s 即时看 k、P、组合数。 */
export function RandomExposureTrial() {
  const { t } = useTranslation()
  const [n, setN] = useState(5)
  const [s, setS] = useState(2)
  const { k, p, combos } = randomExposureMetrics(n, s)
  return (
    <DocTrialShell title={t('recommend:randomCalc')} formula={<RandomExposureFormulaPart />}>
      <div className="doc-trial__module">
        <div className="doc-trial__module-title">配置輸入</div>
        <div className="doc-trial__fields">
          <Num label="合格候選商家數 N" value={n} onChange={setN} min={0} max={15} unit="家" />
          <Num label="可用坑位數 s" value={s} onChange={setS} min={0} max={15} unit="個" />
        </div>
      </div>
      <div className="doc-trial__module">
        <div className="doc-trial__module-title">代入計算與結果</div>
        <div className="doc-trial__formula">k = min(s, N) = min({s}, {n}) = {k}</div>
        <div className="doc-trial__formula">P = k ÷ N = {n > 0 ? `${k} ÷ ${n} = ${(p * 100).toFixed(1)}%` : 'N = 0：無合格候選，不抽樣'}</div>
        <div className="doc-trial__formula">組合數 C(N, k) = C({n}, {k}) = {combos.toLocaleString()}</div>
        <div className="doc-trial__result">
          <span>等概率、無放回抽樣</span>
          <Tag color="processing">不保證短期均勻</Tag>
        </div>
      </div>
      <div className="algorithm-formula-examples__body"><RandomExposureNotesPart /></div>
    </DocTrialShell>
  )
}

/** 轮询计算（盘活复苏·商家曝光策略）合并入口：左栏沿用轮播公式，右栏输入 N、s、请求轮数模拟轮播并校验机会均等。 */
export function RoundRobinTrial() {
  const { t } = useTranslation()
  const [n, setN] = useState(5)
  const [s, setS] = useState(2)
  const [r, setR] = useState(4)
  const { rows, exposure, maxDiff } = simulateRoundRobin(n, s, r)
  return (
    <DocTrialShell title={t('recommend:roundRobinCalc')} formula={<RoundRobinFormulaPart />}>
      <div className="doc-trial__module">
        <div className="doc-trial__module-title">配置輸入</div>
        <div className="doc-trial__fields">
          <Num label="區域廣告商家數 N" value={n} onChange={setN} min={1} max={12} unit="家" />
          <Num label="每次坑位數 s" value={s} onChange={setS} min={1} max={12} unit="個" />
          <Num label="請求輪數 r" value={r} onChange={setR} min={1} max={10} unit="次" />
        </div>
      </div>
      <div className="doc-trial__module">
        <div className="doc-trial__module-title">輪播模擬</div>
        <div className="algorithm-formula-examples__table-wrap">
          <table>
            <thead><tr><th>請求</th><th>展示</th><th>輪播後隊列</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.request}>
                  <th>{row.request}</th>
                  <td>{row.shown.length ? row.shown.join('、') : '—'}</td>
                  <td>{row.queueAfter.join(' ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="doc-trial__module">
        <div className="doc-trial__module-title">累計曝光與結果</div>
        <div className="doc-trial__result">
          {exposure.map(item => <span key={item.name}>{item.name}：{item.count} 次</span>)}
        </div>
        <div className="doc-trial__formula">最大 − 最小 = {maxDiff}</div>
        <div className="doc-trial__result">
          <span>確定性順序輪播</span>
          <Tag color={maxDiff <= 1 ? 'success' : 'default'}>{maxDiff <= 1 ? '機會均等（差 ≤ 1）' : `差 = ${maxDiff}`}</Tag>
        </div>
      </div>
      <div className="algorithm-formula-examples__body"><RoundRobinNotesPart /></div>
    </DocTrialShell>
  )
}
