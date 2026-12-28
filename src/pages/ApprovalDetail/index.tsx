import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Tag, Input, Modal, Table, Image, message } from 'antd'
import {
  UndoOutlined,
  SendOutlined,
  ExclamationCircleOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  EyeOutlined,
  FileTextOutlined,
  AccountBookOutlined,
  DollarOutlined,
  ShopOutlined,
  CreditCardOutlined,
  LogoutOutlined,
  LoginOutlined,
  SwapOutlined,
  CloseCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  GiftOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons'
import DetailPageHeader from '@/components/DetailPageHeader'
import { translateMenuName } from '@/i18n/menuNameEn'
import BrandTag from '@/components/BrandTag'
import './ApprovalDetail.css'
import {
  approveCurrentNode,
  rejectCurrentNode,
  getApprovalRecordByFlowNo,
  updateApprovalRecord,
  deleteApprovalRecord,
  hasNodeApprovalRole,
  getRequiredApprovalRole,
  APPROVAL_NODE_LABELS,
  APPROVAL_ROLE_CODES,
} from '@/utils/approvalStore'
import {
  fetchFinApprovalDetail,
  approveFinApproval,
  rejectFinApproval,
  cancelFinApproval,
} from '@/api/finance'
import type { FinApproval } from '@/api/finance'
import { fetchOaRequestDetail, approveOaRequest, rejectOaRequest, cancelOaRequest, submitDraftOaRequest, type OaRequestVO } from '@/api/oaRequest'
import { fetchCategoryList } from '@/api/eam'
import AiApprovalActionPanel from './AiApprovalActionPanel'
import SystemAccessApprovalPanel from './SystemAccessApprovalPanel'
import { getDurationLabel, getScenarioLabel } from '@/constants/systemAccess'
import {
  fetchSystemAccessRequestByFlow, fetchSystemAccessGrantOptions,
  type SystemAccessRequestVO, type SystemAccessGrantOption, type SystemAccessAttachment,
} from '@/api/systemAccessRequest'
import {
  type AiGrantDraft,
  emptyGrantDraft,
  validateGrantDraft,
  buildApprovePayload,
} from './aiGrantDraft'
import { fetchModels } from '@/api/aiModel'
import { useTranslation } from 'react-i18next'
import type { EmployeeItem } from '@/api/employee'
import type { DepartmentItem } from '@/api/department'
import type { RoleItem } from '@/api/role'
import { mockDetails, toDetailData, buildAiAccessTimeline, str } from './approvalDetailUtils'
import type { ApprovalTimelineItem, ApprovalDetailData } from './approvalDetailUtils'

/** AI 申請詳情（從 biz_oa_request.formData 解析） */
interface AiRequestDetail {
  id: number
  applicantName: string
  applicantId: number
  requestType: string
  requestedModels: number[]
  usageDescription: string
  usageScenarios: string[]
  usageFrequency: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  approveRemark: string
  createdAt: string
  approvedModelConfigs?: Array<{
    modelId: number
    visionSupport: number
    functionCalling: number
    jsonMode: number
    streaming: number
    thinkingMode: number
    effectiveType: string
    expireAt: string | null
  }>
  approvedQuotaValue?: number | null
  approvedQuotaType?: string
  approvedQuotaPeriod?: string
  quotaEffectiveType?: string
  quotaExpireAt?: string
  approverName?: string
  approvedAt?: string
}

/** 標題映射（i18n key，value 為英文枚舉碼） */
const typeTitleMapKeys: Record<string, string> = {
  recharge: 'approvalDetail.typeTitleRecharge',
  deduct: 'approvalDetail.typeTitleDeduct',
  transfer: 'approvalDetail.typeTitleTransfer',
  merge: 'approvalDetail.typeTitleMerge',
  gift: 'approvalDetail.typeTitleGift',
  ai_access: 'approvalDetail.typeTitleAiAccess',
  oa_purchase: 'approvalDetail.typeTitlePurchase',
  // 系統權限申請（門戶「我要申請」發起）：漏登記會讓頁頭與頁簽都回到充值標題
  system_access: 'approvalDetail.typeTitleSystemAccess',
  rdm_intake: 'approvalDetail.typeTitleRdmIntake',
  rdm_change: 'approvalDetail.typeTitleRdmChange',
}

/**
 * 固定三級節點 → 審批角色編碼（與後端 FinApprovalServiceImpl 的 ROLE_BIZ/OPS/FIN 同口徑）。
 * <p>僅在流程未配置動態節點時使用：那時審批人列是空的，只能靠角色碼判斷按鈕要不要亮。
 */
const NODE_ROLE_CODE: Record<string, string> = {
  business: APPROVAL_ROLE_CODES.BIZ,
  operation: APPROVAL_ROLE_CODES.OPS,
  finance: APPROVAL_ROLE_CODES.FIN,
}

/**
 * 走 OA 统一引擎（biz_oa_request）的流程类型。
 * <p>这些类型不在 biz_fin_approval 里：一旦落到财务分支，页面会降级成充值 mock，
 * 审批人既看不到内容也没有同意/驳回入口（RDM 需求准入/变更单实测如此）。
 */
const OA_ENGINE_TYPES: string[] = ['oa_purchase', 'rdm_intake', 'rdm_change', 'system_access']
const isOaEngineType = (t?: string) => !!t && OA_ENGINE_TYPES.includes(t)
const isRdmFlowType = (t?: string) => t === 'rdm_intake' || t === 'rdm_change'
/** 系統權限申請：审批人在本页直接指定授权角色，通过即绑定 */
const isSystemAccessType = (t?: string) => t === 'system_access'

/** 流程狀態映射（i18n key，value 為英文枚舉碼） */
const flowStatusLabelMapKeys: Record<string, string> = {
  draft: 'approvalCenter.flowDraft',
  pending: 'approvalCenter.flowPending', approved: 'approvalCenter.flowApproved',
  rejected: 'approvalCenter.flowRejected', cancelled: 'approvalCenter.flowCancelled',
}
/** 流程狀態標籤顏色（與審批中心列表保持一致：草稿橙/審核中藍/通過綠/駁回紅/撤銷灰） */
const flowStatusColorMap: Record<string, string> = {
  draft: 'warning', pending: 'processing', approved: 'success', rejected: 'error', cancelled: 'default',
}
/** 支付方式映射（i18n key，value 為英文枚舉碼） */
const payMethodLabelMapKeys: Record<string, string> = {
  corporate: 'approvalDetail.payMethodCorporate',
  mixed: 'approvalDetail.payMethodMixed',
  revenue: 'approvalDetail.payMethodRevenue',
}
/** 廣告類型映射（i18n key，value 為廣告類型枚舉碼；ka 為 popular_merchant 的歷史碼，僅供存量數據兜底） */
const giftAdTypeLabelMapKeys: Record<string, string> = {
  new_store: 'approvalDetail.giftAdTypeNewStore',
  revival: 'approvalDetail.giftAdTypeRevival',
  exclusive: 'approvalDetail.giftAdTypeExclusive',
  gold: 'approvalDetail.giftAdTypeGold',
  popular_merchant: 'approvalDetail.giftAdTypePopularMerchant',
  ka: 'approvalDetail.giftAdTypePopularMerchant',
  golden_signboard: 'approvalDetail.giftAdTypeGoldenSignboard',
  traffic_ad: 'approvalDetail.giftAdTypeTrafficAd',
}
/** 扣款方式映射（i18n key，value 為英文枚舉碼） */
const deductMethodLabelMapKeys: Record<string, string> = {
  account: 'approvalDetail.deductMethodAccount',
  consume: 'approvalDetail.deductMethodConsume',
  batch: 'approvalDetail.deductMethodBatch',
}
/** 審批時間軸節點映射（i18n key，value 為英文枚舉碼） */
const timelineNodeMapKeys: Record<string, string> = {
  finance: 'approvalDetail.nodeFinance',
  operation: 'approvalDetail.nodeOperation',
  business: 'approvalDetail.nodeBusiness',
  created: 'approvalDetail.nodeCreated',
}

export default function ApprovalDetail() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const urlType = searchParams.get('type') || 'recharge'
  const flowNo = searchParams.get('flowNo') || ''
  /** 審批中心合併的後端 AI 申請攜帶 requestId（跨設備：本地無記錄，後端為唯一權威）；
   *  同時兼容「我的申請」頁跳轉使用的 id 参數（雙参數同值，避免修改調用方） */
  const urlRequestId = Number(searchParams.get('requestId') || searchParams.get('id')) || 0
  /** 僅有 flowNo 時的降級：AI000009 → 9，用於拉取後端詳情補齊申請人等信息 */
  const aiIdFromFlowNo = /^AI\d+$/.test(flowNo) ? Number(flowNo.slice(2)) || 0 : 0
  const aiRequestId = urlRequestId || aiIdFromFlowNo || undefined

  /* ====== 參考數據（員工、部門、角色）用於解析審批人 ====== */
  const employeesRef = useRef<EmployeeItem[]>([])
  const departmentsRef = useRef<DepartmentItem[]>([])
  const rolesRef = useRef<RoleItem[]>([])
  const [refReady, setRefReady] = useState(false)
  /** 参数键→中文标签映射（从分类参数模板构建） */
  const [paramLabelMap, setParamLabelMap] = useState<Record<string, string>>({})

  useEffect(() => {
    Promise.all([
      import('@/api/employee').then(m => m.fetchEmployees({ page: 1, size: 200, employmentStatus: 'active' })).catch(() => ({ records: [], total: 0 })),
      import('@/api/department').then(m => m.fetchDepartments()).catch(() => []),
      import('@/api/role').then(m => m.fetchRoles()).catch(() => []),
    ]).then(([empRes, depts, roles]) => {
      employeesRef.current = (empRes as { records: EmployeeItem[] }).records || []
      departmentsRef.current = (depts as DepartmentItem[]) || []
      rolesRef.current = (roles as RoleItem[]) || []
      setRefReady(true)
    })
    // 拉取分类参数模板，构建 paramKey→label 映射
    fetchCategoryList()
      .then((list) => {
        const map: Record<string, string> = {}
        list.forEach((c) => (c.paramTemplate || []).forEach((f) => { map[f.key] = f.label }))
        setParamLabelMap(map)
      })
      .catch(() => { /* 参数模板仅用于展示，失败不阻塞 */ })
  }, [])

  /** 後端不可用時的降級詳情：本地審批記錄優先，其次靜態演示數據 */
  const fallbackDetail = useCallback((): ApprovalDetailData => {
    const local = getApprovalRecordByFlowNo(flowNo)
    // AI 申請：使用流程配置構建時間軸
    if (urlType === 'ai_access' || (local && local.approvalType === 'ai_access')) {
      const aiLocal = local || undefined
      const localExtra = (aiLocal?.extra || {}) as Record<string, unknown>
      const localRequested = Array.isArray(localExtra.requestedModels)
        ? (localExtra.requestedModels as number[])
        : []
      const localScenarios = Array.isArray(localExtra.usageScenarios)
        ? (localExtra.usageScenarios as string[])
        : []
      const usageDesc = str(localExtra.usageDescription)
      return {
        approvalType: 'ai_access',
        applicant: aiLocal?.applicant || '--',
        applyDate: aiLocal?.applyTime || '',
        flowNo,
        flowStatus: aiLocal?.flowStatus || 'pending',
        brand: '--',
        department: str(localExtra.department) || undefined,
        position: str(localExtra.position) || undefined,
        company: str(localExtra.company) || undefined,
        aiRequestType: str(localExtra.requestType),
        aiApplyReason: usageDesc || undefined,
        aiRequestedModels: localRequested,
        aiUsageDescription: usageDesc || undefined,
        aiUsageScenarios: localScenarios.length > 0 ? localScenarios : undefined,
        aiUsageFrequency: str(localExtra.usageFrequency) || undefined,
        notes: usageDesc || undefined,
        aiRequestId,
        timeline: buildAiAccessTimeline(aiLocal || null, refReady ? employeesRef.current : undefined, refReady ? departmentsRef.current : undefined, refReady ? rolesRef.current : undefined),
        hasRevoke: (aiLocal?.flowStatus || 'pending') === 'pending',
      }
    }
    // 採購申請：從本地記錄構建詳情，避免降级到充值 mock 數據
    if (urlType === 'oa_purchase' || (local && local.approvalType === 'oa_purchase')) {
      const purchaseLocal = local || undefined
      const purchaseExtra = (purchaseLocal?.extra || {}) as Record<string, unknown>
      const purchaseItems = Array.isArray(purchaseExtra.items)
        ? (purchaseExtra.items as Array<{ modelName: string; qty: number; remark?: string; categoryName?: string; brandName?: string; params?: Record<string, string> }>)
        : []
      return {
        approvalType: 'oa_purchase' as const,
        applicant: purchaseLocal?.applicant || '--',
        applyDate: purchaseLocal?.applyTime || '',
        flowNo,
        flowStatus: purchaseLocal?.flowStatus || 'draft',
        brand: purchaseExtra.brand != null ? String(purchaseExtra.brand as number | string) : '--',
        notes: (purchaseExtra.reason as string) || '',
        applyDepartment: (purchaseExtra.department as string) || undefined,
        department: (purchaseExtra.serviceDepartment as string) || undefined,
        position: (purchaseExtra.position as string) || undefined,
        company: (purchaseExtra.company as string) || undefined,
        purchaseItems,
        hasRevoke: (purchaseLocal?.flowStatus || 'draft') === 'pending',
        timeline: [
          { node: 'created', time: purchaseLocal?.applyTime || '', approver: purchaseLocal?.applicant || '--', status: 'submitted' as const, comment: '' },
        ],
      }
    }
    if (local) return toDetailData(local as unknown as FinApproval, t)
    // 後端 AI 申請（跨設備）：URL 攜帶 requestId，詳情數據由後端接口拉取補齊
    if (urlType === 'ai_access' && aiRequestId) {
      return {
        approvalType: 'ai_access',
        applicant: '--',
        applyDate: '',
        flowNo,
        flowStatus: 'pending',
        brand: '--',
        timeline: buildAiAccessTimeline(null, refReady ? employeesRef.current : undefined, refReady ? departmentsRef.current : undefined, refReady ? rolesRef.current : undefined),
        hasRevoke: true,
        aiRequestId,
      }
    }
    return mockDetails[flowNo] || mockDetails[urlType] || mockDetails['CZ202601160000']
  }, [flowNo, urlType, aiRequestId, t, refReady])

  const [data, setData] = useState<ApprovalDetailData>(fallbackDetail)
  const [submitting, setSubmitting] = useState(false)
  const [approvalComment, setApprovalComment] = useState('')
  const [showRevokeModal, setShowRevokeModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  /** 查看節點全部審批人彈窗（多人審批時時間軸僅展示前 3 人） */
  const [viewApprovers, setViewApprovers] = useState<{ nodeName: string; approvers: NonNullable<ApprovalTimelineItem['approvers']> } | null>(null)

  /* ---- AI 申請：審批操作區狀態 ---- */
  /** 後端申請詳情（憑證、審批結果、跨設備狀態同步） */
  const [aiRequest, setAiRequest] = useState<AiRequestDetail | null>(null)
  /** 授權草稿：第二節點優先讀取第一節點保存的 draftGrant */
  const [grantDraft, setGrantDraft] = useState<AiGrantDraft | null>(null)

  /* ---- 系統權限申請：申请内容 + 审批人授权配置 ---- */
  /** 申请单详情（系统/勾选菜单/说明/凭证/兑现结果），取专用接口而不是 form_data（凭证不在里面） */
  const [saRequest, setSaRequest] = useState<SystemAccessRequestVO | null>(null)
  /** 授权角色候选（只含已持该系统准入的启用角色）；后端 403 时置 denied，面板改成「仅审批人可配」提示 */
  const [saGrantOptions, setSaGrantOptions] = useState<SystemAccessGrantOption[]>([])
  const [saGrantDenied, setSaGrantDenied] = useState(false)
  /** 审批人选定的授权角色 ID */
  const [saGrantRoleId, setSaGrantRoleId] = useState<number | null>(null)
  /** PDF 凭证预览（图片走 antd Image 自带预览；PDF 用弹框 iframe，因为浏览器禁止顶层打开 data: URL） */
  const [saPreview, setSaPreview] = useState<SystemAccessAttachment | null>(null)
  /** 後端 biz_fin_approval 確實存在本流程（詳情載入成功）；決定贈送走後端審批還是本地降級記錄 */
  const [backendFlowLoaded, setBackendFlowLoaded] = useState(false)

  /**
   * 審批類型判定：URL 明说是 OA 引擎類（採購/RDM 准入/變更/AI 申請）時以 URL 為準。
   * <p>原先写 `data.approvalType || urlType`，而初始 data 来自 fallback/mock，
   * 它的 approvalType 是 'recharge' —— RDM 变更单会被反向判成充值单，
   * 详情填假数据不说，通过/驳回还会打到财务接口（深度测试实测：审批流程不存在）。
   */
  const type = (urlType && (isOaEngineType(urlType) || urlType === 'ai_access'))
    ? urlType
    : (data.approvalType || urlType)
  /**
   * 贈送流程是否仍只是提交人瀏覽器裡的本地記錄（歷史降級產物）。
   * <p>新鏈路的贈送流程存在 biz_fin_approval，必須走財務審批接口；
   * 否則「通過」只改提交人自己的 localStorage，額度永遠不會入賬。
   */
  const isLocalGiftFlow = type === 'gift' && !backendFlowLoaded
  /** 僅審批中的流程可通過/駁回 */
  const isPending = data.flowStatus === 'pending'
  /** 是否已有審批人通過（有則不允許撤銷） */
  const hasApprovedNode = data.timeline?.some((n) => n.status === 'approved') ?? false
  /** 當前登錄人是否為當前待審節點的審批人（或管理員），僅審批人可見通過/駁回按鈕 */
  const isCurrentApprover = useMemo(() => {
    try {
      const info = JSON.parse(localStorage.getItem('user_info') || '{}')
      if (info.role === 'admin') return true
      const signature = info.name && info.empId ? `${info.name}(${info.empId})` : (info.name || '')
      const pending = data.timeline?.find((n) => n.status === 'pending')
      if (!pending) return false
      // 優先用節點審批人快照匹配（動態節點解析出的 姓名(工號)）
      if (signature && (pending.approver || '').includes(signature)) return true
      // 回落 FIN_* 角色碼：後端 requireNodeRole 同樣放行持角色的審批人，
      // 只認快照會讓「靠角色審批」的舊流程按鈕永遠不亮（後端其實能批）
      const roleCode = NODE_ROLE_CODE[pending.node]
      if (!roleCode) return false
      const roleCodes: string[] = info.functionRoleCodes || []
      return roleCodes.includes(roleCode)
    } catch { return false }
  }, [data.timeline])

  /** 當前登錄人是否為申請人（或管理員），用於判斷是否可撤銷 */
  const isApplicant = useMemo(() => {
    try {
      const info = JSON.parse(localStorage.getItem('user_info') || '{}')
      if (info.role === 'admin') return true
      const signature = info.name && info.empId ? `${info.name}(${info.empId})` : (info.name || '')
      if (!signature) return false
      return (data.applicant || '').includes(signature)
    } catch { return false }
  }, [data.applicant])

  /**
   * 是否可撤銷：流程審批中 + 無已通過節點 + 當前用戶為申請人或管理員。
   * <p>不要再在这里叠菜单编辑权判定：OA 引擎类流程的 cancel 已改为
   * 「只校资源归属」（服务端校验申请人本人/超管 + pending + 无已通过节点），
   * 前端多加一条就会把「申请人撤自己的单」重新挡回去（历史上就这样：
   * 门户申请人只有 oa-requests:view，按钮亮了也是 403）。
   * 列表页「我發起的」同样只按流程状态判定是否显示撤銷，两处口径保持一致。
   */
  const canRevoke = isPending && !hasApprovedNode && isApplicant

  /** 記錄已從後端成功載入詳情的 oa_purchase 流程號：防止 fallbackDetail（依賴異步 refReady）
   *  身份變化觸發下方 effect 重跑時，用 draft 空數據覆蓋後端已載入的正確數據（刷新後詳情空白、無法審批）。 */
  const oaLoadedFlowNoRef = useRef<string | null>(null)

  /** 加載審批詳情（AI 申請不走 biz_fin_approval，直接取本地記錄 + 後續 effect 拉後端 AI 詳情） */
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!flowNo) return
      // AI 申請存在於 biz_oa_request 表，不在 biz_fin_approval 中，跳過財務審批查詢避免「審批流程不存在」報錯
      // 採購申請同樣不在 biz_fin_approval 中，跳過避免降级到充值 mock 數據
      if (type === 'ai_access' || isOaEngineType(type)) {
        // oa_purchase 完整详情由后续 effect 從後端拉取；後端數據已載入则不再用 fallback 覆蓋，
        // 避免 refReady 異步就緒後本 effect 重跑把 draft 空數據蓋回（刷新後詳情空白、無法審批）。
        if (isOaEngineType(type) && oaLoadedFlowNoRef.current === flowNo) return
        if (!cancelled) setData(fallbackDetail())
        return
      }
      try {
        const record = await fetchFinApprovalDetail(flowNo).catch(() => null)
        if (record && !cancelled) setBackendFlowLoaded(true)
        if (!cancelled) setData(record ? toDetailData(record, t) : fallbackDetail())
      } catch {
        // 流程不存在等業務錯誤：保留降級展示
        if (!cancelled) setData(fallbackDetail())
      }
    }
    void load()
    return () => { cancelled = true }
    // type 在初次渲染後即穩定，不需加入依賴
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowNo, fallbackDetail, t])

  /**
   * AI 申請：拉取後端申請詳情（憑證 + 審批結果）。
   * 使用 OA 統一接口（biz_oa_request）查詢 AI 申請詳情。
   */
  useEffect(() => {
    if (type !== 'ai_access' || !flowNo) return
    // 本地草稿（未提交到後端）：跳過後端查詢，避免「流程不存在」報錯
    const localRecord = getApprovalRecordByFlowNo(flowNo)
    if (localRecord && localRecord.flowStatus === 'draft') return
    let cancelled = false
    // 優先使用 OA 統一接口按 flowNo 查詢
    fetchOaRequestDetail(flowNo)
      .then((oaVo) => {
        if (cancelled) return
        // 從 formData 中提取 AI 申請字段（兼容 camelCase 與 snake_case）
        const fd = oaVo.formData || {}
        const applicantText = oaVo.applicant || '--'
        setAiRequest({
          id: oaVo.id,
          applicantName: oaVo.applicant,
          applicantId: 0,
          requestType: (fd.requestType || fd.request_type || '') as string,
          requestedModels: (fd.approvedModels || fd.approved_models || fd.requestedModels || fd.requested_models || []) as number[],
          usageDescription: (fd.usageDescription || fd.usage_description || '') as string,
          usageScenarios: (fd.usageScenarios || fd.usage_scenarios || []) as string[],
          usageFrequency: (fd.usageFrequency || fd.usage_frequency || '') as string,
          status: oaVo.flowStatus as 'pending' | 'approved' | 'rejected' | 'cancelled',
          approveRemark: oaVo.rejectReason || '',
          createdAt: oaVo.applyTime || '',
        } as AiRequestDetail)
        // 跨設備：本地無記錄（applicant 為佔位），以後端詳情補齊展示信息
        if (data.applicant === '--') {
          setData((prev) => ({
            ...prev,
            applicant: applicantText,
            applyDate: oaVo.applyTime || prev.applyDate,
            flowStatus: oaVo.flowStatus,
            aiRequestType: (fd.requestType || fd.request_type || '') as string,
            aiApplyReason: (fd.usageDescription || fd.usage_description || '') as string || undefined,
            aiRequestedModels: (fd.approvedModels || fd.approved_models || fd.requestedModels || fd.requested_models || prev.aiRequestedModels) as number[] | undefined,
            aiUsageDescription: (fd.usageDescription || fd.usage_description || '') as string,
            aiUsageScenarios: (fd.usageScenarios || fd.usage_scenarios || []) as string[],
            aiUsageFrequency: (fd.usageFrequency || fd.usage_frequency || '') as string || undefined,
            notes: (fd.usageDescription || fd.usage_description || '') as string,
            timeline: prev.timeline.map((item) => item.node === 'created'
              ? { ...item, approver: applicantText, time: oaVo.applyTime || item.time }
              : item),
          }))
        } else if (oaVo.flowStatus === 'approved' || oaVo.flowStatus === 'rejected' || oaVo.flowStatus === 'cancelled') {
          const local = getApprovalRecordByFlowNo(flowNo)
          if (local && local.flowStatus === 'pending') {
            updateApprovalRecord(flowNo, {
              flowStatus: oaVo.flowStatus,
              rejectReason: oaVo.flowStatus === 'rejected' ? (oaVo.rejectReason || '') : local.rejectReason,
            })
          }
          setData((prev) => (prev.flowStatus === 'pending' ? { ...prev, flowStatus: oaVo.flowStatus } : prev))
        } else {
          setData((prev) => {
            const nextModels = (fd.approvedModels || fd.approved_models || fd.requestedModels || fd.requested_models) as number[] | undefined
            if (nextModels && JSON.stringify(nextModels) !== JSON.stringify(prev.aiRequestedModels)) {
              return { ...prev, aiRequestedModels: nextModels }
            }
            return prev
          })
        }
      })
      .catch(() => {
        // OA 接口不可用時，降級使用舊接口
        if (!aiRequestId) return
        fetchOaRequestDetail(flowNo)
          .then((oaVo) => {
            if (cancelled) return
            const fd = oaVo.formData || {}
            const aiDetail: AiRequestDetail = {
              id: oaVo.id,
              applicantName: oaVo.applicant,
              applicantId: 0,
              requestType: (fd.requestType || fd.request_type || '') as string,
              requestedModels: (fd.requestedModels || fd.requested_models || []) as number[],
              usageDescription: (fd.usageDescription || fd.usage_description || '') as string,
              usageScenarios: (fd.usageScenarios || fd.usage_scenarios || []) as string[],
              usageFrequency: (fd.usageFrequency || fd.usage_frequency || '') as string,
              status: oaVo.flowStatus as 'pending' | 'approved' | 'rejected' | 'cancelled',
              approveRemark: oaVo.rejectReason || '',
              createdAt: oaVo.applyTime || '',
              approvedModelConfigs: fd.approvedModelConfigs as AiRequestDetail['approvedModelConfigs'],
              approvedQuotaValue: fd.approvedQuotaValue as number | undefined,
              approvedQuotaType: fd.approvedQuotaType as string | undefined,
              approvedQuotaPeriod: fd.approvedQuotaPeriod as string | undefined,
              quotaEffectiveType: fd.quotaEffectiveType as string | undefined,
              quotaExpireAt: fd.quotaExpireAt as string | undefined,
              approverName: fd.approverName as string | undefined,
              approvedAt: fd.approvedAt as string | undefined,
            }
            setAiRequest(aiDetail)
            if (data.applicant === '--') {
              const applicantText2 = `${aiDetail.applicantName || oaVo.applicant}(MF${String(aiDetail.applicantId).padStart(5, '0')})`
              setData((prev) => ({
                ...prev,
                applicant: applicantText2,
                applyDate: aiDetail.createdAt || prev.applyDate,
                flowStatus: aiDetail.status,
                aiRequestType: aiDetail.requestType,
                aiApplyReason: fd.applyReason as string ?? undefined,
                aiRequestedModels: aiDetail.requestedModels ?? undefined,
                aiUsageDescription: aiDetail.usageDescription,
                aiUsageScenarios: aiDetail.usageScenarios ?? [],
                aiUsageFrequency: aiDetail.usageFrequency ?? undefined,
                notes: aiDetail.usageDescription,
                timeline: prev.timeline.map((item) => item.node === 'created'
                  ? { ...item, approver: applicantText2, time: aiDetail.createdAt || item.time }
                  : item),
              }))
            } else if (aiDetail.status === 'approved' || aiDetail.status === 'rejected' || aiDetail.status === 'cancelled') {
              const local = getApprovalRecordByFlowNo(flowNo)
              if (local && local.flowStatus === 'pending') {
                updateApprovalRecord(flowNo, {
                  flowStatus: aiDetail.status,
                  rejectReason: aiDetail.status === 'rejected' ? (aiDetail.approveRemark || '') : local.rejectReason,
                })
              }
              setData((prev) => (prev.flowStatus === 'pending' ? { ...prev, flowStatus: aiDetail.status } : prev))
            } else {
              setData((prev) => {
                const nextModels = aiDetail.requestedModels ?? prev.aiRequestedModels
                if (nextModels && JSON.stringify(nextModels) !== JSON.stringify(prev.aiRequestedModels)) {
                  return { ...prev, aiRequestedModels: nextModels }
                }
                return prev
              })
            }
          })
          .catch(() => { /* 後端不可用時保留 extra 展示 */ })
      })
    return () => { cancelled = true }
  }, [type, flowNo, aiRequestId, data.applicant])

  /** RDM 准入/变更单：从 OA 统一接口取申请人、时间与流转记录，绝不查财务表 */
  useEffect(() => {
    if (!isRdmFlowType(type) || !flowNo) return
    let cancelled = false
    fetchOaRequestDetail(flowNo)
      .then((oaVo: OaRequestVO) => {
        if (cancelled) return
        oaLoadedFlowNoRef.current = flowNo
        const fd = (oaVo.formData || {}) as Record<string, unknown>
        const reason = [fd.reason, fd.changeReason, fd.change_reason, fd.description]
          .find(v => typeof v === 'string' && v) as string | undefined
        setData(prev => ({
          ...prev,
          // 流程号与凭证也必须以详情为准：初始 fallback 是充值 mock，
          // 不覆写就会在 RDM 单子上透出 CZ 单号与假附件（复验实测）。
          flowNo: oaVo.flowNo || prev.flowNo,
          documents: [],
          applicant: oaVo.applicant || prev.applicant,
          applyDate: oaVo.applyTime || prev.applyDate,
          flowStatus: (oaVo.flowStatus as typeof prev.flowStatus) || prev.flowStatus,
          notes: reason || prev.notes,
          hasRevoke: oaVo.flowStatus === 'pending',
          timeline: [
            { node: 'created', time: oaVo.applyTime || '', approver: oaVo.applicant || '--', status: 'submitted' as const, comment: '' },
            ...(oaVo.currentNodeName
              ? [{ node: oaVo.currentNodeName, time: '', approver: oaVo.currentApprover || '--', status: 'pending' as const, comment: '' }]
              : []),
          ],
        }))
      })
      .catch(() => { /* 後端不可用时保留基础展示，不降级到充值字段 */ })
    return () => { cancelled = true }
  }, [type, flowNo])

  /** 採購申請：從後端拉取詳情數據（申請人、申請日期、採購明細等） */
  useEffect(() => {
    if (type !== 'oa_purchase' || !flowNo) return
    let cancelled = false
    fetchOaRequestDetail(flowNo)
      .then((oaVo: OaRequestVO) => {
        if (cancelled) return
        oaLoadedFlowNoRef.current = flowNo // 標記該流程後端詳情已載入，上方 effect 不再用 fallback 覆蓋
        const fd = oaVo.formData || {}
        const applicantText = oaVo.applicant || '--'
        const purchaseItems = Array.isArray(fd.items)
          ? (fd.items as Array<{ modelName: string; qty: number; remark?: string; categoryName?: string; brandName?: string; params?: Record<string, string> }>)
          : []
        // 從審批任務構建時間軸
        const timeline: ApprovalTimelineItem[] = []
        // 流程創建節點
        timeline.push({
          node: 'created',
          time: oaVo.applyTime || '',
          approver: applicantText,
          status: 'submitted',
          comment: '',
        })
        // 審批任務節點
        if (oaVo.approvalTasks?.length) {
          oaVo.approvalTasks.forEach((task) => {
            let status: ApprovalTimelineItem['status'] = 'pending'
            if (task.taskStatus === 'approved') status = 'approved'
            else if (task.taskStatus === 'rejected') status = 'rejected'
            timeline.push({
              node: task.nodeName || '',
              time: task.approveTime || '',
              approver: task.approver || '--',
              status,
              comment: task.comment || '',
            })
          })
        }
        setData((prev) => ({
          ...prev,
          applicant: applicantText,
          applyDate: oaVo.applyTime || '',
          flowStatus: oaVo.flowStatus,
          brand: fd.brand != null ? String(fd.brand as number | string) : prev.brand,
          applyDepartment: (fd.department as string) || undefined,
          department: (fd.serviceDepartment as string) || undefined,
          position: (fd.position as string) || undefined,
          company: (fd.company as string) || undefined,
          notes: (fd.reason as string) || '',
          purchaseItems,
          hasRevoke: oaVo.flowStatus === 'pending',
          timeline,
        }))
      })
      .catch(() => { /* 後端不可用時保留 fallback 展示 */ })
    return () => { cancelled = true }
  }, [type, flowNo])

  /**
   * 系統權限申請：审批进度取 OA 统一接口，申请内容取专用接口（凭证是 base64，
   * 不存在 biz_oa_request.form_data 里，那里只放数量）。
   * <p>两个请求分开而不是合并：非本人/非审批人时专用接口会 403，但审批进度仍应该能看。
   * <p>documents/notes 在这里清空是必须的：初始 fallback 是充值 mock，不覆写就会在权限申请单上
   * 透出假凭证与假备注（RDM 单子已踩过同一个坑）。
   */
  useEffect(() => {
    if (!isSystemAccessType(type) || !flowNo) return
    let cancelled = false
    fetchOaRequestDetail(flowNo)
      .then((oaVo: OaRequestVO) => {
        if (cancelled) return
        oaLoadedFlowNoRef.current = flowNo
        const timeline: ApprovalTimelineItem[] = [{
          node: 'created',
          time: oaVo.applyTime || '',
          approver: oaVo.applicant || '--',
          status: 'submitted',
          comment: '',
        }]
        oaVo.approvalTasks?.forEach((task) => {
          timeline.push({
            node: task.nodeName || '',
            time: task.approveTime || '',
            approver: task.approver || '--',
            status: task.taskStatus === 'approved'
              ? 'approved'
              : task.taskStatus === 'rejected' ? 'rejected' : 'pending',
            comment: task.comment || '',
          })
        })
        setData((prev) => ({
          ...prev,
          approvalType: 'system_access',
          flowNo: oaVo.flowNo || prev.flowNo,
          applicant: oaVo.applicant || prev.applicant,
          applyDate: oaVo.applyTime || prev.applyDate,
          flowStatus: oaVo.flowStatus || prev.flowStatus,
          notes: '',
          documents: [],
          hasRevoke: oaVo.flowStatus === 'pending',
          timeline,
        }))
      })
      .catch(() => { /* 後端不可用時保留基礎展示，不降级到充值字段 */ })
    return () => { cancelled = true }
  }, [type, flowNo])

  /** 申请单详情（系统/勾选菜单/说明/凭证/兑现结果） */
  useEffect(() => {
    if (!isSystemAccessType(type) || !flowNo) return
    let cancelled = false
    fetchSystemAccessRequestByFlow(flowNo)
      .then((vo) => {
        if (cancelled) return
        setSaRequest(vo)
        /*
         * 公司/部门/职位一律以申请单快照为准：初始 fallback 是充值 mock，不覆写就会在
         * 权限申请单的基本信息里透出别人的部门与公司（与 documents/notes 同一个坑）。
         * 本流程不采集公司与职位，置空让界面展示 '--' 而不是假值。
         */
        setData((prev) => ({
          ...prev,
          department: vo.deptName || '',
          company: '',
          position: '',
        }))
      })
      .catch(() => { if (!cancelled) setSaRequest(null) })
    return () => { cancelled = true }
  }, [type, flowNo])

  /**
   * 授权角色候选：后端只给「当前待审节点审批人 / 超管」读，其他人 403。
   * <p>403 与「真的没候选角色」必须区分开：前者是给非审批人看的只读提示，
   * 后者是审批人需要先去权限管理系统配角色的阻断态，两者混成一个空列表会把人指错方向。
   * <p>默认选中申请人建议的角色（后端已排到首位并标 preferred）：审批人仍可不选或改选，
   * 但默认值该给「最可能正确的那个」而不是空白。
   * <p>只在看清楚「这张单确实还在审批中」之后才发请求：data.flowStatus 在首屏 fallback 里可能
   * 是 pending，已审结的单会因此白打一次接口并弹「您不是當前節點的審批人」（只读查看者会被误导）。
   * saRequest.status 是后端 detailByFlowNo 结合 OA 侧真值修正过的状态，以它为准。
   */
  useEffect(() => {
    if (!isSystemAccessType(type) || !flowNo) return
    if (!saRequest || saRequest.status !== 'pending') return
    let cancelled = false
    fetchSystemAccessGrantOptions(flowNo)
      .then((rows) => {
        if (cancelled) return
        const options = Array.isArray(rows) ? rows : []
        setSaGrantOptions(options)
        setSaGrantDenied(false)
        setSaGrantRoleId((prev) => {
          if (prev) return prev
          const preferred = options.find((option) => option.preferred && !option.alreadyBound)
          return preferred ? preferred.targetId : null
        })
      })
      .catch(() => {
        if (cancelled) return
        setSaGrantOptions([])
        setSaGrantDenied(true)
      })
    return () => { cancelled = true }
  }, [type, flowNo, saRequest])

  /** AI 申請審批操作區草稿初始化：第二節點讀取第一節點保存的 draftGrant，否則按申請內容初始化 */
  useEffect(() => {
    if (type !== 'ai_access' || !isPending || grantDraft) return
    setGrantDraft(data.aiDraftGrant ?? emptyGrantDraft(data.aiRequestedModels))
  }, [type, isPending, grantDraft, data.aiDraftGrant, data.aiRequestedModels])

  /** 模型名稱映射（審批結果展示用） */
  const [modelNames, setModelNames] = useState<Record<number, string>>({})
  useEffect(() => {
    if (type !== 'ai_access') return
    let cancelled = false
    fetchModels({ status: 1 })
      .then((list) => {
        if (cancelled) return
        const map: Record<number, string> = {}
        list.forEach((m) => { map[m.id] = m.name || m.modelKey })
        setModelNames(map)
      })
      .catch(() => { /* 後端不可用時展示模型 ID */ })
    return () => { cancelled = true }
  }, [type])

  const handleApprove = () => {
    /*
     * 贈送仍是本地流程，需按節點角色校驗；AI 申請已統一走 OA 引擎，
     * 審批人是否為當前節點由後端 requireNodeApprover 判定（本地 localStorage 的角色編碼
     * 與流程配置並不同源，再校驗一次只會把真正被指派的審批人擋在門外）。
     */
    if (type === 'gift') {
      const localRecord = getApprovalRecordByFlowNo(flowNo)
      if (localRecord) {
        const check = hasNodeApprovalRole(localRecord)
        if (!check.ok) {
          message.error(`您沒有「${check.nodeName}」節點的角色權限，無法審批`)
          return
        }
      }
    }
    // AI 申請：審批操作區（授權範圍 + 額度設置）提交前校驗
    if (type === 'ai_access') {
      if (!grantDraft) return
      const grantError = validateGrantDraft(grantDraft, data.aiRequestType || 'model_and_quota', t)
      if (grantError) {
        message.warning(grantError)
        return
      }
    }
    /*
     * 系統權限申請：未选授权角色不得通过。
     * <p>这是前端的 UX 闸门，后端同样 fail-closed（终审时读不到 approvedGrant 就报错并回滚审批）；
     * 先在前端拦是为了让审批人看到「该选什么」而不是一个事务回滚后的错。
     * <p>候选为空时给的是可操作指引：说明还没任何角色持有该系统准入，得先去权限管理系统配。
     */
    if (isSystemAccessType(type)) {
      if (saGrantOptions.length === 0) {
        message.warning(t(saGrantDenied ? 'approvalDetail.saGrantDenied' : 'approvalDetail.saGrantNoOption'))
        return
      }
      if (!saGrantRoleId) {
        message.warning(t('approvalDetail.saGrantRequired'))
        return
      }
    }
    Modal.confirm({
      title: t('approvalDetail.approveConfirm'),
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: type === 'ai_access'
        ? t('approvalDetail.aiApproveContent')
        : isSystemAccessType(type)
          ? t('approvalDetail.saApproveContent', {
              role: saGrantOptions.find((option) => option.targetId === saGrantRoleId)?.targetName ?? '',
            })
          : t('approvalDetail.approveContent'),
      okText: t('approvalDetail.approveOk'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        setSubmitting(true)
        try {
          /**
           * AI 申請（審批即授權）統一走後端 OA 引擎：
           * - 每個節點都調 approve API，後端才是流程狀態的唯一真相源；
           * - 審批人配置的授權範圍（approvedModels/approvedQuota*）由後端合併進 form_data，
           *   終審時在同一事務內下發模型權限（ai_employee_auth）與個人額度（ai_quota_override）；
           * - 不再用本地 localStorage 判定「是否最終節點」，那會讓第一節點審批不寫後端，
           *   造成前端顯示已通過、後端仍停在原節點的兩套狀態；
           * - 後端失敗時中止（保持 pending 可重試），不推進本地。
           */
          const aiGrantPayload = type === 'ai_access' && grantDraft
            ? JSON.stringify(buildApprovePayload(grantDraft, approvalComment))
            : undefined
          /*
           * 系統權限申請：把审批人选定的授权角色随审批一并提交（复用 AI 申请的 formData 通道）。
           * 后端只取 approvedGrant 合并进 form_data，申请内容不会被审批接口改写；
           * 全部节点通过后由回调把该角色绑定到申请人并刷新权限缓存。
           */
          const saFormData = isSystemAccessType(type) && saGrantRoleId
            ? JSON.stringify({
                approvedGrant: {
                  targetType: 'role',
                  targetId: saGrantRoleId,
                  targetName: saGrantOptions.find((option) => option.targetId === saGrantRoleId)?.targetName ?? null,
                },
              })
            : undefined
          const isOaFlow = isOaEngineType(type) || type === 'ai_access'
          const result = isOaFlow
            ? await approveOaRequest(flowNo, approvalComment, type === 'ai_access' ? aiGrantPayload : saFormData)
            : isLocalGiftFlow
              ? approveCurrentNode(flowNo)
              : await approveFinApproval(flowNo)
          // AI 申請：同步本地展示記錄（列表/看板仍以本地記錄補位時不至於停在 pending）
          if (type === 'ai_access') {
            updateApprovalRecord(flowNo, result?.finished
              ? { flowStatus: 'approved' }
              : { flowStatus: 'pending' })
          }
          if (result) {
            message.success(result.finished
              ? t('approvalDetail.approveFinished', {
                  nodeName: result.nodeName,
                  writtenDesc: type === 'gift' ? t('approvalDetail.giftWritten') : t('approvalDetail.dataWritten'),
                })
              : t('approvalDetail.approveNext', { nodeName: result.nodeName, nextNode: result.nextNode ?? '' }))
          }
          navigate(isOaFlow ? '/oa-requests' : '/approval-center')
        } catch (err) {
          // 無審批權限（403）或審批即授權事務失敗等業務校驗失敗，展示後端給出的具體原因
          message.error((err as Error)?.message || t('approvalDetail.approveFailed'))
        } finally {
          setSubmitting(false)
        }
      },
    })
  }

  const handleReject = () => {
    setShowRejectModal(true)
  }

  const handleRejectConfirm = async () => {
    if (!rejectReason.trim()) {
      return
    }
    // 贈送仍按本地節點角色校驗；AI 申請的節點身份由後端駁回接口判定
    if (type === 'gift') {
      const localRecord = getApprovalRecordByFlowNo(flowNo)
      if (localRecord) {
        const check = hasNodeApprovalRole(localRecord)
        if (!check.ok) {
          message.error(`您沒有「${check.nodeName}」節點的角色權限，無法駁回`)
          return
        }
      }
    }
    setSubmitting(true)
    try {
      /**
       * AI 申請與其它 OA 引擎流程一樣：駁回只寫後端（審批人可跨設備操作），
       * 失敗時中止保持 pending 可重試。本地記錄只做狀態同步，不再單獨推進節點。
       */
      if (isOaEngineType(type) || type === 'ai_access') {
        await rejectOaRequest(flowNo, rejectReason)
      }
      const isFrontendFlow = isLocalGiftFlow
      const rejectedNode = isFrontendFlow
        ? rejectCurrentNode(flowNo, rejectReason)
        : isOaEngineType(type) || type === 'ai_access'
          ? null
          : (await rejectFinApproval(flowNo, rejectReason), null)
      if (type === 'ai_access') {
        updateApprovalRecord(flowNo, { flowStatus: 'rejected', rejectReason })
      }
      message.success(rejectedNode
        ? t('approvalDetail.rejectDone', { nodeName: rejectedNode })
        : t('approvalCenter.rejectSuccess'))
      setShowRejectModal(false)
      const isOaFlow = isOaEngineType(type) || type === 'ai_access'
      navigate(isOaFlow ? '/oa-requests' : '/approval-center')
    } catch (err) {
      message.error((err as Error)?.message || t('approvalDetail.rejectFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = () => {
    setShowRevokeModal(true)
  }

  const handleRevokeConfirm = async () => {
    setSubmitting(true)
    try {
      // 前端流程（贈送、AI 申請）為本地記錄，直接本地撤銷；OA 類流程同步撤銷後端申請
      if (type === 'ai_access' && data.aiRequestId) {
        await cancelOaRequest(flowNo)
        updateApprovalRecord(flowNo, { flowStatus: 'cancelled' })
      } else if (isLocalGiftFlow) {
        updateApprovalRecord(flowNo, { flowStatus: 'cancelled' })
      } else if (isOaEngineType(type)) {
        await cancelOaRequest(flowNo)
      } else {
        await cancelFinApproval(flowNo)
      }
      message.success(t('approvalDetail.revokeSuccess'))
      setShowRevokeModal(false)
      // 停留在當前頁面，更新本地狀態以反映已撤銷的流程
      setData((prev) => ({ ...prev, flowStatus: 'cancelled', hasRevoke: false }))
    } catch (err) {
      message.error((err as Error)?.message || t('approvalDetail.revokeFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  /** 刪除草稿（僅 draft 狀態可用） */
  const handleDelete = () => {
    setShowDeleteModal(true)
  }

  const handleDeleteConfirm = async () => {
    // 後端記錄：調用撤銷 API 刪除
    if ((isOaEngineType(type) || type === 'ai_access') && flowNo) {
      try {
        await cancelOaRequest(flowNo)
      } catch { /* API 失敗仍刪除本地記錄 */ }
    }
    // 刪除本地審批記錄
    deleteApprovalRecord(flowNo)
    message.success('草稿已刪除')
    setShowDeleteModal(false)
    navigate('/oa-requests')
  }

  /** 提交草稿（draft → pending） */
  const handleSubmitDraft = async () => {
    if (!flowNo) return
    setSubmitting(true)
    try {
      await submitDraftOaRequest(flowNo)
      message.success('流程已提交')
      // 刷新詳情
      const oaVo = await fetchOaRequestDetail(flowNo)
      const fd = oaVo.formData || {}
      const purchaseItems = Array.isArray(fd.items)
        ? (fd.items as Array<{ modelName: string; qty: number; remark?: string; categoryName?: string; brandName?: string; params?: Record<string, string> }>)
        : []
      const timeline: ApprovalTimelineItem[] = []
      timeline.push({
        node: 'created',
        time: oaVo.applyTime || '',
        approver: oaVo.applicant || '--',
        status: 'submitted',
        comment: '',
      })
      if (oaVo.approvalTasks?.length) {
        oaVo.approvalTasks.forEach((task) => {
          let status: ApprovalTimelineItem['status'] = 'pending'
          if (task.taskStatus === 'approved') status = 'approved'
          else if (task.taskStatus === 'rejected') status = 'rejected'
          timeline.push({
            node: task.nodeName || '',
            time: task.approveTime || '',
            approver: task.approver || '--',
            status,
            comment: task.comment || '',
          })
        })
      }
      setData((prev) => ({
        ...prev,
        flowStatus: oaVo.flowStatus,
        purchaseItems,
        hasRevoke: oaVo.flowStatus === 'pending',
        timeline,
      }))
    } catch (err) {
      message.error((err as Error)?.message || '提交失敗，請重試')
    } finally {
      setSubmitting(false)
    }
  }

  const renderStatusTag = (status: string) => {
    const colorMap: Record<string, string> = {
      approved: 'success',
      rejected: 'error',
      submitted: 'processing',
      pending: 'default',
    }
    const statusKeyMap: Record<string, string> = {
      approved: 'approvalCenter.statusApproved',
      rejected: 'approvalCenter.statusRejected',
      submitted: 'approvalDetail.statusSubmitted',
      pending: 'approvalCenter.statusPending',
    }
    const labelKey = statusKeyMap[status] || statusKeyMap.pending
    return <Tag color={colorMap[status] || 'default'}>{t(labelKey)}</Tag>
  }

  const renderDocument = (doc: { type: string; name?: string }, index: number) => {
    if (doc.type === 'image') {
      return (
        <div key={index} className="approval-doc-thumb">
          <FileImageOutlined className="approval-doc-icon" style={{ color: 'var(--info)' }} />
        </div>
      )
    }
    if (doc.type === 'pdf') {
      return (
        <div key={index} className="approval-doc-thumb">
          <FilePdfOutlined className="approval-doc-icon" style={{ color: '#e53935' }} />
          <span className="approval-doc-pdf-label">PDF</span>
        </div>
      )
    }
    return (
      <div key={index} className="approval-doc-thumb approval-doc-thumb--view">
        <EyeOutlined className="approval-doc-icon" style={{ color: 'var(--text-body)' }} />
        <span className="approval-doc-view-label">{t('approvalDetail.viewDoc')}</span>
      </div>
    )
  }

  /** 模块标题行（设计规范：图标色块 + 标题 + 横杠） */
  const renderSectionTitle = (icon: React.ReactNode, title: React.ReactNode, variant: 'blue' | 'purple' | 'orange' | 'green' | 'red' | 'default' = 'default') => {
    const colorMap: Record<string, { bg: string; color: string }> = {
      blue:    { bg: '#e6f7ff', color: '#1890ff' },
      purple:  { bg: '#f9f0ff', color: '#722ed1' },
      orange:  { bg: '#fff7e6', color: '#fa8c16' },
      green:   { bg: '#f6ffed', color: '#52c41a' },
      red:     { bg: '#fff1f0', color: '#ff4d4f' },
      default: { bg: '#f5f5f5', color: '#8c8c8c' },
    }
    const c = colorMap[variant] || colorMap.default
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <div style={{ width: 28, height: 28, borderRadius: 6, background: c.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {icon}
        </div>
        <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
        <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
      </div>
    )
  }

  return (
    <div className="approval-detail-page">
      {/* 顶部标题栏（全局詳情頁統一規範：紫色頂條 + 橙色返回；審批操作保留在右側，無編輯頁） */}
      <DetailPageHeader
        title={typeTitleMapKeys[type] ? t(typeTitleMapKeys[type]) : type}
        tags={
          <>
            {isOaEngineType(type) || type === 'ai_access'
              ? <Tag color={type === 'oa_purchase' ? 'orange' : 'blue'} style={{ margin: 0 }}>{typeTitleMapKeys[type ?? ''] ? t(typeTitleMapKeys[type ?? '']) : (type === 'oa_purchase' ? '採購' : 'AI申請')}</Tag>
              : <Tag color="blue" style={{ margin: 0 }}>{data.brand}</Tag>}
            <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{data.applyDate.split(' ')[0]}</span>
            <span style={{ fontSize: 13, color: 'var(--text-2)', fontWeight: 500 }}>{data.applicant}</span>
          </>
        }
        onBack={() => navigate(-1)}
        extra={
          <div style={{ display: 'flex', gap: 8 }}>
            {data.flowStatus === 'draft' && (
              <>
                <Button type="primary" icon={<SendOutlined />} loading={submitting} onClick={handleSubmitDraft}>提交</Button>
                <Button danger onClick={handleDelete}>刪除</Button>
              </>
            )}
            {/* 撤銷是「申请人本人或超管」的动作（后端 cancel 同口径）：不能用「待审 + 无已通过节点」
                就亮按钮，否则审批人点了只会拿到「僅申請人或管理員可以撤銷流程」。
                底部操作条早已用 canRevoke，顶部条之前漏了身份判定，此处对齐。 */}
            {canRevoke && (
              <Button icon={<UndoOutlined />} onClick={handleRevoke}>{t('approvalCenter.cancel')}</Button>
            )}
            {isPending && isCurrentApprover && (
              <>
                <Button type="primary" loading={submitting} onClick={handleApprove}>{t('approvalCenter.statusApproved')}</Button>
                <Button danger loading={submitting} onClick={handleReject}>{t('approvalCenter.statusRejected')}</Button>
              </>
            )}
          </div>
        }
      />

      {/* 主体内容 */}
      <div className="approval-detail-body">
        {/* 左侧信息 */}
        <div className="approval-detail-left">
          {/* 基本信息 */}
          <div className="approval-section">
            {renderSectionTitle(<FileTextOutlined style={{ fontSize: 14, color: 'var(--info)' }} />, t('approvalDetail.baseInfo'), 'blue')}
            <div className="approval-info-grid">
              {/* 第一行：申請人、申請日期、流程編號 */}
              <div className="approval-info-item">
                <span className="approval-info-label">{t('approvalCenter.colApplicant')}</span>
                <span className="approval-info-value">{data.applicant}</span>
              </div>
              <div className="approval-info-item">
                <span className="approval-info-label">{t('approvalDetail.applyDate')}</span>
                <span className="approval-info-value">{data.applyDate}</span>
              </div>
              <div className="approval-info-item">
                <span className="approval-info-label">{t('common.colFlowNo')}</span>
                <span className="approval-info-value">{data.flowNo}</span>
              </div>
              {/* 第二行：所屬公司、服務部門、職位 */}
              {type === 'ai_access' || isOaEngineType(type) ? (
                <>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('aiApply.company')}</span>
                    <span className="approval-info-value">{data.company || '--'}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('aiApply.department')}</span>
                    <span className="approval-info-value">{data.department || '--'}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('aiApply.position')}</span>
                    <span className="approval-info-value">{data.position || '--'}</span>
                  </div>
                  {type === 'oa_purchase' && (
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('common.colBrand')}</span>
                      <span className="approval-info-value">
                        {data.brand && data.brand !== '--' ? <BrandTag value={data.brand} /> : '--'}
                      </span>
                    </div>
                  )}
                  {type === 'oa_purchase' && data.applyDepartment && (
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('aiApply.applyDepartment')}</span>
                      <span className="approval-info-value">{data.applyDepartment}</span>
                    </div>
                  )}
                </>
              ) : null}
              {/* 第三行：流程狀態 */}
              <div className="approval-info-item">
                <span className="approval-info-label">{t('approvalCenter.colFlowStatus')}</span>
                <span className="approval-info-value">
                  <Tag color={flowStatusColorMap[data.flowStatus] || 'default'} className="approval-status-tag">{flowStatusLabelMapKeys[data.flowStatus] ? t(flowStatusLabelMapKeys[data.flowStatus]) : data.flowStatus}</Tag>
                </span>
              </div>
            </div>
          </div>

          {/* 充值类型 */}
          {type === 'recharge' && (
            <>
              {/* 充值帳戶資訊 */}
              <div className="approval-section">
                {renderSectionTitle(<AccountBookOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, t('approvalDetail.rechargeAccountInfo'), 'purple')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.groupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.groupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.brand}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.bizType')}</span>
                    <span className="approval-info-value">{data.businessType}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.bizChannel')}</span>
                    <span className="approval-info-value">{data.businessChannel}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBd')}</span>
                    <span className="approval-info-value">{data.bdPerson}</span>
                  </div>
                </div>
              </div>

              {/* 充值金額明細 */}
              <div className="approval-section">
                {renderSectionTitle(<DollarOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, t('approvalDetail.rechargeAmountDetail'), 'orange')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.isActual')}</span>
                    <span className="approval-info-value">{t(data.isActual ? 'approvalDetail.yes' : 'approvalDetail.no')}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.virtualRecharge')}</span>
                    <span className="approval-info-value approval-amount--orange">MOP {data.rechargeAmount?.toLocaleString()}</span>
                  </div>
                  {/* 僅實收時展示結算方式及明細 */}
                  {data.isActual && (
                    <>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.settlementMethod')}</span>
                        <span className="approval-info-value">{payMethodLabelMapKeys[data.settlementMethod ?? ''] ? t(payMethodLabelMapKeys[data.settlementMethod ?? '']) : data.settlementMethod}</span>
                      </div>
                      {/* 對公轉賬：僅銀行轉賬 */}
                      {data.payMethod === 'corporate' && (
                        <div className="approval-info-item">
                          <span className="approval-info-label">{t('approvalDetail.bankTransfer')}</span>
                          <span className="approval-info-value approval-amount--blue">MOP {data.bankTransfer?.toLocaleString()}</span>
                        </div>
                      )}
                      {/* 混合支付：銀行轉賬 + 營業額扣款 */}
                      {data.payMethod === 'mixed' && (
                        <>
                          <div className="approval-info-item">
                            <span className="approval-info-label">{t('approvalDetail.bankTransfer')}</span>
                            <span className="approval-info-value approval-amount--blue">MOP {data.bankTransfer?.toLocaleString()}</span>
                          </div>
                          <div className="approval-info-item">
                            <span className="approval-info-label">{t('approvalDetail.revenueDeduction')}</span>
                            <span className="approval-info-value approval-amount--purple">MOP {data.revenueDeduction?.toLocaleString()}</span>
                          </div>
                          <div className="approval-info-item">
                            <span className="approval-info-label">{t('approvalDetail.actualRechargeTotal')}</span>
                            <span className="approval-info-value approval-amount--orange">MOP {data.actualTotal?.toLocaleString()}</span>
                          </div>
                        </>
                      )}
                      {/* 營業額支付：僅營業額扣款 */}
                      {data.payMethod === 'revenue' && (
                        <>
                          <div className="approval-info-item">
                            <span className="approval-info-label">{t('approvalDetail.revenueDeduction')}</span>
                            <span className="approval-info-value approval-amount--purple">MOP {data.revenueDeduction?.toLocaleString()}</span>
                          </div>
                          <div className="approval-info-item">
                            <span className="approval-info-label">{t('approvalDetail.actualRechargeTotal')}</span>
                            <span className="approval-info-value approval-amount--orange">MOP {data.actualTotal?.toLocaleString()}</span>
                          </div>
                        </>
                      )}
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.discountAmount')}</span>
                        <span className="approval-info-value approval-amount--green">MOP {(data.discountAmount ?? 0).toLocaleString()}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 扣款門店（僅實收 & 混合支付/營業額支付時展示） */}
              {data.isActual && (data.payMethod === 'mixed' || data.payMethod === 'revenue') && data.deductStores && data.deductStores.length > 0 && (
                <div className="approval-section">
                  {renderSectionTitle(<ShopOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />, t('approvalDetail.deductStores'))}
                  <table className="approval-repayment-table">
                    <thead>
                      <tr>
                        <th>{t('common.colStoreId')}</th>
                        <th>{t('common.colStoreName')}</th>
                        <th>{t('approvalDetail.deductAmount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.deductStores.map((store, i) => (
                        <tr key={i}>
                          <td>{store.storeId}</td>
                          <td>{store.storeName}</td>
                          <td>
                            <span style={{
                              display: 'inline-block', padding: '2px 10px', borderRadius: 4,
                              background: 'var(--warning-soft)', color: 'var(--brand)', fontWeight: 600, fontSize: 13,
                              border: '1px solid var(--warning-border)',
                            }}>MOP {store.amount.toLocaleString()}</span>
                          </td>
                        </tr>
                      ))}
                      <tr style={{ fontWeight: 600, background: 'var(--surface-3)' }}>
                        <td colSpan={2} style={{ textAlign: 'right' }}>{t('approvalDetail.total')}</td>
                        <td>
                          <span style={{
                            display: 'inline-block', padding: '2px 10px', borderRadius: 4,
                            background: 'var(--brand)', color: 'var(--on-brand)', fontWeight: 700, fontSize: 13,
                          }}>MOP {data.deductStores.reduce((s, r) => s + r.amount, 0).toLocaleString()}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* 扣款类型 */}
          {type === 'deduct' && (
            <>
              {/* 基础信息 */}
              <div className="approval-section">
                {renderSectionTitle(<FileTextOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, t('approvalDetail.baseInfo'), 'purple')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.groupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.groupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.brand}</span>
                  </div>
                </div>
              </div>
              {/* 扣款方式 */}
              <div className="approval-section">
                {renderSectionTitle(<CreditCardOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, t('approvalDetail.deductMethodTitle'), 'orange')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.deductMethodTitle')}</span>
                    <span className="approval-info-value"><Tag color="orange">{deductMethodLabelMapKeys[data.deductMethod ?? ''] ? t(deductMethodLabelMapKeys[data.deductMethod ?? '']) : data.deductMethod}</Tag></span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.deductAmount')}</span>
                    <span className="approval-info-value approval-amount--red">MOP {data.deductAmount?.toLocaleString()}</span>
                  </div>
                  {/* 消费扣款特有字段 */}
                  {data.deductMethodType === 'consume' && (
                    <>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.bizChannel')}</span>
                        <span className="approval-info-value">{data.consumeChannel}</span>
                      </div>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('common.colStoreName')}</span>
                        <span className="approval-info-value">{data.consumeStore}</span>
                      </div>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.consumeType')}</span>
                        <span className="approval-info-value">{data.consumeType}</span>
                      </div>
                    </>
                  )}
                  {/* 充值批次扣款特有字段 */}
                  {data.deductMethodType === 'batch' && (
                    <>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('common.colBatchNo')}</span>
                        <span className="approval-info-value"><Tag color="blue">{data.batchNo}</Tag></span>
                      </div>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.batchDeductible')}</span>
                        <span className="approval-info-value approval-amount--blue">MOP {data.batchDeductible?.toLocaleString()}</span>
                      </div>
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.settlementMethod')}</span>
                        <span className="approval-info-value">{data.batchSettlement}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {/* 转账类型 */}
          {type === 'transfer' && (
            <>
              {/* 转出集团资讯 */}
              <div className="approval-section">
                {renderSectionTitle(<LogoutOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, t('approvalDetail.fromGroup'), 'purple')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.fromGroupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.fromGroupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.fromBrand}</span>
                  </div>
                </div>
              </div>
              {/* 转入集团资讯 */}
              <div className="approval-section">
                {renderSectionTitle(<LoginOutlined style={{ fontSize: 14, color: 'var(--success)' }} />, t('approvalDetail.toGroup'), 'green')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.toGroupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.toGroupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.toBrand}</span>
                  </div>
                </div>
              </div>
              {/* 转账金额 */}
              <div className="approval-section">
                {renderSectionTitle(<SwapOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, t('approvalDetail.transferAmountTitle'), 'orange')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.transferAmountTitle')}</span>
                    <span className="approval-info-value approval-amount--orange">MOP {data.transferAmount?.toLocaleString()}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.fromGroupDeduct')}</span>
                    <span className="approval-info-value approval-amount--red">-MOP {data.transferAmount?.toLocaleString()}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.toGroupAdd')}</span>
                    <span className="approval-info-value approval-amount--green">+MOP {data.transferAmount?.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 合并类型 */}
          {type === 'merge' && (
            <>
              {/* 合并集团资讯 */}
              <div className="approval-section">
                {renderSectionTitle(<CloseCircleOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, <>{t('approvalDetail.cancelledGroup')} <Tag color="red" style={{ fontSize: 11, marginLeft: 4 }}>{t('approvalDetail.closingSoon')}</Tag></>, 'purple')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.mergeGroupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.mergeGroupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.mergeBrand}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.virtualBalance')}</span>
                    <span className="approval-info-value approval-amount--blue">MOP {data.mergeVirtualBalance?.toLocaleString()}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.debtAmount')}</span>
                    <span className="approval-info-value approval-amount--red">MOP {data.mergeDebtAmount?.toLocaleString()}</span>
                  </div>
                </div>
              </div>
              {/* 被合并集团资讯 */}
              <div className="approval-section">
                {renderSectionTitle(<CheckCircleOutlined style={{ fontSize: 14, color: 'var(--success)' }} />, <>{t('approvalDetail.survivingGroup')} <Tag color="green" style={{ fontSize: 11, marginLeft: 4 }}>{t('approvalDetail.receivingAssets')}</Tag></>, 'green')}
                <div className="approval-info-grid">
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupId')}</span>
                    <span className="approval-info-value">{data.mergeToGroupId}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colGroupName')}</span>
                    <span className="approval-info-value">{data.mergeToGroupName}</span>
                  </div>
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('common.colBrand')}</span>
                    <span className="approval-info-value">{data.mergeToBrand}</span>
                  </div>
                </div>
              </div>
              {/* 欠款偿还 */}
              {data.repayStores && data.repayStores.length > 0 && (
                <div className="approval-section">
                  {renderSectionTitle(<WarningOutlined style={{ fontSize: 14, color: 'var(--danger)' }} />, t('approvalDetail.debtRepayment'), 'red')}
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                    {t('approvalDetail.debtRepaymentDesc', { amount: data.mergeDebtAmount?.toLocaleString() })}
                  </div>
                  <Table
                    size="small"
                    bordered
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    dataSource={data.repayStores}
                    rowKey="storeId"
                    columns={[
                      {
                        title: t('approvalDetail.storeIdName'), dataIndex: 'storeName', width: 280,
                        render: (val: string) => <span>{val}</span>,
                      },
                      {
                        title: t('common.colBd'), dataIndex: 'bd', width: 120, align: 'center' as const,
                        render: (val: string) => <Tag color="blue">{val}</Tag>,
                      },
                      {
                        title: t('approvalDetail.repayAmount'), dataIndex: 'amount', width: 160, align: 'right' as const,
                        render: (val: number) => (
                          <span style={{
                            padding: '2px 10px', borderRadius: 4,
                            background: 'var(--warning-soft)', color: 'var(--brand)', fontWeight: 600, fontSize: 13,
                            border: '1px solid var(--warning-border)',
                          }}>
                            MOP {val.toLocaleString()}
                          </span>
                        ),
                      },
                    ]}
                    summary={() => {
                      const total = data.repayStores!.reduce((sum, s) => sum + s.amount, 0)
                      return (
                        <Table.Summary fixed>
                          <Table.Summary.Row>
                            <Table.Summary.Cell index={0} colSpan={2} align="center">
                              <strong>{t('approvalDetail.allocatedTotal')}</strong>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={1} align="center">
                              <span style={{
                                padding: '2px 10px', borderRadius: 4,
                                background: 'var(--brand)', color: 'var(--on-brand)', fontWeight: 700, fontSize: 13,
                              }}>
                                MOP {total.toLocaleString()}
                              </span>
                            </Table.Summary.Cell>
                          </Table.Summary.Row>
                        </Table.Summary>
                      )
                    }}
                  />
                  {data.repayStores && (
                    <div style={{ marginTop: 8, fontSize: 12, textAlign: 'right' }}>
                      {data.repayStores.reduce((sum, r) => sum + r.amount, 0) < (data.mergeDebtAmount || 0) && (
                        <span style={{ color: 'var(--danger)' }}>
                          {t('approvalDetail.unallocated', { amount: (data.mergeDebtAmount! - data.repayStores.reduce((sum, r) => sum + r.amount, 0)).toLocaleString() })}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* 赠送类型 */}
          {type === 'gift' && (
            <div className="approval-section">
              {renderSectionTitle(<GiftOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, t('approvalDetail.giftConfig'), 'purple')}
              <div className="approval-info-grid">
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('common.colGroupId')}</span>
                  <span className="approval-info-value">{data.giftGroupId}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('common.colGroupName')}</span>
                  <span className="approval-info-value">{data.giftGroupName}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('common.colStoreId')}</span>
                  <span className="approval-info-value">{data.giftStoreId}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('common.colStoreName')}</span>
                  <span className="approval-info-value">{data.giftStoreName}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('common.colBrand')}</span>
                  <span className="approval-info-value">{data.giftBrand}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.adType')}</span>
                  <span className="approval-info-value approval-gift-highlight">{giftAdTypeLabelMapKeys[data.giftAdType ?? ''] ? t(giftAdTypeLabelMapKeys[data.giftAdType ?? '']) : data.giftAdType}</span>
                </div>
                {/* 業務分類：赠送额度按业务分别入账，审批时看不出侧别就无法判断合理性 */}
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.giftBizType')}</span>
                  <span className="approval-info-value">{data.giftBusinessType === 2 ? t('waterfall.bizGroupBuy') : t('waterfall.bizDelivery')}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.giftDays')}</span>
                  <span className="approval-info-value approval-gift-highlight">{data.giftDays} {t('approvalDetail.days')}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.validDays')}</span>
                  <span className="approval-info-value approval-gift-highlight">{data.giftValidDays ?? '--'} {t('approvalDetail.days')}</span>
                </div>
              </div>
            </div>
          )}

          {/* AI 申請類型 */}
          {type === 'ai_access' && (
            <div className="approval-section">
              {renderSectionTitle(<RobotOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />, t('approvalDetail.aiAccessInfo'), 'purple')}
              <div className="approval-info-grid">
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.aiRequestType')}</span>
                  <span className="approval-info-value">
                    <Tag color={data.aiRequestType === 'model_only' ? 'blue' : data.aiRequestType === 'quota_only' ? 'orange' : 'green'}>
                      {t(`aiApply.type${data.aiRequestType === 'model_only' ? 'ModelOnly' : data.aiRequestType === 'quota_only' ? 'QuotaOnly' : 'ModelAndQuota'}`)}
                    </Tag>
                  </span>
                </div>
                {data.aiUsageFrequency && (
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('aiApply.usageFrequency')}</span>
                    <span className="approval-info-value">{t(`aiApply.freq${data.aiUsageFrequency === 'occasional' ? 'Occasional' : data.aiUsageFrequency === 'regular' ? 'Regular' : 'Heavy'}`)}</span>
                  </div>
                )}
                {data.aiUsageScenarios && data.aiUsageScenarios.length > 0 && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('aiApply.usageScenarios')}</span>
                    <span className="approval-info-value">
                      {data.aiUsageScenarios.map(s => (
                        <Tag key={s} color="geekblue" style={{ marginRight: 4, marginBottom: 4 }}>
                          {t(`aiApply.scenario${s === 'copywriting' ? 'Copywriting' : s === 'data_analysis' ? 'DataAnalysis' : s === 'image_understanding' ? 'Image' : s === 'code_assist' ? 'Code' : s === 'customer_service' ? 'CS' : s === 'translation' ? 'Translation' : 'Other'}`)}
                        </Tag>
                      ))}
                    </span>
                  </div>
                )}
                {data.aiRequestedModels && data.aiRequestedModels.length > 0 && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('aiApply.requestedModels')}</span>
                    <span className="approval-info-value">
                      {data.aiRequestedModels.map((id) => (
                        <Tag key={id} color="blue" style={{ marginRight: 4, marginBottom: 4 }}>
                          {modelNames[id] ?? id}
                        </Tag>
                      ))}
                    </span>
                  </div>
                )}
                {data.aiUsageDescription && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('aiApply.usageDescription')}</span>
                    <span className="approval-info-value">{data.aiUsageDescription}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AI 申請：審批操作區（授權範圍 + 額度設置，審批即授權） */}
          {type === 'ai_access' && isPending && grantDraft && (
            <AiApprovalActionPanel
              requestType={data.aiRequestType || 'model_and_quota'}
              requestedModels={data.aiRequestedModels}
              draft={grantDraft}
              onChange={setGrantDraft}
            />
          )}

          {/* AI 申請：審批結果（審批即授權下發明細，供申請人與審批人回看） */}
          {type === 'ai_access' && !isPending && aiRequest && (
            <div className="approval-section">
              {renderSectionTitle(<CheckCircleOutlined style={{ fontSize: 14, color: 'var(--success)' }} />, t('approvalDetail.aiResultTitle'), 'green')}
              <div className="approval-info-grid">
                {aiRequest.approvedModelConfigs && aiRequest.approvedModelConfigs.length > 0 && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('approvalDetail.aiResultModels')}</span>
                    <span className="approval-info-value">
                      {aiRequest.approvedModelConfigs.map((c) => (
                        <Tag key={c.modelId} color="green" style={{ marginRight: 4, marginBottom: 4 }}>
                          {modelNames[c.modelId] ?? c.modelId}
                        </Tag>
                      ))}
                    </span>
                  </div>
                )}
                {aiRequest.approvedQuotaValue != null && (
                  <>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.aiGrantQuotaValue')}</span>
                      <span className="approval-info-value approval-amount--orange">
                        {aiRequest.approvedQuotaValue.toLocaleString()}{aiRequest.approvedQuotaType === 'requests' ? ` ${t('approvalDetail.aiGrantQuotaTypeRequests')}` : ` ${t('approvalDetail.aiGrantQuotaTypeTokens')}`}
                      </span>
                    </div>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.aiGrantQuotaPeriod')}</span>
                      <span className="approval-info-value">
                        {aiRequest.approvedQuotaPeriod === 'daily'
                          ? t('approvalDetail.aiGrantQuotaPeriodDaily')
                          : t('approvalDetail.aiGrantQuotaPeriodMonthly')}
                      </span>
                    </div>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.aiGrantEffectiveType')}</span>
                      <span className="approval-info-value">
                        <Tag color={aiRequest.quotaEffectiveType === 'temporary' ? 'orange' : 'green'}>
                          {aiRequest.quotaEffectiveType === 'temporary'
                            ? t('approvalDetail.aiGrantEffectiveTemporary')
                            : t('approvalDetail.aiGrantEffectivePermanent')}
                        </Tag>
                      </span>
                    </div>
                    {aiRequest.quotaExpireAt && (
                      <div className="approval-info-item">
                        <span className="approval-info-label">{t('approvalDetail.aiGrantExpireAt')}</span>
                        <span className="approval-info-value">{aiRequest.quotaExpireAt}</span>
                      </div>
                    )}
                  </>
                )}
                {aiRequest.approverName && (
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalCenter.colApprover')}</span>
                    <span className="approval-info-value">{aiRequest.approverName}</span>
                  </div>
                )}
                {aiRequest.approvedAt && (
                  <div className="approval-info-item">
                    <span className="approval-info-label">{t('approvalDetail.applyDate')}</span>
                    <span className="approval-info-value">{aiRequest.approvedAt}</span>
                  </div>
                )}
                {aiRequest.approveRemark && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('approvalDetail.commentTitle')}</span>
                    <span className="approval-info-value">{aiRequest.approveRemark}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 系統權限申請：申请内容（系统 + 使用场景 + 期限 + 参考角色 + 诉求） */}
          {isSystemAccessType(type) && saRequest && (
            <div className="approval-section">
              {renderSectionTitle(
                <SafetyCertificateOutlined style={{ fontSize: 14, color: 'var(--info)' }} />,
                t('approvalDetail.saInfoTitle'),
                'blue',
              )}
              <div className="approval-info-grid">
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('systemAccessApply.targetSystem')}</span>
                  <span className="approval-info-value">
                    <Tag color="blue" style={{ margin: 0 }}>{saRequest.systemName || saRequest.systemCode}</Tag>
                  </span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('systemAccessApply.department')}</span>
                  <span className="approval-info-value">{saRequest.deptName || '--'}</span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.saDuration')}</span>
                  <span className="approval-info-value">
                    {getDurationLabel(t, saRequest.durationType, saRequest.durationUntil)}
                  </span>
                </div>
                <div className="approval-info-item">
                  <span className="approval-info-label">{t('approvalDetail.saPreferredRole')}</span>
                  <span className="approval-info-value">
                    {saRequest.preferredRoleName
                      ? <Tag color="orange" style={{ margin: 0 }}>{saRequest.preferredRoleName}</Tag>
                      : t('approvalDetail.saPreferredRoleNone')}
                  </span>
                </div>
                {saRequest.scenarios.length > 0 && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('approvalDetail.saScenarios')}</span>
                    <span className="approval-info-value">
                      {saRequest.scenarios.map((code) => (
                        <Tag key={code} color="geekblue" style={{ marginRight: 4, marginBottom: 4 }}>
                          {getScenarioLabel(t, code)}
                        </Tag>
                      ))}
                    </span>
                  </div>
                )}
                <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                  <span className="approval-info-label">{t('approvalDetail.saReason')}</span>
                  <span className="approval-info-value">{saRequest.reason || '--'}</span>
                </div>
                {/* 2026-10 前的旧单采集过勾选菜单：保留只读展示（那是当时真实的申请事实），新单不渲染 */}
                {saRequest.requestedMenus.length > 0 && (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('approvalDetail.saRequestedMenus')}</span>
                    <span className="approval-info-value">
                      {saRequest.requestedMenus.map((menu) => (
                        <Tag key={menu.menuKey} color="default" style={{ marginRight: 4, marginBottom: 4 }}>
                          {/* 入库的是申请当时的菜单名快照（中文），英文界面要过全局取名入口才能译出来 */}
                          {translateMenuName(menu.menuKey, menu.name || menu.menuKey)}
                        </Tag>
                      ))}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 系統權限申請：审批操作區（指定授权角色，通过即绑定）；申请单没 load 成功时不渲染，
              否则只会给出一句误导的「尚无授权角色」 */}
          {isSystemAccessType(type) && isPending && saRequest && (
            <SystemAccessApprovalPanel
              options={saGrantOptions}
              denied={saGrantDenied}
              value={saGrantRoleId}
              onChange={setSaGrantRoleId}
              systemName={saRequest?.systemName || saRequest?.systemCode || ''}
            />
          )}

          {/* 系統權限申請：授权结果（已审结后回看：绑了哪个角色、谁批的、什么时候生效） */}
          {isSystemAccessType(type) && !isPending && saRequest && (
            <div className="approval-section">
              {renderSectionTitle(
                <CheckCircleOutlined style={{ fontSize: 14, color: 'var(--success)' }} />,
                t('approvalDetail.saResultTitle'),
                'green',
              )}
              <div className="approval-info-grid">
                {saRequest.grantStatus === 'granted' ? (
                  <>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.saGrantedRole')}</span>
                      <span className="approval-info-value">
                        <Tag color="green" style={{ margin: 0 }}>{saRequest.grantTargetName || '--'}</Tag>
                      </span>
                    </div>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.saGrantedAt')}</span>
                      <span className="approval-info-value">{saRequest.grantedAt || '--'}</span>
                    </div>
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalCenter.colApprover')}</span>
                      <span className="approval-info-value">{saRequest.grantedBy || '--'}</span>
                    </div>
                    {/* 权限有效期是申请人最关心的一件事：到期的会被作业自动收回，必须在这里看出来，
                        不能只给一个「已授权」让人以为永久有效 */}
                    <div className="approval-info-item">
                      <span className="approval-info-label">{t('approvalDetail.saValidity')}</span>
                      <span className="approval-info-value">
                        {saRequest.revokeStatus === 'revoked' && (
                          <Tag color="default" style={{ margin: 0 }}>{t('approvalDetail.saRevokedTag')}</Tag>
                        )}
                        {saRequest.revokeStatus === 'kept' && (
                          <Tag color="blue" style={{ margin: 0 }}>{t('approvalDetail.saKeptTag')}</Tag>
                        )}
                        {saRequest.revokeStatus !== 'revoked' && saRequest.revokeStatus !== 'kept' && (
                          <Tag color="green" style={{ margin: 0 }}>
                            {getDurationLabel(t, saRequest.durationType, saRequest.durationUntil)}
                          </Tag>
                        )}
                        {saRequest.revokeStatus === 'revoked' && saRequest.revokedAt && (
                          <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-3)' }}>
                            {t('approvalDetail.saRevokedAt')}: {saRequest.revokedAt}
                          </span>
                        )}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="approval-info-item" style={{ gridColumn: '1 / -1' }}>
                    <span className="approval-info-label">{t('approvalDetail.saGrantNone')}</span>
                    <span className="approval-info-value">
                      {saRequest.status === 'rejected'
                        ? (saRequest.rejectReason || t('approvalDetail.saGrantNoneRejected'))
                        : t('approvalDetail.saGrantNoneCancelled')}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 採購申請類型：採購明細表格 */}
          {type === 'oa_purchase' && data.purchaseItems && data.purchaseItems.length > 0 && (
            <div className="approval-section">
              {renderSectionTitle(<ShoppingCartOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />, '採購明細')}
              <Table
                size="small"
                pagination={false}
                scroll={{ x: 'max-content' }}
                dataSource={data.purchaseItems.map((item, i) => ({ ...item, key: i }))}
                columns={[
                  { title: '序號', width: 60, render: (_: unknown, __: unknown, i: number) => i + 1 },
                  { title: '資產分類', dataIndex: 'categoryName', key: 'categoryName', width: 100, render: (v: string) => v || '--' },
                  { title: '资产品牌', dataIndex: 'brandName', key: 'brandName', width: 80, render: (v: string) => v || '--' },
                  { title: '資產名稱', dataIndex: 'modelName', key: 'modelName', width: 140, render: (v: string) => v || '--' },
                  { title: '參數信息', dataIndex: 'params', key: 'params', width: 260, render: (v: Record<string, string> | undefined) => {
                    if (!v || Object.keys(v).length === 0) return '--'
                    const entries = Object.entries(v).filter(([, val]) => val && val !== 'undefined')
                    if (entries.length === 0) return '--'
                    return <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{entries.map(([k, val]) => `${paramLabelMap[k] || k}: ${val}`).join(', ')}</span>
                  }},
                  { title: '數量', dataIndex: 'qty', key: 'qty', width: 70, align: 'right', render: (v: number) => v ?? '--' },
                  { title: '備註', dataIndex: 'remark', key: 'remark', width: 120, render: (v: string) => v || '--' },
                ]}
              />
            </div>
          )}

          {/* 相关凭证 */}
          <div className="approval-section">
            {renderSectionTitle(<FileImageOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />, t('approvalDetail.documents'))}
            <div className="approval-documents">
              {data.documents?.map((doc, i) => renderDocument(doc, i))}
            </div>
          </div>

          {/*
            系統權限申請凭证：存的是 base64 Data URL，直接给可预览的缩图而不是一个图标。
            共用的「相关凭证」区只能渲染图标（它的 documents 不带内容），权限申请单里审批人
            需要真看到附件才能判断理由是否成立，故单独渲染一区。
          */}
          {isSystemAccessType(type) && saRequest && saRequest.attachments.length > 0 && (
            <div className="approval-section">
              {renderSectionTitle(
                <FileImageOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />,
                t('systemAccessApply.attachmentSection'),
              )}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {saRequest.attachments.map((item, index) => (
                  item.type === 'pdf' ? (
                    <button
                      key={`${item.name}_${index}`}
                      type="button"
                      onClick={() => setSaPreview(item)}
                      style={{
                        width: 96, height: 96, border: '1px solid #e8e8e8', borderRadius: 8, background: 'var(--surface-3)',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                        cursor: 'pointer', gap: 4,
                      }}
                      aria-label={`${t('approvalDetail.saPreviewAria')} ${item.name}`}
                    >
                      <FilePdfOutlined style={{ fontSize: 28, color: '#e53935' }} />
                      <span style={{
                        fontSize: 10, color: 'var(--text-hint)', maxWidth: 84,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{item.name}</span>
                    </button>
                  ) : (
                    <div key={`${item.name}_${index}`} style={{ textAlign: 'center' }}>
                      <Image
                        src={item.dataUrl}
                        alt={item.name}
                        width={96}
                        height={96}
                        style={{ objectFit: 'cover', borderRadius: 8, border: '1px solid #e8e8e8' }}
                      />
                      <div style={{
                        fontSize: 10, color: 'var(--text-hint)', maxWidth: 96,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{item.name}</div>
                    </div>
                  )
                ))}
              </div>
            </div>
          )}

          {/* 备注信息 / 採購事由（AI 申請的用途說明已在 AI 申請資訊中展示，系統權限申請的申请说明同理，此處不重複） */}
          {type !== 'ai_access' && !isSystemAccessType(type) && (
          <div className="approval-section">
            {renderSectionTitle(<FileTextOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />, type === 'oa_purchase' ? '採購事由' : t('approvalDetail.notesTitle'))}
            <div className="approval-notes">{data.notes}</div>
          </div>
          )}

          {/* 审批意见 */}
          <div className="approval-section">
            {renderSectionTitle(<ExclamationCircleOutlined style={{ fontSize: 14, color: 'var(--text-3)' }} />, t('approvalDetail.commentTitle'))}
            <Input.TextArea
              rows={3}
              placeholder={t('approvalDetail.commentPlaceholder')}
              maxLength={200}
              showCount
              value={approvalComment}
              onChange={(e) => setApprovalComment(e.target.value)}
            />
          </div>
        </div>

        {/* 右侧审批流 */}
        <div className="approval-detail-right">
          <div className="approval-timeline-title">{t('approvalCenter.flowSection')}</div>
          <div className="approval-timeline">
            {data.timeline.map((item, index) => (
              <div key={index} className={`approval-timeline-item approval-timeline-item--${item.status}`}>
                <div className="approval-timeline-dot" />
                <div className="approval-timeline-content">
                  <div className="approval-timeline-header">
                    <span className="approval-timeline-node">{timelineNodeMapKeys[item.node] ? t(timelineNodeMapKeys[item.node]) : item.node}</span>
                    <span className="approval-timeline-time">{item.time}</span>
                  </div>
                  {item.approvers?.length ? (
                    <div style={{ fontSize: 12, color: 'var(--text-body)', lineHeight: 2, marginTop: 4 }}>
                      {/* 多人審批：最多展示 3 人，超出顯示 +N 點擊查看 */}
                      {item.approvers.slice(0, 3).map((a, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span>{a.status === 'skipped' ? <s style={{ color: '#bbb' }}>{a.name}</s> : a.name}</span>
                          {renderStatusTag(a.status === 'skipped' ? 'pending' : a.status)}
                          <span style={{ color: 'var(--text-hint)', fontSize: 11 }}>{a.time || '--'}</span>
                        </div>
                      ))}
                      {item.approvers.length > 3 && (
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, height: 22, fontSize: 12 }}
                          onClick={() => setViewApprovers({
                            nodeName: timelineNodeMapKeys[item.node] ? t(timelineNodeMapKeys[item.node]) : item.node,
                            approvers: item.approvers!,
                          })}
                        >
                          +{item.approvers.length - 3}
                        </Button>
                      )}
                      {/* 審批規則標識：會簽=需全部審批人通過 / 或簽=任一人通過即可 */}
                      {item.approvers.length > 1 && item.approvalRule && (
                        <div style={{ marginTop: 2 }}>
                          <Tag color={item.approvalRule === 'all' ? 'orange' : 'blue'} style={{ fontSize: 11 }}>
                            {item.approvalRule === 'all' ? t('approvalCenter.ruleAll') : t('approvalCenter.ruleAny')}
                          </Tag>
                        </div>
                      )}
                      <div className="approval-timeline-status" style={{ marginTop: 4 }}>
                        {renderStatusTag(item.status)}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="approval-timeline-info">
                        {item.status === 'submitted' ? t('approvalCenter.colApplicant') : t('approvalCenter.colApprover')}：{item.approver}
                      </div>
                      <div className="approval-timeline-status">
                        {renderStatusTag(item.status)}
                      </div>
                    </>
                  )}
                  {item.comment && (
                    <div className="approval-timeline-comment">
                      <span className="approval-timeline-comment-label">{t('approvalDetail.commentTitle')}：</span>
                      {item.comment}
                    </div>
                  )}
                  {item.rejectReason && (
                    <div className="approval-timeline-reject">
                      <span className="approval-timeline-reject-label">{t('approvalCenter.rejectReasonTitle')}：</span>
                      {item.rejectReason}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 底部操作栏 */}
      <div className="approval-detail-footer">
        <Button onClick={() => navigate(-1)}>{t('common.back')}</Button>
        {canRevoke && (
          <Button icon={<UndoOutlined />} onClick={handleRevoke}>{t('approvalDetail.revoke')}</Button>
        )}
        {isPending && isCurrentApprover && (
          <>
            {/* 前端流程審批角色權限提示（贈送、AI 申請） */}
            {(type === 'gift' || type === 'ai_access') && (() => {
              const localRecord = getApprovalRecordByFlowNo(flowNo)
              if (!localRecord) return null
              const requiredRole = getRequiredApprovalRole(localRecord)
              if (!requiredRole) return null
              const nodeName = APPROVAL_NODE_LABELS[requiredRole] || requiredRole
              // 检查当前用户是否有该角色
              let hasRole = false
              try {
                const info = JSON.parse(localStorage.getItem('user_info') || '{}')
                if (info.role === 'admin') hasRole = true
                else hasRole = (info.functionRoleCodes || []).includes(requiredRole)
              } catch { /* ignore */ }
              return (
                <Tag color={hasRole ? 'green' : 'red'} style={{ marginRight: 4 }}>
                  當前節點：{nodeName}{hasRole ? ' ✓' : ' ✗'}
                </Tag>
              )
            })()}
            <Button type="primary" loading={submitting} onClick={handleApprove}>{t('approvalCenter.statusApproved')}</Button>
            <Button danger loading={submitting} onClick={handleReject}>{t('approvalCenter.statusRejected')}</Button>
          </>
        )}
      </div>

      {/* 撤销确认弹窗 */}
      <Modal
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{t('approvalCenter.cancelTitle')}</span>
            <Button type="link" size="small" onClick={() => setShowRevokeModal(false)} style={{ padding: 0 }}>{t('approvalDetail.close')}</Button>
          </div>
        }
        open={showRevokeModal}
        onCancel={() => setShowRevokeModal(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <Button onClick={() => setShowRevokeModal(false)}>{t('common.cancel')}</Button>
            <Button type="primary" loading={submitting} onClick={handleRevokeConfirm}>{t('approvalDetail.confirmCancel')}</Button>
          </div>
        }
        width={440}
        centered
      >
        <div className="revoke-modal-content">
          <div className="revoke-modal-icon">
            <ExclamationCircleOutlined />
          </div>
          <div className="revoke-modal-question">{t('approvalDetail.revokeQuestion')}</div>
          <div className="revoke-modal-warning">{t('approvalDetail.revokeWarning')}</div>
        </div>
      </Modal>

      {/* 刪除確認彈窗 */}
      <Modal
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>確認刪除</span>
            <Button type="link" size="small" onClick={() => setShowDeleteModal(false)} style={{ padding: 0 }}>{t('approvalDetail.close')}</Button>
          </div>
        }
        open={showDeleteModal}
        onCancel={() => setShowDeleteModal(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <Button onClick={() => setShowDeleteModal(false)}>{t('common.cancel')}</Button>
            <Button danger onClick={handleDeleteConfirm}>確認刪除</Button>
          </div>
        }
        width={440}
        centered
      >
        <div className="revoke-modal-content">
          <div className="revoke-modal-icon">
            <ExclamationCircleOutlined />
          </div>
          <div className="revoke-modal-question">確認刪除此草稿？</div>
          <div className="revoke-modal-warning">刪除後將無法恢復，請謹慎操作！</div>
        </div>
      </Modal>

      {/* 驳回弹窗 */}
      <Modal
        title={t('approvalDetail.rejectTitle')}
        open={showRejectModal}
        onCancel={() => setShowRejectModal(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <Button onClick={() => setShowRejectModal(false)}>{t('common.cancel')}</Button>
            <Button danger loading={submitting} onClick={handleRejectConfirm} disabled={!rejectReason.trim()}>{t('approvalDetail.confirmReject')}</Button>
          </div>
        }
        width={480}
      >
        <div style={{ padding: '16px 0' }}>
          <div style={{ marginBottom: 8, fontWeight: 500 }}>{t('approvalCenter.rejectReasonTitle')} <span style={{ color: '#E53935' }}>*</span></div>
          <Input.TextArea
            rows={4}
            placeholder={t('approvalCenter.rejectPlaceholder')}
            maxLength={200}
            showCount
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </div>
      </Modal>

      {/* 查看全部審批人（多人審批時時間軸僅展示前 3 人） */}
      <Modal
        title={viewApprovers ? `${t('approvalCenter.approverListTitle')} - ${viewApprovers.nodeName}` : t('approvalCenter.approverListTitle')}
        open={!!viewApprovers}
        onCancel={() => setViewApprovers(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button onClick={() => setViewApprovers(null)}>{t('common.cancel')}</Button>
          </div>
        }
        width={520}
        centered
      >
        {viewApprovers && (
          <div style={{ padding: '8px 0' }}>
            {viewApprovers.approvers.map((a, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 0',
                  borderBottom: i < viewApprovers.approvers.length - 1 ? '1px solid var(--border-2)' : 'none',
                }}
              >
                <span style={{ flex: 1 }}>{a.status === 'skipped' ? <s style={{ color: '#bbb' }}>{a.name}</s> : a.name}</span>
                {renderStatusTag(a.status === 'skipped' ? 'pending' : a.status)}
                <span style={{ color: 'var(--text-hint)', fontSize: 12, minWidth: 130, textAlign: 'right' }}>{a.time || '--'}</span>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* 系統權限申請：PDF 凭证预览（data: URL 不能顶层导航，用 iframe 内嵌） */}
      <Modal
        open={!!saPreview}
        title={saPreview?.name}
        footer={null}
        width={860}
        onCancel={() => setSaPreview(null)}
        destroyOnClose
      >
        {saPreview && (
          <iframe
            title={saPreview.name}
            src={saPreview.dataUrl}
            style={{ width: '100%', height: '70vh', border: 'none' }}
          />
        )}
      </Modal>
    </div>
  )
}
