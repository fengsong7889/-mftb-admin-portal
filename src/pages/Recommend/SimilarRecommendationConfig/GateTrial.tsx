/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Button, Select, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import { Num, TrialModal, TrialTrigger } from '../TrafficAlgorithmConfig/trialCalc'
import { useDocTrialLabel } from '../AlgorithmForm/panelSlot'
import { collaborativeScores, computeSimilarity, matchOf } from '../TrafficAlgorithmConfig/trialCalcMath'
import { DocFormulaBlock, TrafficMath } from '../TrafficAlgorithmConfig/TrafficMath'
import type { HelpSection } from '@/components/HelpPopover'
import { ANCHOR_PRODUCT_TAGS, ANCHOR_TAGS, SAMPLE_MERCHANTS, SAMPLE_NEIGHBORS, SAMPLE_PAID_MERCHANTS, SAMPLE_PAID_PRODUCTS, USER_TAGS, type PrototypeValues } from './prototype'

const METRIC_OPTIONS = [{ value: 'cosine', label: '余弦相似度' }, { value: 'weightedJaccard', label: '加權 Jaccard' }]

/** 相似度代入式：余弦与加权 Jaccard 各自展示分子分母，便于逐项手算核对。 */
function similarityFormula(rows: ReturnType<typeof matchOf>['rows'], metric: string): string {
  const sim = computeSimilarity(rows, metric)
  return metric === 'weightedJaccard'
    ? `sim = Σmin ÷ Σmax = ${sim.sumMin} ÷ ${sim.sumMax} = ${sim.value.toFixed(4)}`
    : `sim = 點積 ÷ (√Σa² × √Σb²) = ${sim.dot} ÷ (${Math.sqrt(sim.sumA2).toFixed(4)} × ${Math.sqrt(sim.sumB2).toFixed(4)}) = ${sim.value.toFixed(4)}`
}

/** 商家相似度准入试算：左栏公式与口径，右栏参数代入与逐家判定结果。
 *  门槛只做准入过滤：未达标直接退出，不因名额不足而放宽；弹层内调整不写回表单。 */
export function MerchantGateTrial({ values, doc, sections }: { values: PrototypeValues; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const { t } = useTranslation()
  const label = useDocTrialLabel()
  const product = values.targetType === 2
  const samples = product ? SAMPLE_PAID_PRODUCTS : SAMPLE_PAID_MERCHANTS
  const anchorTags = product ? ANCHOR_PRODUCT_TAGS : ANCHOR_TAGS
  const [open, setOpen] = useState(false)
  const [threshold, setThreshold] = useState(values.threshold)
  const [merchantMinimum, setMerchantMinimum] = useState(values.merchantMinimum)
  const [metric, setMetric] = useState(values.metric)
  const reset = () => { setThreshold(values.threshold); setMerchantMinimum(values.merchantMinimum); setMetric(values.metric) }
  if (!open) {
    return <TrialTrigger aria={product ? t('recommend.similar.trial.productGateAria', { defaultValue: '商品相似度門檻試算' }) : t('recommend.similar.trial.merchantGateAria', { defaultValue: '商家相似度門檻試算' })} label={label}
      onClick={() => { reset(); setOpen(true) }} />
  }
  return <TrialModal open={open} onClose={() => setOpen(false)} title={product ? '商品相似度門檻試算 · 被點擊商品 × 候補商品' : '商家相似度門檻試算 · 被點擊商家 × 候補商家'} width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
    <div className="traffic-trial__grid">
      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">① 門檻判定公式</div>
          <TrafficMath latex={'\\mathrm{admit}\\iff \\mathrm{sim}>0\\;\\land\\;100\\times\\mathrm{sim}\\geq T'} />
          <p className="traffic-trial__note">T 為該來源的相似度門檻（%），不是標籤有效分門檻；等於門檻亦通過。</p>
          <p className="traffic-trial__note">比較對象固定為：被點擊商家 × 候補商家；兩側都使用商家標籤門檻。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">② 相似度公式（當前：{METRIC_OPTIONS.find(o => o.value === metric)?.label}）</div>
          <DocFormulaBlock specId={metric === 'weightedJaccard' ? 'jaccard' : 'cosine'} />
          <p className="traffic-trial__note">兩側獨立篩出有效標籤，統一標籤 ID 按並集對齊，缺失一側補 0；分母使用完整向量，不只保留共同標籤。零向量不產生相似候補。</p>
          <p className="traffic-trial__note">切換指標後門檻需重新校準，不能沿用另一指標的數值。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">③ 邊界</div>
          <p className="traffic-trial__note">未達標候補直接退出，不因名額不足而放寬；被點擊商家自身不作為推薦結果回插，跨位按商家 ID 去重。</p>
          <p className="traffic-trial__note">候選範圍固定為「僅投流商家」：自然商家與余量耗盡商家不進入候選池，本試算只列有效投流商家。</p>
          <p className="traffic-trial__note">樣例為匿名教學資料，不讀取真實消費者與商家資料、不產生曝光或扣量。</p>
        </div>
      </div>
      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">參數</div>
          <div className="traffic-trial__fields">
            <Num label={product ? '商品相似度門檻 T' : '商家相似度門檻 T'} value={threshold} min={1} max={100} unit="%" onChange={setThreshold} />
            <Num label={product ? '商品標籤門檻' : '商家標籤門檻'} value={merchantMinimum} min={1} max={1000} unit="分" onChange={setMerchantMinimum} />
            <label className="traffic-trial__field"><span>相似度算法</span>
              <Select size="small" aria-label="相似度算法" style={{ width: 150 }} value={metric} onChange={setMetric} options={METRIC_OPTIONS} />
            </label>
            <Button size="small" onClick={reset}>還原配置參數</Button>
          </div>
          <p className="traffic-trial__note">以上調整僅對本次試算有效，關閉不保存，也不修改算法正式配置。</p>
        </div>
        {samples.map(merchant => {
          const match = matchOf(anchorTags, merchant.tags, merchantMinimum, merchantMinimum)
          const sim = computeSimilarity(match.rows, metric).value
          const admit = sim > 0 && sim * 100 + 1e-10 >= threshold
          return <div className="traffic-trial__merchant" key={merchant.id}>
            <div className="traffic-trial__module-title">{merchant.name}</div>
            <div className="traffic-trial__row">
              <span>{product ? '被點擊商品' : '被點擊商家'}：{anchorTags.map(tag => `${tag.label}(${tag.score})`).join('、')}</span>
              <span>候補：{merchant.tags.map(tag => `${tag.label}(${tag.score})`).join('、')}</span>
            </div>
            <div className="traffic-trial__row">
              <span>對齊向量 a/b：{match.rows.map(row => `${row.label}(${row.a}/${row.b})`).join('、') || '無'}</span>
            </div>
            <div className="traffic-trial__formula">{similarityFormula(match.rows, metric)}</div>
            <div className="traffic-trial__result">
              <span>100 × {sim.toFixed(4)} = {(sim * 100).toFixed(2)}%</span>
              <Tag color={admit ? 'success' : 'error'}>{admit ? `≥ ${threshold}% → 達標` : sim <= 0 ? '零向量 → 不產生相似候補' : `< ${threshold}% → 未達門檻，退出`}</Tag>
            </div>
          </div>
        })}
      </div>
    </div>
  </TrialModal>
}

/** 用户协同准入试算：左栏找邻居与 CF 公式，右栏参数代入与邻居/CF 结果。
 *  CF 分不是相似度本身；无有效邻居时该路为空，不构造随机推荐。 */
export function UserGateTrial({ values, doc, sections }: { values: PrototypeValues; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const { t } = useTranslation()
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [userThreshold, setUserThreshold] = useState(values.userThreshold)
  const [userMinimum, setUserMinimum] = useState(values.userMinimum)
  const [metric, setMetric] = useState(values.metric)
  const reset = () => { setUserThreshold(values.userThreshold); setUserMinimum(values.userMinimum); setMetric(values.metric) }
  if (!open) {
    return <TrialTrigger aria={t('recommend.similar.trial.userGateAria', { defaultValue: '用戶協同門檻試算' })} label={label}
      onClick={() => { reset(); setOpen(true) }} />
  }
  const cf = collaborativeScores(USER_TAGS, SAMPLE_NEIGHBORS, { currentUserId: 'sample-self', userMinimum, metric, threshold: userThreshold })
  return <TrialModal open={open} onClose={() => setOpen(false)} title="用戶協同門檻試算 · 找鄰居與 CF 得分" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
    <div className="traffic-trial__grid">
      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">① 找鄰居（用戶 × 用戶相似度門檻）</div>
          <TrafficMath latex={'N(u)=\\bigl\\{\\,v \\;\\big|\\; \\mathrm{sim}(u,v)>0\\;\\land\\;100\\times\\mathrm{sim}(u,v)\\geq T_u\\,\\bigr\\}'} />
          <p className="traffic-trial__note">當前用戶與其他用戶各取達標標籤，按並集對齊補零算相似度；排除本人、零相似與未達門檻者，取前 20 位鄰居。</p>
          <p className="traffic-trial__note">兩側均使用用戶標籤門檻，與商家門檻互相獨立。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">② CF 得分公式</div>
          <DocFormulaBlock specId="cf" />
          <p className="traffic-trial__note">同一鄰居對同一商家只計一次支持；僅統計有效完成、未取消／未全額退款訂單。CF 分不是相似度本身。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">③ 邊界</div>
          <p className="traffic-trial__note">鄰居成交過的店只作行為輸入，能否作為輸出由召回口徑決定（當前固定為僅投流商家）；無有效鄰居時返回空候補，不構造隨機推薦。</p>
          <p className="traffic-trial__note">樣例為匿名教學資料，不讀取真實消費者資料、不產生曝光或扣量。</p>
        </div>
      </div>
      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">參數</div>
          <div className="traffic-trial__fields">
            <Num label="相似用戶門檻 T_u" value={userThreshold} min={1} max={100} unit="%" onChange={setUserThreshold} />
            <Num label="用戶標籤門檻" value={userMinimum} min={1} max={100} unit="分" onChange={setUserMinimum} />
            <label className="traffic-trial__field"><span>相似度算法</span>
              <Select size="small" aria-label="相似度算法" style={{ width: 150 }} value={metric} onChange={setMetric} options={METRIC_OPTIONS} />
            </label>
            <Button size="small" onClick={reset}>還原配置參數</Button>
          </div>
          <p className="traffic-trial__note">以上調整僅對本次試算有效，關閉不保存，也不修改算法正式配置。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">① 鄰居代入（當前用戶：{USER_TAGS.map(tag => `${tag.label}(${tag.score})`).join('、')}）</div>
          <div className="traffic-trial__rows">
            {SAMPLE_NEIGHBORS.map(neighbor => {
              const rows = matchOf(USER_TAGS, neighbor.tags, userMinimum, userMinimum).rows
              const sim = computeSimilarity(rows, metric).value
              const admitted = cf.neighbors.some(item => item.n.id === neighbor.id)
              return <div className="traffic-trial__row" key={neighbor.id}>
                <strong>{neighbor.id}</strong>
                <span>{neighbor.tags.map(tag => `${tag.label}(${tag.score})`).join('、')}</span>
                <span>{similarityFormula(rows, metric)}</span>
                <Tag color={admitted ? 'success' : 'error'}>{admitted ? `≥ ${userThreshold}% → 入選鄰居` : sim <= 0 ? '零相似 → 排除' : `< ${userThreshold}% → 未達門檻`}</Tag>
              </div>
            })}
            {cf.neighbors.length === 0 && <p className="traffic-trial__note">本輪無有效鄰居：協同路返回空候補，不構造隨機推薦。</p>}
          </div>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">② CF 代入與結果（分母 Σsim = {cf.denom.toFixed(4)}）</div>
          <div className="traffic-trial__rows">
            {cf.scores.map(score => <div className="traffic-trial__row" key={score.store}>
              <strong>{SAMPLE_MERCHANTS.find(merchant => merchant.id === score.store)?.name ?? score.store}</strong>
              <span>支持鄰居 {score.support} 人</span>
              <div className="traffic-trial__formula">CF = {(score.cf * cf.denom).toFixed(4)} ÷ {cf.denom.toFixed(4)} = {score.cf.toFixed(4)}</div>
              <div className="traffic-trial__result"><span>{(score.cf * 100).toFixed(2)}%</span></div>
            </div>)}
            {cf.scores.length === 0 && <p className="traffic-trial__note">無鄰居有效成交：協同路無候補。</p>}
          </div>
        </div>
      </div>
    </div>
  </TrialModal>
}
