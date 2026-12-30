/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
/**
 * 商家端导航树的纯逻辑（树遍历 / 路径解析 / 默认落地页）。
 * <p>与 MerchantSidebar 分开：组件文件只导出组件，react-refresh 才能保住热更新状态；
 * 也让这套裁剪规则能被用例直接调用，而不必先渲染组件。
 * <p>口径与后端一致：商家只允许出现 seller 系统的菜单（RoleScopes.MERCHANT_GRANTABLE_SYSTEMS），
 * 后端已按角色实授裁剪，这里再挡一道，防止将来放开可授面时商家侧栏凭空多出别的系统入口。
 */
import { translateMenuName } from '@/i18n/menuNameEn'
import { resolveMenuPath } from '@/constants/menuDataSource'
import type { MenuVO } from '@/api/menu'

/** 商家侧当前系统的展示名兜底（菜单树不带系统名，取门户目录的繁体真值） */
export const MERCHANT_SYSTEM_SOURCE = { code: 'seller', name: '商家經營系統' }

/** 商家可进入的系统编码（与后端 RoleScopes.MERCHANT_GRANTABLE_SYSTEMS 同口径） */
const MERCHANT_SYSTEM_CODES = new Set(['seller'])

/** 后端 icon 未配置时的兜底图标名（均已在 MenuIcon 注册，与平台侧栏 keyToIcon 同值） */
const FALLBACK_ICON_NAMES: Record<string, string> = {
  'promotion-sales-group': 'ThunderboltOutlined',
  'promotion-sales-config': 'ShoppingFilled',
  'promotion-sales-insights': 'FundOutlined',
  'promotion-report-overview': 'DashboardOutlined',
  'promotion-report-order': 'LineChartOutlined',
  'promotion-report-compare': 'PieChartOutlined',
  'promotion-report-group': 'BarChartOutlined',
}

/** 组件无关的菜单节点：图标以名字传递，由侧栏交给 renderMenuIcon 解析 */
export interface MerchantMenuNode {
  key: string
  label: string
  iconName: string
  children?: MerchantMenuNode[]
}

export interface BuiltMerchantMenu {
  items: MerchantMenuNode[]
  /** menuKey → 路由路径 */
  pathByKey: Map<string, string>
  /** menuKey → 父级 menuKey（选中项自动展开用） */
  parentByKey: Map<string, string | null>
  /** 第一个可跳转的叶子路径：作为商家端默认首页 */
  firstPath: string | null
}

/** 把后端菜单树转成可渲染结构，同时回收路径与父子关系 */
export function buildMerchantMenu(nodes: MenuVO[]): BuiltMerchantMenu {
  const pathByKey = new Map<string, string>()
  const parentByKey = new Map<string, string | null>()
  let firstPath: string | null = null

  const walk = (list: MenuVO[], parent: string | null): MerchantMenuNode[] => list
    .filter(node => node.status === 1)
    .filter(node => !node.systemCode || MERCHANT_SYSTEM_CODES.has(node.systemCode))
    .map(node => {
      const children = node.children?.length ? walk(node.children, node.menuKey) : []
      const path = resolveMenuPath(node)
      parentByKey.set(node.menuKey, parent)
      if (path) pathByKey.set(node.menuKey, path)
      // 既不能跳转又没有子项的节点（目录被裁空）留着只会是一个点不开的空壳
      if (!children.length && !path) return null
      if (!children.length && !firstPath) firstPath = path
      return {
        key: node.menuKey,
        label: translateMenuName(node.menuKey, node.name, node.nameEn),
        iconName: node.icon || FALLBACK_ICON_NAMES[node.menuKey] || 'ShopOutlined',
        ...(children.length ? { children } : {}),
      } as MerchantMenuNode
    })
    .filter((item): item is MerchantMenuNode => item !== null)

  return { items: walk(nodes, null), pathByKey, parentByKey, firstPath }
}

/** 商家端默认落地页：取实授菜单的第一个可跳转项，一个都没有时回落到廣告投放 */
export function resolveFirstMenuPath(nodes: MenuVO[]): string {
  return buildMerchantMenu(nodes).firstPath ?? '/promotion-sales-config'
}
