/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * 餐段時段時間窗（全系統公共口徑）。
 * <p>
 * 真值是 sys_config 的 {@code meal_slot_*_range}（規則中心》時段配置版塊維護），
 * 值格式 {@code HH:mm-HH:mm}；缺失或非法時回落內置默認值。
 * <p>
 * 前端同名兜底見 {@code src/pages/_shared/ad-promotion/mealSlotWindows.ts}：兩側默認值必須逐字對齊，
 * 否則訂單詳情算出的逐格推廣狀態會與購買頁時段顯示互相打架。
 */
public final class MealSlotWindow {

    /** 5 個餐段時段標識（與 AdSalesStarServiceImpl.MEAL_SLOTS 同集合） */
    public static final List<String> SLOT_KEYS = List.of("breakfast", "lunch", "afternoon", "dinner", "supper");

    /** 內置兜底時間窗：相對当天 00:00 的分鐘數 */
    private static final Map<String, int[]> FALLBACK_MINUTES = Map.of(
            "breakfast", new int[]{6 * 60, 10 * 60},
            "lunch", new int[]{10 * 60, 13 * 60},
            "afternoon", new int[]{13 * 60, 17 * 60},
            "dinner", new int[]{17 * 60, 21 * 60},
            "supper", new int[]{21 * 60, 24 * 60});

    private MealSlotWindow() {
    }

    /** 規則中心「時段配置」對應的 sys_config key */
    public static String configKey(String slotKey) {
        return "meal_slot_" + slotKey + "_range";
    }

    /**
     * 讀取並解析某餐段的时间窗。
     *
     * @param configReader sys_config 取值函数（如 {@code sysConfigService::getConfigValueCached}）
     * @return {@code [startMinute, endMinute]}，跨零點時 endMinute &gt; 1440；未知或空時段回 null
     */
    public static int[] resolve(Function<String, String> configReader, String slotKey) {
        if (slotKey == null) {
            return null;
        }
        int[] fallback = FALLBACK_MINUTES.get(slotKey);
        if (fallback == null) {
            return null;
        }
        int[] parsed = parse(configReader.apply(configKey(slotKey)));
        return parsed != null ? parsed : fallback;
    }

    /**
     * 解析 {@code HH:mm-HH:mm}：兼容 ~ / – / — / 至 分隔、單位數小時、{@code HH:mm:ss} 與 24:00。
     * 結束時間不晚於開始時間視為跨零點（宵夜 21:00-05:00）。非法值回 null，由调用方回落默认。
     */
    public static int[] parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String[] parts = raw.trim().split("\\s*(?:-|~|\u2013|\u2014|至)\\s*");
        if (parts.length != 2) {
            return null;
        }
        int start = parseHm(parts[0]);
        int end = parseHm(parts[1]);
        if (start < 0 || end < 0) {
            return null;
        }
        return new int[]{start, end <= start ? end + 24 * 60 : end};
    }

    /** 時刻 → 分鐘；非法回 -1（00:00 是合法值，不能用 null 之外的哨兵值混淆） */
    private static int parseHm(String text) {
        String[] hm = text.trim().split(":");
        if (hm.length < 2 || hm.length > 3) {
            return -1;
        }
        try {
            int hour = Integer.parseInt(hm[0].trim());
            int minute = Integer.parseInt(hm[1].trim());
            if (hour < 0 || hour > 24 || minute < 0 || minute > 59 || (hour == 24 && minute > 0)) {
                return -1;
            }
            return hour * 60 + minute;
        } catch (NumberFormatException e) {
            return -1;
        }
    }
}
