/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState } from 'react'
import { message, type FormInstance } from 'antd'
import { useTranslation } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { appTypeToBrand, brandToAppType, createAdAlgorithm, fetchAdAlgorithmDetail, updateAdAlgorithm, type AdAlgorithmRequest } from '@/api/adPromotion'
import {
  StarTarget, STAR_INTERVAL, hasStarProtocol, isStarParams, makeStarStoreParams,
  type StarStoreParams,
} from '@mftb/contracts/starAlgorithm'
import { STORE_STAR_PREVIEW_DEFAULTS, type StoreStarPreviewValues } from './preview'

interface Options {
  algorithmId: string
  readOnly: boolean
  form: FormInstance<StoreStarPreviewValues>
  onLoaded: (data: { updatedBy?: string; updatedAt?: string } | null) => void
  onSaved: () => void
}

const booleanOf = (value: unknown): boolean => value === true

/**
 * 门店星星配置的真实读写：版本化 storeRules + revision 并发保护。
 * 存量扁平记录（无协议字段）兼容载入——按同名字段映射进表单，
 * 保存时整体 stash 进 legacyParams 完成升级，不丢 regions/merchants 等历史字段。
 * 业务线归属由 params.applicableBusinessTypes 声明，后端据此镜像遗留 channel 列，
 * 前端不再显式提交 channel。
 */
export default function useStarStoreForm({ algorithmId, readOnly, form, onLoaded, onSaved }: Options) {
  const { t } = useTranslation()
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(algorithmId ? 'loading' : 'ready')
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const revision = useRef(0)
  const legacyParams = useRef<Record<string, unknown> | undefined>(undefined)
  const submitting = useRef(false)
  const mounted = useRef(true)
  const onLoadedRef = useRef(onLoaded)
  onLoadedRef.current = onLoaded
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  // t 用 ref 持有：测试 mock 每次渲染重建 t，若放进 effect 依赖会触发无限重渲染。
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let active = true
    setLoadError('')
    onLoadedRef.current(null)
    revision.current = 0
    legacyParams.current = undefined
    form.resetFields()
    if (!algorithmId) {
      form.setFieldsValue(STORE_STAR_PREVIEW_DEFAULTS)
      setLoadState('ready')
      return
    }
    setLoadState('loading')
    const load = async () => {
      try {
        const id = Number(algorithmId)
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error(tRef.current('recommend.starProduct.invalidId'))
        const detail = await fetchAdAlgorithmDetail(id)
        if (!active) return
        if (detail.algoType !== AlgorithmType.INVINCIBLE_STAR) throw new Error(tRef.current('recommend.starProduct.wrongType'))
        const raw: unknown = detail.params ? JSON.parse(detail.params) : {}
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(tRef.current('recommend.starProduct.invalidParams'))
        if (hasStarProtocol(raw as Record<string, unknown>)) {
          if (!isStarParams(raw) || raw.targetType !== StarTarget.STORE) throw new Error(tRef.current('recommend.starProduct.invalidParams'))
          const params = raw as StarStoreParams
          revision.current = params.revision
          legacyParams.current = params.legacyParams
          form.setFieldsValue({
            name: detail.algoName,
            brand: brandToAppType(detail.brand),
            consistencyCheckInterval: params.storeRules.consistencyCheckInterval,
            statusOpen: true,
            statusRest: params.storeRules.statusRest,
            statusOverwhelmed: params.storeRules.statusOverwhelmed,
            statusClosed: params.storeRules.statusClosed,
            merchantExposureStrategy: 'random',
          })
        } else {
          // 扁平存量：同名字段映射；曝光策略旧值（如 roundRobin）由合同归一为 random，原值保留在 legacyParams。
          const flat = raw as Record<string, unknown>
          const interval = typeof flat.consistencyCheckInterval === 'number' && Number.isInteger(flat.consistencyCheckInterval)
            && flat.consistencyCheckInterval >= STAR_INTERVAL.min && flat.consistencyCheckInterval <= STAR_INTERVAL.max
            ? flat.consistencyCheckInterval : STORE_STAR_PREVIEW_DEFAULTS.consistencyCheckInterval
          legacyParams.current = flat
          form.setFieldsValue({
            name: detail.algoName,
            brand: brandToAppType(detail.brand),
            consistencyCheckInterval: interval,
            statusOpen: true,
            statusRest: booleanOf(flat.statusRest),
            statusOverwhelmed: booleanOf(flat.statusOverwhelmed),
            statusClosed: booleanOf(flat.statusClosed),
            merchantExposureStrategy: 'random',
          })
        }
        onLoadedRef.current({ updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
        setLoadState('ready')
      } catch (error) {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : tRef.current('recommend.starProduct.loadFailed'))
        setLoadState('error')
      }
    }
    void load()
    return () => { active = false }
  }, [algorithmId, form, reloadKey])

  const handleSave = async () => {
    if (readOnly || loadState !== 'ready' || submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
      const values = await form.validateFields()
      const params = makeStarStoreParams({
        consistencyCheckInterval: values.consistencyCheckInterval as number,
        merchantExposureStrategy: 'random',
        statusOpen: true,
        statusRest: values.statusRest,
        statusOverwhelmed: values.statusOverwhelmed,
        statusClosed: values.statusClosed,
      }, revision.current, legacyParams.current)
      const payload: AdAlgorithmRequest = {
        algoName: (values.name ?? '').trim(),
        algoType: AlgorithmType.INVINCIBLE_STAR,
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
      // 表单校验失败由 antd 标红，不重复弹 toast。
      if (form.getFieldsError().some(field => field.errors.length > 0)) return
      const code = (error as Error & { code?: number }).code
      if (code === 409) {
        // 并发冲突：禁止用旧 revision 覆盖，强制重新加载最新配置。
        setLoadError(t('recommend.starProduct.conflict'))
        setLoadState('error')
        message.error(t('recommend.starProduct.conflict'))
      } else {
        message.error(error instanceof Error ? error.message : t('recommend.saveFailed'))
      }
    } finally {
      submitting.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return {
    loadState, loadError, saving, handleSave,
    retry: () => setReloadKey(key => key + 1),
  }
}
