/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 角色状态（sys_role.status 同口径：1=啓用 0=停用） */
export const MERCHANT_ROLE_STATUS = {
  DISABLED: 0,
  ENABLED: 1,
} as const

/**
 * 默認授權可選菜單（集團側角色可授的范围）。
 * <p>value 必须是 sys_menu.menu_key 且 system_code 在后端白名单
 * {@code RoleScopes.MERCHANT_GRANTABLE_SYSTEMS}（= merchant + seller）内，后端按同一份菜单表校验；
 * actions 是该菜单的默认授予动作（细项到「授權中心」调），二者与后端迁移
 * iam:merchant-role-scope-v1.0 / iam:merchant-role-grant-scope-v1 回填的 sys_menu.actions 保持一致。
 * <p>存 labelKey 不存文案：模块级常量拿不到 t()，硬编码中文会绕过六语翻译。
 * <p>为什么含 seller：集团角色/门店账号的最终用途是控制商家能否登录店鋪經營系統并看到菜单，
 * 只让授 merchant 菜单会让授权面与实际使用面不相交。
 */
export interface MerchantAuthOption {
  value: string
  labelKey: string
  actions: string[]
  /** 菜单归属系统：表单按此分区，避免把平台侧菜单混进商家授权面 */
  system: 'merchant' | 'seller'
}

export const MERCHANT_AUTH_OPTIONS: MerchantAuthOption[] = [
  { value: 'merchant-group-list', labelKey: 'authGroupList', actions: ['view'], system: 'merchant' },
  { value: 'store-info-list', labelKey: 'authStoreInfo', actions: ['view', 'edit', 'export'], system: 'merchant' },
  { value: 'contract-list', labelKey: 'authContract', actions: ['view', 'create', 'export', 'terminate'], system: 'merchant' },
  { value: 'brand-list', labelKey: 'authBrand', actions: ['view', 'create', 'edit', 'delete'], system: 'merchant' },
  { value: 'merchant-settle-list', labelKey: 'settleTitle', actions: ['view', 'copy', 'follow'], system: 'merchant' },
  { value: 'merchant-unsettled-list', labelKey: 'unsettledTitle', actions: ['view', 'edit', 'delete'], system: 'merchant' },
  { value: 'merchant-feedback-list', labelKey: 'authFeedback', actions: ['view', 'handle'], system: 'merchant' },
  // 店鋪經營系統（商家登录后实际使用的自助面）
  { value: 'promotion-sales-config', labelKey: 'authSalesConfig', actions: ['view', 'create', 'export'], system: 'seller' },
  { value: 'promotion-report-overview', labelKey: 'authReportOverview', actions: ['view', 'export'], system: 'seller' },
  { value: 'promotion-report-order', labelKey: 'authReportOrder', actions: ['view', 'export'], system: 'seller' },
  { value: 'promotion-report-compare', labelKey: 'authReportCompare', actions: ['view', 'export'], system: 'seller' },
]

/** 授权分区标题键（按系统分组展示，不混排） */
export const MERCHANT_AUTH_SYSTEM_LABEL_KEY: Record<MerchantAuthOption['system'], string> = {
  merchant: 'authGroupMerchant',
  seller: 'authGroupSeller',
}

/**
 * 授权菜单按系统分组（表单下拉的分组真值）。
 * <p>顺序固定 merchant → seller：商家中台是“平台维护商家档案”，店铺经营是“商家自己登录用的”，
 * 分组而不是平铺是为了让运营看得出本次到底授到了哪个系统。
 */
export const AUTH_OPTION_GROUPS = (['merchant', 'seller'] as const).map(system => ({
  system,
  labelKey: MERCHANT_AUTH_SYSTEM_LABEL_KEY[system],
  options: MERCHANT_AUTH_OPTIONS.filter(option => option.system === system),
}))

/** menuKey → i18n key（列表渲染「默認授權」用，缺映射时回退后端菜单名） */
export const MERCHANT_AUTH_LABEL_KEY: Record<string, string> = Object.fromEntries(
  MERCHANT_AUTH_OPTIONS.map(option => [option.value, option.labelKey]),
)

/** 单个已授权菜单 */
export interface MerchantRoleAuthMenu {
  menuKey: string
  menuName?: string
  /** 菜单归属系统（merchant / seller） */
  systemCode?: string
  actions: string[]
}

/** 集團權限角色（复用 sys_role，作用域 role_scope=2） */
export interface MerchantRoleItem {
  id: number
  name: string
  code?: string
  description?: string
  status: number
  createdAt?: string
  userCount: number
  authMenus: MerchantRoleAuthMenu[]
}

/** 菜单授权项 */
export interface MerchantRoleGrant {
  menuKey: string
  actions: string[]
}

/** 新增/编辑请求 */
export interface MerchantRolePayload {
  name: string
  description?: string
  status?: number
  grants: MerchantRoleGrant[]
}

/** 查询集團側角色列表 */
export async function fetchMerchantRoles(keyword?: string) {
  return request.get<unknown, MerchantRoleItem[]>('/merchant-roles', { params: { keyword } })
}

/** 查询角色明细 */
export async function fetchMerchantRole(id: number) {
  return request.get<unknown, MerchantRoleItem>(`/merchant-roles/${id}`)
}

/** 新增角色 */
export async function createMerchantRole(payload: MerchantRolePayload) {
  return request.post<unknown, MerchantRoleItem>('/merchant-roles', payload)
}

/** 编辑角色 */
export async function updateMerchantRole(id: number, payload: MerchantRolePayload) {
  return request.put<unknown, MerchantRoleItem>(`/merchant-roles/${id}`, payload)
}

/** 停用/启用角色 */
export async function setMerchantRoleStatus(id: number, status: number) {
  return request.put<unknown, MerchantRoleItem>(`/merchant-roles/${id}/status`, null, { params: { status } })
}
