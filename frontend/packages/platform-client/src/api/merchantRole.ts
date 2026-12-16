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
  /** 有译文时用；缺省时回落到后端 sys_menu.name（繁體真值），不硬造键 */
  labelKey?: string
  /** 后端菜单名兜底（sys_menu.name） */
  name: string
  actions: string[]
  /** 菜单归属系统：表单按此分区 */
  system: MerchantGrantSystem
}

/** 商家侧可授系统（与后端 RoleScopes.MERCHANT_GRANTABLE_SYSTEMS 逐字一致） */
export type MerchantGrantSystem = 'seller'

/**
 * 默認授權可選菜單（商家权限配置·授权中心可授范围）。
 * <p>2026-12-14 用户定版：这里配置的员工**只登录店鋪經營**，可授面只剩 seller 一个系统。
 * 外賣/團購/超市三个业务系统与商家中台都已移出——前三个由平台运营维护，后者是平台治理面。
 * <p>actions 与 sys_menu.actions 对齐（细项到「商家授权中心」调）；name 取后端菜单名做兜底，
 * 分组标题复用 portal:systems.* 已有五语译文，不新增键。
 */
export const MERCHANT_AUTH_OPTIONS: MerchantAuthOption[] = [
  // ── 店鋪經營（2026-12-14 用户定版：这里配置的员工只登录店鋪經營，可授面只剩这一个系统）──
  { value: 'promotion-sales-config', name: '店鋪隨心推', actions: ['view', 'create', 'export'], system: 'seller' },
  { value: 'promotion-report-overview', name: '數據概覽', actions: ['view', 'export'], system: 'seller' },
  { value: 'promotion-report-order', name: '訂單效果報表', actions: ['view', 'export'], system: 'seller' },
  { value: 'promotion-report-compare', name: '推薦類型對比', actions: ['view', 'export'], system: 'seller' },
]

/**
 * 分组标题：复用门户已有的系统名译文（带 ns 前缀，跨命名空间必须显式写）。
 * <p>键必须取门户目录的 merchantWorkbench，不能写系统编码 seller：sys_menu.system_code='seller'
 * 在门户展示体系里由 portalSystems.getPortalSystemKey 映射到 PortalSystemKey='merchantWorkbench'，
 * 语言包只有 portal.systems.merchantWorkbench.name。写成 seller 查不到译文，i18next 原样回显键名，
 * 商家授权中心的「業務系統」列表因此显示成参数名（2026-12-16 用户实测）。
 */
export const MERCHANT_AUTH_SYSTEM_LABEL_KEY: Record<MerchantGrantSystem, string> = {
  seller: 'portal:systems.merchantWorkbench.name',
}

/**
 * 授权菜单按系统分组（表单下拉的分组真值）。
 * <p>目前只有店鋪經營一组；保留分组结构是为了后续再放开系统时不必改调用方。
 */
export const AUTH_OPTION_GROUPS = (['seller'] as const).map(system => ({
  system,
  labelKey: MERCHANT_AUTH_SYSTEM_LABEL_KEY[system],
  options: MERCHANT_AUTH_OPTIONS.filter(option => option.system === system),
}))

/** menuKey → i18n key（列表渲染「默認授權」用，缺映射时回退后端菜单名） */
export const MERCHANT_AUTH_LABEL_KEY: Record<string, string> = Object.fromEntries(
  MERCHANT_AUTH_OPTIONS.filter(option => option.labelKey).map(option => [option.value, option.labelKey as string]),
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

/**
 * 新增/编辑请求（商家角色管理页）。
 * <p>grants 可选：批次6 第二步拆锚点后，角色管理只建角色基本信息，
 * 「能看哪些菜单」由商家授权中心单独保存（saveMerchantRoleGrants）。
 */
export interface MerchantRolePayload {
  name: string
  description?: string
  status?: number
  grants?: MerchantRoleGrant[]
}

/**
 * 商家授权中心：角色下拉（只含启用中的集团角色，不含授权明细）。
 * <p>不复用 fetchMerchantRoles：那个端点锚在「商家角色管理」上，
 * 只被授了授权中心的人拿不到它——两个页面各自有锚点才不会互相越权。
 */
export async function fetchMerchantRoleOptions() {
  return request.get<unknown, MerchantRoleItem[]>('/merchant-roles/options')
}

/** 读取某角色的现有授权（回显） */
export async function fetchMerchantRoleGrants(id: number) {
  return request.get<unknown, MerchantRoleItem>(`/merchant-roles/${id}/grants`)
}

/** 保存某角色的菜单授权 */
export async function saveMerchantRoleGrants(id: number, grants: MerchantRoleGrant[]) {
  return request.put<unknown, MerchantRoleItem>(`/merchant-roles/${id}/grants`, grants)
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
