/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import i18n from '@/i18n'
import type { FormulaId } from './trafficFormulaSpec'
import type { PanoramaModuleId } from './panoramaModel'

/** 口径公式直接引用 trafficFormulaSpec，界面不再各自抄写公式与算例；
 * 本口径没有单列公式的业务说明保留为「扩展说明」，并显式标注不是公式条目；
 * 全局「标签计分策略」已保存的口径标为 tagPolicy，同样不冒充投流算法公式。 */
export type PanoramaLesson =
  | { origin: 'spec'; specId: FormulaId }
  | {
    /** exploration：投流口径未单列公式、按配置页口径补充的说明；tagPolicy：全局「标签计分策略」页面已保存的既有规则。 */
    origin: 'exploration' | 'tagPolicy'
    title: string
    summary: string
    steps: string[]
    example?: { input: string; steps: string[]; result: string }
    note?: string
  }

/** 规则说明按当前语言生成。
 * language 只用于让调用方的 useMemo 依赖语言变化（取值统一走模块级 i18n.t），传空即当前语言。
 * key 一律写字面量：动态拼接的 key 不在 check:i18n 的引用解析射程内，会变成无人看守的缺口。 */
export function buildPanoramaLessons(_language?: string): Record<PanoramaModuleId, PanoramaLesson[]> {
  return {
    sourceMerchant: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.example.steps.s2'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.sourceMerchant.origin.note'),
    }],
    sourceUser: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.example.steps.s2'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.sourceUser.origin.note'),
    }],
    recall: [{
      origin: 'exploration',
      title: i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.steps.s3'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.example.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.example.steps.s3'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.recall.candidatePool.note'),
    }, {
      origin: 'exploration',
      title: '商圈过滤与配送范围过滤',
      summary: '商家商圈归属 ∩ 用户所在位置所属商圈 ∩ 配送范围覆盖用户位置 ＝ 可展示候选池。',
      steps: [
        '极马系统提供商家所属商圈方位与配送范围。',
        '用户所在位置决定其所属商圈，只召回该商圈内的投流商家。',
        '在商圈匹配基础上，取用户到商家的直线距离，判断是否落在商家配送范围内。',
        '两道过滤都通过后，才进入标签匹配、排序、频控与坑位填充等后续环节。',
      ],
      example: {
        input: '用户位于商圈甲；商家 A 属于商圈甲且配送范围覆盖用户位置，商家 B 属于商圈乙，商家 C 属于商圈甲但配送范围不覆盖用户位置。',
        steps: [
          '商家 A：商圈匹配且配送范围覆盖，通过召回过滤。',
          '商家 B：商圈不匹配，在商圈过滤阶段排除。',
          '商家 C：商圈匹配但配送范围不覆盖，在配送范围过滤阶段排除。',
        ],
        result: '仅商家 A 进入可展示候选池，后续再参与标签匹配、排序与频控。',
      },
      note: '配送范围是上游召回边界；候选池实际最大直线距离只是后续距离归一化的分母，不是人工配置的配送上限。',
    }],
    tags: [{ origin: 'spec', specId: 'tagSets' }],
    vector: [
      {
        origin: 'exploration',
        title: i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.title'),
        summary: i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.summary'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.steps.s3'),
        ],
        example: {
          input: i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.example.input'),
          steps: [
            i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.example.steps.s1'),
            i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.example.steps.s2'),
            i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.example.steps.s3'),
          ],
          result: i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.example.result'),
        },
        note: i18n.t('recommend.trafficPanorama.lessons.vector.unionAlign.note'),
      },
    ],
    coverage: [{ origin: 'spec', specId: 'coverage' }],
    cosine: [{ origin: 'spec', specId: 'cosine' }],
    jaccard: [{ origin: 'spec', specId: 'jaccard' }],
    ranking: [
      { origin: 'spec', specId: 'rankMatch' },
      { origin: 'spec', specId: 'rankTrafficQuality' },
      { origin: 'spec', specId: 'rankDistanceHeat' },
      { origin: 'spec', specId: 'rankTagHeat' },
      { origin: 'spec', specId: 'scoreMatchFirst' },
      { origin: 'spec', specId: 'scoreConsumeFirst' },
      { origin: 'spec', specId: 'scoreCustom' },
    ],
    output: [{ origin: 'spec', specId: 'quota' }],
    frequency: [{
      origin: 'exploration',
      title: i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.steps.s3'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.example.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.example.steps.s3'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.frequency.rollingWindow.note'),
    }],
    rejected: [{
      origin: 'exploration',
      title: i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.steps.s3'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.example.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.example.steps.s3'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.rejected.twoFailures.example.result'),
      },
    }],
    cold: [
      { origin: 'spec', specId: 'coldScore' },
      { origin: 'spec', specId: 'coldDistance' },
      { origin: 'spec', specId: 'coldTraffic' },
    ],
    // 供给两独立分支：0 标签冷启动用维度综合分（cold 公式）；准空用标签名重合度 quasiJaccard。
    merchantCold: [
      { origin: 'spec', specId: 'coldScore' },
      { origin: 'spec', specId: 'coldDistance' },
      { origin: 'spec', specId: 'coldTraffic' },
    ],
    quasiEmpty: [{ origin: 'spec', specId: 'quasiJaccard' }],
    collaborative: [{ origin: 'spec', specId: 'cf' }],
    fallback: [{
      origin: 'exploration',
      title: i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.steps.s3'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.example.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.example.steps.s3'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.fallback.layeredFill.note'),
    }],
    feedbackOrder: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.example.steps.s2'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.feedbackOrder.orderScoring.note'),
    }],
    feedbackFavorite: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.example.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.example.steps.s3'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.feedbackFavorite.favoriteMapping.note'),
    }],
    feedbackBoundary: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.steps.s4'),
      ],
      note: i18n.t('recommend.trafficPanorama.lessons.feedbackBoundary.nonScoring.note'),
    }],
    lifecycleAdd: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.example.steps.s2'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.example.result'),
      },
      note: i18n.t('recommend.trafficPanorama.lessons.lifecycleAdd.continuousCase.note'),
    }],
    lifecycleDecay: [
      { origin: 'spec', specId: 'decaySteps' },
      { origin: 'spec', specId: 'decayScore' },
      { origin: 'spec', specId: 'decayFinal' },
      {
        origin: 'tagPolicy',
        title: i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.title'),
        summary: i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.summary'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.steps.s2'),
          i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.steps.s3'),
          i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.steps.s4'),
        ],
        note: i18n.t('recommend.trafficPanorama.lessons.lifecycleDecay.settlementAndCap.note'),
      },
    ],
    lifecycleReadmit: [{
      origin: 'tagPolicy',
      title: i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.title'),
      summary: i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.summary'),
      steps: [
        i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.steps.s1'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.steps.s2'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.steps.s3'),
        i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.steps.s4'),
      ],
      example: {
        input: i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.example.input'),
        steps: [
          i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.example.steps.s1'),
          i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.example.steps.s2'),
        ],
        result: i18n.t('recommend.trafficPanorama.lessons.lifecycleReadmit.readmit.example.result'),
      },
    }],
  }
}
