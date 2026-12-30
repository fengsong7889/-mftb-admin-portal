import i18n from 'i18next'

/**
 * 菜单 key → 英文名称 兼容兜底映射表
 *
 * 英文名称的真值源已收敛为后端 sys_menu.name_en（菜单树接口 nameEn 字段, 「菜單配置」页可编辑）,
 * 本表仅在 DB 未配置 name_en 时兜底, 新增菜单不应再往这里添加, 请补齐 DB name_en。
 */
export const MENU_NAME_EN: Record<string, string> = {
  // 首頁
  'home': 'Home',
  // 商戶集團管理
  'merchant_group': 'Merchant Group',
  'merchant-group-list': 'Group Management',
  'store-list': 'Store Management',
    'store-delivery': 'Delivery Stores',
    'store-groupbuy': 'In-Store (Group Buy) Stores',
  // 商家推广工具
  'merchant_promotion': 'Merchant Promotion Tools',
  'promotion-dashboard': 'Dashboard',
  'promotion-algorithm': 'Algorithm Library',
  'promotion-slot-config': 'Feed Strategy',
  'promotion-waterfall': 'Sales Pricing',
  'gift-manage': 'Gift Management',
  'gift-detail': 'Promotion Gifts',
  'gift-consume-detail': 'Consumption Details',
  'ad-sales': 'Ad Placement',
  'promotion-word-library': 'Recommendation Algorithm Library',
  // 流量沙盤
  'traffic-sandbox': 'Experiment Sandbox',
  'waterfall-simulation': 'Waterfall Simulation',
  'algorithm-simulation': 'Algorithm Simulation',
  'merchant-score-insight': 'Merchant Weighted Score',
  'merchant-promotion-diagnose': 'Promotion Diagnosis',
  // 推广通（后端 menu_key：promotion_tool）
  'promotion_tool': 'Promotion Pass',
  'promotion-sales-config': 'Store Promotion',
  'promotion-report-group': 'Report Analysis',
  'promotion-report-overview': 'Overview',
  'promotion-report-order': 'Order Report',
  'promotion-report-compare': 'Type Comparison',
  // 搜索管理
  'search': 'Search Management',
  'search-config-new': 'Search Config',
  'global-config': 'Global Config',
  'channel-strategy': 'Dimension Strategy',
  'search-guide': 'Search Guide',
  'hint-config': 'Hint Config',
  'hot-search-config': 'Hot Search Config',
  'search-weight-config': 'Weight Control',
  'search-library': 'Search Library',
  'word-segmentation': 'Word Segmentation',
  'synonym-config': 'Synonym Library',
  'hot-search-library': 'Hot Search Library',
  'stop-words': 'Stop Words',
  'search-verify-group': 'Verification',
  'search-verify': 'Search Verify',
  'hint-verify': 'Hint Verify',
  'hot-search-verify': 'Hot Search Verify',
  'report': 'Reports',
  'hint-report': 'Hint Report',
  'hot-search-report': 'Hot Search Report',
  // 財務管理
  'finance': 'Finance',
  'promotion': 'Promotion Funds',
  'account-balance': 'Account Balance',
  'consume-risk': 'Consumption Risk',
  'batch-query': 'Batch Query',
  'detail-query': 'Detail Query',
  'merchant-reconcile': 'Merchant Reconciliation',
  'writeoff-reconcile': 'Write-off Reconciliation',
  'debt-reconcile': 'Debt Reconciliation',
  'approval': 'Approval Management',
  'approval-center': 'Approval Center',
  // 集團人事
  'hr': 'Group HR',
  'employee-management': 'Employee Management',
  'hr-profile': 'Employee Profile',
  'hr-lifecycle': 'Employee Lifecycle',
  'hr-config': 'HR Config',
  'hr-onboarding': 'Onboarding',
  'hr-regularization': 'Regularization',
  'hr-transfer': 'Transfer',
  'hr-dimission': 'Dimission',
  'ess-center': 'Employee Self-Service',
  'ess-leave': 'My Leave',
  'ess-requests': 'My Requests',
  'ess-profile': 'My Profile',
  'ess-certificate': 'Certificates',
  'hr-certificate': 'Certificate Issuance',
  'perf-center': 'Performance',
  'hr-perf-admin': 'Cycles & Plans',
  'hr-perf-review': 'Review Workbench',
  'hr-perf-calibration': 'Calibration & Confirm',
  'ess-performance': 'My Performance',
  'perf-report-center': 'Performance Reports',
  'hr-perf-ledger': 'Result Ledger',
  'hr-perf-audit': 'Calibration Trail',
  'hr-perf-appeal': 'Appeals',
  'hr-leave': 'Leave Requests',
  'hr-leave-quota': 'Leave Balances',
  'hr-dict': 'HR Dictionary',
  'contract-ledger': 'Contract Ledger',
  'org-center': 'Organization Management',
  'org-structure': 'Department Structure',
  'position-management': 'Position',
  'login-log': 'Employee Activity',
  // 到店業務(團購)
  'group-purchase': 'In-Store Business (Group Buy)',
  'group-purchase-dashboard': 'Flash Sale Overview',
  'flash-sale-register': 'Product Management',
  'flash-sale-stats': 'Flash Sale Stats',
  'flash-sale-price': 'Macau Flash Sale Price',
  // 權限管理（功能授權/系統授權已合并為授權中心，旧 key 保留至菜單物理清理）
  'permission': 'Permission Management',
  'role-management': 'Role Management',
  'authorization-center': 'Authorization Center',
  'function-permission': 'Function Authorization',
  'data-permission': 'Data Authorization',
  'system-authorization': 'System Authorization',
  // 系統配置
  'system-config': 'System Config',
  'menu-config': 'Menu Config',
  'translation-manage': 'Translation Workbench',
  // 多语言管理（i18n-center 独立模块）
  'i18n-center': 'i18n Management',
  'i18n-language': 'Language Config',
  'i18n-import-export': 'Import & Export',
  'i18n-mt-engine': 'MT Engine',
  'i18n-dashboard': 'Translation Dashboard',
  'rule-config': 'Rule Overview',
  'rule-center': 'Rule Center',
  'rule-ad-sales': 'Ad Placement Rules',
  'rule-gift': 'Gift Rules',
  'rule-security': 'Security Rules',
  'rule-algorithm': 'Algorithm Rules',
  'rule-seq': 'ID Sequence Rules',
  'workflow-config': 'Workflow Config',
  'version-history': 'Version History',
  'ai-assistant-group': 'AI Assistant',
  // ai:menu-ia-v1 业务分组（后端 AiMenuLayoutInitializer 维护 name_en，本表仅兜底）
  'ai-grp-overview': 'Overview',
  'ai-grp-app': 'Applications',
  'ai-grp-model': 'Models & Tools',
  'ai-grp-knowledge': 'Knowledge',
  'ai-grp-grant': 'Access & Quota',
  'ai-grp-run': 'Runs & Quality',
  'ai-grp-security': 'Security & Governance',
  'ai_model_hub': 'Model Access',
  'ai-operation-auth': 'Tool & Channel Access',
  'ai-assistant-overview': 'Assistant Overview',
  'ai-assistant-capability': 'Tool Capabilities',
  'ai-assistant-profile': 'Answer Rules',
  'ai-assistant-glossary': 'Business Glossary',
  'ai-assistant-knowledge': 'Knowledge Base',
  'ai-assistant-guardrail': 'Content Safety Rules',
  'ai-assistant-feedback': 'User Feedback',
  'ai-assistant-audit': 'Config Change Audit',
  'ai-assistant-quick-prompt': 'Quick Prompts',
  'ai-assistant-push-template': 'Push Templates',
  'ai-assistant-memory': 'Memory Policy',
  'ai_usage_stats': 'Usage Summary',
  'ai_energy_detail': 'Call Details',
  // 智能中心 (AI) - 拆分后的新菜单 key
  'ai-models': 'Model Management',
  'ai-model-provider': 'Model Provider',
  'ai-model-list': 'Model Access',
  'ai-auth-quota': 'Authorization & Quota',
  'ai-auth': 'Model Authorization',
  'ai-quota': 'Quota Policy',
  // AI 配额与策略（拆分后的分组与子菜单）
  'ai-auth-manage': 'Model Authorization',
  'ai-quota-manage': 'Usage Quota',
  'ai-dept-model-auth': 'Dept Model Access',
  'ai-emp-model-auth': 'Employee Model Access',
  'ai-pos-auth': 'Position-Based Authorization',    // 按职位授权
  'ai-role-auth': 'Role-Based Authorization',       // 角色授权
  'ai-dept-quota': 'Department Quota',
  'ai-emp-quota': 'Employee Quota',
  'ai-emp-permission': 'Employee AI Diagnosis',
  // 用量與費用
  'ai-energy-billing': 'Usage & Cost',
  // AI 使用申請（與 en.json aiApply.pageTitle 保持一致）
  'ai-access-request': 'Access Request',
  // 工具管理
  'ai-mcp-service': 'Tool Management',
  // OA中心
  'oa-center': 'OA Center',
  'oa-requests': 'Workflow Items',
  'process-center': 'Process Center',
  // 物資管理
  'asset-management': 'Asset Management',
  'eam-master-data':  'Basic Configuration',
  'asset-basic':      'Basic Configuration',
  'asset-flow-ops':   'Asset Management',
  'asset-maintenance': 'Maintenance & Disposal',
  'asset-purchase':   'Procurement & Inbound',
  'asset-dashboard':   'Asset Dashboard',
  'asset-list':       'Asset Ledger',
  'asset-category':   'Category Library',
  'asset-model':      'Brand Product Library',
  'asset-location':   'Warehouse Management',
  'param-library':    'Product Parameter Library',
  'asset-tag':        'Asset Tag',
  'asset-supplier':   'Suppliers',
  'purchase-request':  'Purchase Request',
  'purchase-order':   'Purchase Order',
  'asset-inbound':    'Asset Inbound',
  'asset-claim':      'Asset Claim',
  'asset-borrow':     'Asset Borrow',
  'asset-return':     'Asset Return',
  'asset-transfer-list': 'Asset Transfer',
  'asset-handover':   'Asset Handover',
  'asset-repair':     'Asset Repair',
  'asset-loss':       'Lost Asset',
  'asset-compensation': 'Damage Compensation',
  'asset-scrap':      'Asset Scrap',
  'asset-flow':       'Asset Flow',
  'asset-inventory':     'Asset Inventory',
}

/**
 * 根據當前語言翻譯菜單名稱：
 * - 中文（zh-TW/zh-CN）：原樣返回 DB 名稱
 * - 英文：優先 DB name_en → 再取静态映射表 MENU_NAME_EN → 再取 i18next 資源
 * - 其它語言（ja/ko/ru 等）：取 i18next 資源（後端 bundle 注入的動態翻譯）, 再回退 DB name_en
 * - 最終回退中文（數據庫菜單名）
 */
export function translateMenuName(menuKey: string, zhName: string, dbNameEn?: string | null): string {
  // 繁中模式直接返回
  if (i18n.language === 'zh-TW') return zhName

  // 简中模式：优先取 bundle 中的简体翻译，回退繁中菜单名
  if (i18n.language === 'zh-CN') {
    const bundleKey = `menu.${menuKey}`
    const bundleVal = i18n.t(bundleKey)
    if (bundleVal && bundleVal !== bundleKey) return bundleVal
    return zhName
  }

  // 1. 后端 name_en 为真值源（菜单配置页改名后实时生效）
  if (dbNameEn && dbNameEn.trim()) {
    return dbNameEn
  }

  // 2. 英文静态映射表（仅 DB 未配置 name_en 时兜底）
  if (i18n.language?.startsWith('en')) {
    const staticEn = MENU_NAME_EN[menuKey]
    if (staticEn) return staticEn
  }

  // 3. i18next 資源（後端 bundle 注入的動態翻譯，key 格式 menu.${menuKey}）
  const bundleKey = `menu.${menuKey}`
  const bundleVal = i18n.t(bundleKey)
  // i18next 找不到 key 時返回 key 本身，需排除這種情況
  if (bundleVal && bundleVal !== bundleKey) return bundleVal

  // 4. 嘗試直接用 menuKey 查找（兼容不同 key 格式）
  const directVal = i18n.t(menuKey)
  if (directVal && directVal !== menuKey) return directVal

  // 5. 英文模式回退静态映射表
  if (i18n.language?.startsWith('en')) {
    const fallback = MENU_NAME_EN[menuKey]
    if (fallback) return fallback
  }

  // 6. 回退中文
  return zhName
}
