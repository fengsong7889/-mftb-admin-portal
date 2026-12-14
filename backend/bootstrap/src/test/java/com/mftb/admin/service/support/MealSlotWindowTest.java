/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 餐段時段時間窗解析与取值口径测试。
 *
 * <p>为什么单独测这个纯函数：时段窗同时驱动「购买页开售线」和「订单推广状态判定」，
 * 而它的真值来自规则中心写入的 sys_config 自由文本。文本框里没有校验，
 * 一个 `6:00~10:00` 或 `25:00-26:00` 就能让状态判定整片失效——解析必须容错且回落明确。
 */
@DisplayName("餐段时段窗口配置解析")
class MealSlotWindowTest {

    @Test
    @DisplayName("标准写法解析为分钟窗口，24:00 作为结束时间合法")
    void parsesStandardRange() {
        assertArrayEquals(new int[]{6 * 60, 10 * 60}, MealSlotWindow.parse("06:00-10:00"));
        assertArrayEquals(new int[]{21 * 60, 24 * 60}, MealSlotWindow.parse("21:00-24:00"));
        // 运营从界面复制来的变体：单位数小时、秒、其它分隔符都要能吃下
        assertArrayEquals(new int[]{13 * 60, 17 * 60}, MealSlotWindow.parse("13:00~17:00"));
        assertArrayEquals(new int[]{10 * 60, 13 * 60}, MealSlotWindow.parse("10:00:00-13:00:00"));
    }

    @Test
    @DisplayName("结束早于开始视为跨零点，宵夜 21:00-05:00 落到次日")
    void parsesCrossMidnight() {
        assertArrayEquals(new int[]{21 * 60, 29 * 60}, MealSlotWindow.parse("21:00-05:00"));
    }

    @Test
    @DisplayName("非法值不抛异常而是返回 null，由调用方回落默认")
    void rejectsMalformedRange() {
        assertNull(MealSlotWindow.parse(null));
        assertNull(MealSlotWindow.parse(""));
        assertNull(MealSlotWindow.parse("06:00"));
        assertNull(MealSlotWindow.parse("morning-noon"));
        // 25 点、60 分、24:30 都不是合法时刻
        assertNull(MealSlotWindow.parse("25:00-26:00"));
        assertNull(MealSlotWindow.parse("06:60-10:00"));
        assertNull(MealSlotWindow.parse("06:00-24:30"));
    }

    @Test
    @DisplayName("配置缺失或非法时回落内置默认，未知时段返回 null 不猜窗口")
    void fallsBackToDefaults() {
        Map<String, String> config = new HashMap<>();
        config.put(MealSlotWindow.configKey("lunch"), "  ");
        config.put(MealSlotWindow.configKey("dinner"), "17:00~21:00");

        // 未登记的 key → 默认 06:00-10:00
        assertArrayEquals(new int[]{6 * 60, 10 * 60}, MealSlotWindow.resolve(config::get, "breakfast"));
        // 空白值 → 默认 10:00-13:00
        assertArrayEquals(new int[]{10 * 60, 13 * 60}, MealSlotWindow.resolve(config::get, "lunch"));
        // 合法配置 → 按配置
        assertArrayEquals(new int[]{17 * 60, 21 * 60}, MealSlotWindow.resolve(config::get, "dinner"));
        // 存量 fullDay 等非餐段标识 → null，由调用方按全天处理
        assertNull(MealSlotWindow.resolve(config::get, "fullDay"));
        assertNull(MealSlotWindow.resolve(config::get, null));
    }
}
