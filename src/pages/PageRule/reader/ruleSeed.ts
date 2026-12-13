/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 页面级规则说明的种子汇总。
 *
 * 复用文档库阅读器的 sections/blocks 结构，因此直接驱动同一套分页、目录、搜索与编辑器。
 * 映射约定（规则说明是单页单版本，没有产品线与版本演进）：
 * - pageKey 同时充当产品线 key 与版本 id
 * - 版本号固定 V1.0.0，状态固定 published
 *
 * 各菜单的正文拆到 ruleSeedXxx.ts，本文件只做聚合；新增菜单时加一个文件、并进 ALL_NOTES 即可。
 * 后端 page_rule_note 有记录时以服务端为准，种子只在「服务端尚未编写」时兜底展示。
 */
import type { PrdDocVersion, PrdProduct } from './data'
import { ALGORITHM_NOTES } from './ruleSeedAlgorithm'
import { PROMOTION_NOTES } from './ruleSeedPromotion'
import { WORD_LIBRARY_NOTES } from './ruleSeedWordLibrary'
import type { RuleSeed } from './ruleBlocks'

const ALL_NOTES: RuleSeed[] = [...ALGORITHM_NOTES, ...PROMOTION_NOTES, ...WORD_LIBRARY_NOTES]

export const RULE_SEED_PRODUCTS: PrdProduct[] = ALL_NOTES.map(seed => ({
  key: seed.pageKey,
  name: seed.name,
  enName: '',
  desc: '',
  accent: 'brand',
  category: 'rule',
  builtin: true,
}))

export const RULE_SEED_VERSIONS: PrdDocVersion[] = ALL_NOTES.map(seed => ({
  id: seed.pageKey,
  productKey: seed.pageKey,
  version: 'V1.0.0',
  title: `${seed.name} · 規則說明`,
  summary: '',
  changeKind: 'feature',
  author: '系統種子',
  status: 'published',
  createdAt: '2026-12-13 09:00',
  publishedAt: '2026-12-13 09:00',
  sections: seed.sections,
}))
