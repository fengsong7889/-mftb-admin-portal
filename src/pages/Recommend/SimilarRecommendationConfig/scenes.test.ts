/**
 * Copyright (c) 2027 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import { CREATABLE_SCENES, sceneByCode, sceneFromParams, SCENE_OVERRIDES, SCENE_STRATEGY } from './scenes'

describe('探索填充独立场景（从投流广告移出）', () => {
  it('探索场景已注册为可建立场景，来源/配额/排序 schema 齐备', () => {
    const scene = sceneByCode(7)
    expect(scene?.key).toBe('exploration_fill')
    expect(scene?.status).toBe('enabled')
    expect(scene?.paidEligible).toBe(true)
    expect(CREATABLE_SCENES.some(s => s.code === 7)).toBe(true)
    expect(sceneFromParams({ supportedScenes: [7] })).toBe(7)
    const overrides = SCENE_OVERRIDES.exploration_fill
    expect(overrides?.fields.map(f => f.key)).toEqual(expect.arrayContaining([
      'explorationCapPercent', 'collaborativeEnabled', 'weakRelevanceEnabled', 'contentColdStartEnabled', 'resultCount',
    ]))
    expect(SCENE_STRATEGY.exploration_fill?.map(f => f.key)).toEqual(expect.arrayContaining(['rankPreset', 'rankFactors', 'rankTieBreak']))
  })

  it('探索配额上限范围与投流退役前一致（10–50，默认 30），内容化冷启动来源默认开启', () => {
    const fields = SCENE_OVERRIDES.exploration_fill?.fields ?? []
    expect(fields.find(f => f.key === 'explorationCapPercent')).toMatchObject({ kind: 'number', min: 10, max: 50, defaultValue: 30 })
    expect(fields.find(f => f.key === 'contentColdStartEnabled')).toMatchObject({ kind: 'switch', defaultValue: true })
    expect(fields.find(f => f.key === 'collaborativeEnabled')).toMatchObject({ kind: 'switch', defaultValue: false })
  })
})