import { useEffect, useRef, useState } from 'react'
import { message, type FormInstance } from 'antd'
import { useTranslation } from 'react-i18next'
import { appTypeToBrand, brandToAppType, createAdAlgorithm, fetchAdAlgorithmDetail, updateAdAlgorithm, type AdAlgorithmRequest } from '@/api/adPromotion'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { AdBusinessType, StarTarget } from '@mftb/contracts/starAlgorithm'
import { attachTrafficProtocol, makeTrafficProtocol } from '@mftb/contracts/trafficAlgorithm'
import { isParamsObject, readTrafficParams, buildTrafficParams, TRAFFIC_DEFAULTS, TRAFFIC_FIELD_NAMES, type TrafficFormIssue } from './config'

interface Options {
  enabled: boolean
  algorithmId: string
  readOnly: boolean
  form: FormInstance
  /**
   * 业务线：groupBuy 时 handleSave 会把 schemaVersion/protocol/targetType/applicableBusinessTypes
   * 等协议键射进 params，后端 AdTrafficAlgorithmParams 才能拒绝跨业务/跨对象错配；
   * delivery 不写协议键，保持旧 v4 扁平行为。
   */
  businessType?: 'delivery' | 'groupBuy'
  /** 推广对象：与 businessType=groupBuy 配合写 targetType=1/2；外卖分支不写协议。 */
  targetType?: 'store' | 'product'
  onLoaded: (data: { updatedBy?: string; updatedAt?: string } | null) => void
  onSaved: () => void
}

/** 与其他算法分开管理加载与保存，避免一次投流调整改变其他业务分支。 */
export default function useTrafficAlgorithmForm({ enabled, algorithmId, readOnly, form, businessType, targetType, onLoaded, onSaved }: Options) {
  const { t } = useTranslation()
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(enabled && algorithmId ? 'loading' : 'ready')
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<TrafficFormIssue[]>([])
  const submitting = useRef(false)
  const originalParams = useRef<Record<string, unknown>>({})
  const mounted = useRef(true)
  // 回调 ref：调用方每次渲染可能传入新引用（如 inline arrow），
  // 用 ref 持有最新回调但稳定 effect 依赖，避免 effect 每次渲染重跑 →
  // form.resetFields() → Form.useWatch 触发重渲染 → 新回调 → effect 再跑 → 死循环。
  const onLoadedRef = useRef(onLoaded)
  onLoadedRef.current = onLoaded
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!enabled) return
    let active = true
    setErrors([])
    setLoadError('')
    onLoadedRef.current(null)
    originalParams.current = {}
    form.resetFields([...TRAFFIC_FIELD_NAMES, 'name', 'brand'])
    if (!algorithmId) {
      form.setFieldsValue(readTrafficParams({}))
      setLoadState('ready')
      return
    }
    setLoadState('loading')
    const fetchConfig = async () => {
      try {
        const id = Number(algorithmId)
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('算法编号无效')
        const detail = await fetchAdAlgorithmDetail(id)
        if (!active) return
        if (detail.algoType !== AlgorithmType.TRAFFIC_AD) throw new Error('当前记录不是投流算法，不能在此页面编辑')
        const raw: unknown = detail.params ? JSON.parse(detail.params) : {}
        const restored = readTrafficParams(raw)
        if (!isParamsObject(raw)) throw new Error('投流配置格式无效')
        // 商品投流资格硬准入：旧记录即使关过售罄过滤，也在编辑态恢复为强制开启；
        // 检查周期缺失时补现行默认 5 分钟，避免隐藏开关导致 productCheckInterval 不参与校验。
        if (targetType === 'product') {
          restored.soldOutFilterEnabled = true
          if (restored.productCheckInterval == null) restored.productCheckInterval = TRAFFIC_DEFAULTS.productCheckInterval
        }
        originalParams.current = raw
        form.setFieldsValue({ ...restored, name: detail.algoName, brand: brandToAppType(detail.brand) })
        onLoadedRef.current({ updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
        setLoadState('ready')
      } catch (error) {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : '投流配置加载失败，请重试')
        setLoadState('error')
      }
    }
    void fetchConfig()
    return () => { active = false }
    // onLoaded 通过 ref 持有，不放入依赖——调用方每次渲染传入新引用时不应重跑加载
  }, [enabled, algorithmId, form, reloadKey, targetType])

  const handleSave = async () => {
    if (!enabled || readOnly || loadState !== 'ready' || submitting.current) return
    // 同步锁覆盖异步校验阶段，按钮 loading 仅提供反馈，不替代后端幂等。
    submitting.current = true
    setSaving(true)
    setErrors([])
    try {
      await form.validateFields()
      const values = form.getFieldsValue(true)
      // 旧字段归档后再合并，避免顶层旧参数重新影响当前配置。
      // businessType=groupBuy 时，serializeTrafficParams 自动将外卖专属字段归一（四个开关/coldStartRegionScope/mealPeriod），
      // 面板已隐藏相关字段，但旧记录不丢写入保证向后兼容。
      let params = buildTrafficParams(values, originalParams.current, businessType, targetType)
      // 团购到店分支：在现有扁平参数上追加版本化协议键，后端才能拒绝跨业务/跨对象错配。
      // revision 从 originalParams 回取，新建时为 0；服务端 prepare 会自增，旧无协议行升级时同样从 0 起。
      if (businessType === 'groupBuy') {
        const existingRevision = typeof originalParams.current.revision === 'number' ? originalParams.current.revision : 0
        const protocol = {
          ...makeTrafficProtocol(targetType === 'product' ? StarTarget.PRODUCT : StarTarget.STORE, AdBusinessType.GROUP_BUY),
          revision: existingRevision,
        }
        params = attachTrafficProtocol(params, protocol)
      }
      const payload: AdAlgorithmRequest = {
        algoName: values.name,
        algoType: AlgorithmType.TRAFFIC_AD,
        brand: appTypeToBrand(values.brand),
        params,
      }
      if (algorithmId) await updateAdAlgorithm(Number(algorithmId), payload)
      else await createAdAlgorithm(payload)
      if (!mounted.current) return
      message.success(t(algorithmId ? 'recommend.algoUpdateSuccess' : 'recommend.algoAddSuccess'))
      onSavedRef.current()
    } catch (error) {
      if (!mounted.current) return
      const fieldErrors = form.getFieldsError().filter(field => field.errors.length > 0).map(field => ({
        name: String(field.name[0]), message: field.errors[0],
      }))
      if (fieldErrors.length > 0) setErrors(fieldErrors)
      // 算法 API 使用静默请求头，由此处统一提示一次。
      else message.error(error instanceof Error ? error.message : '保存失败，请检查配置并重试')
    } finally {
      submitting.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return {
    loadState, loadError, saving, errors, handleSave,
    retry: () => setReloadKey(key => key + 1),
    clearErrors: () => setErrors([]),
  }
}
