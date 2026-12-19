/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO.PromotionRecord;
import com.mftb.admin.dto.AdOrderPromotionReportVO.PathData;
import com.mftb.admin.dto.AdOrderPromotionReportVO.PathRow;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** 可测试的纯读模型生成器，永不修改传入的订单或明细。 */
public final class AdPromotionReportBuilder {
    public static final String VERSION = "mock-v1";
    private static final int TRAFFIC = 15;
    private static final int SIGNBOARD = 13;
    private static final int POPULAR = 5;
    private static final int TIME_SLOT = 16;
    private static final long MAX_COUNT = 9_007_199_254_740_991L;
    private static final String[] STRATEGIES = {"大首頁信息流", "外賣頻道頁瀑布流", "其他頻道瀑布流", "團購頻道頁瀑布流"};
    private static final int[][] WEIGHTS = {{100}, {68, 32}, {52, 31, 17}, {45, 28, 17, 10}};
    private AdPromotionReportBuilder() {}

    public static String digest(String key) {
        try {
            return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("缺少摘要算法", e);
        }
    }

    private static long hash(String key) {
        return Long.parseLong(digest(key).substring(0, 12), 16);
    }

    /** 固定明细键不依赖语言或列表位置；旧明细无主键时按所有投放维度生成。 */
    private static String key(AdOrderDetailVO order, AdOrderDetailVO.Item item) {
        if (item.getId() != null) return order.getAlgoType() + ":" + item.getId();
        return digest(List.of(String.valueOf(order.getAlgoType()), String.valueOf(item.getBizDate()),
                String.valueOf(item.getRegion()), String.valueOf(item.getMealSlot()), String.valueOf(item.getProductId()),
                String.valueOf(item.getSkinName()), String.valueOf(item.getScenario()), String.valueOf(item.getPackageName())).toString());
    }

    public static List<PromotionRecord> candidates(AdOrderDetailVO order, LocalDateTime now, boolean onlyEligible) {
        List<PromotionRecord> rows = new ArrayList<>();
        boolean traffic = Integer.valueOf(TRAFFIC).equals(order.getAlgoType());
        for (AdOrderDetailVO.Item item : order.getItems()) {
            LocalDate date = traffic ? item.getTrafficStartDate() : item.getBizDate();
            if (traffic && item.getTrafficStartAt() != null) date = item.getTrafficStartAt().toLocalDate();
            if (traffic && date == null && order.getOrderTime() != null) date = order.getOrderTime().toLocalDate();
            if (date == null) continue;
            if (onlyEligible) {
                if (Integer.valueOf(1).equals(order.getStatus()) || date.isAfter(now.toLocalDate())) continue;
                if (traffic && item.getTrafficStartAt() != null && now.isBefore(item.getTrafficStartAt())) continue;
                if (order.getStatus() != null && order.getStatus() >= 4) {
                    if (!Integer.valueOf(2).equals(item.getDeliveryStatus())) continue;
                } else if (Integer.valueOf(3).equals(item.getDeliveryStatus())) continue;
            }
            PromotionRecord r = new PromotionRecord();
            r.setRecordKey(key(order, item));
            r.setDate(date.toString());
            Integer region = item.getRegion();
            if (region == null && !traffic && !Integer.valueOf(TIME_SLOT).equals(order.getAlgoType())
                    && order.getRegions() != null && !order.getRegions().isEmpty()) region = order.getRegions().get(0);
            r.setRegionCode(region);
            r.setRegion(region == null ? "-" : "商圈" + region);
            r.setSlot(item.getMealSlot());
            r.setProductId(item.getProductId());
            r.setProductName(item.getProductName());
            if (Integer.valueOf(SIGNBOARD).equals(order.getAlgoType())) {
                r.setLabelName(item.getSkinName()); r.setScenario(item.getScenario());
            }
            if (Integer.valueOf(POPULAR).equals(order.getAlgoType())) r.setSkinName(item.getSkinName());
            if (traffic) r.setPackageName(item.getPackageName());
            rows.add(r);
        }
        rows.sort(Comparator.comparing(PromotionRecord::getDate).thenComparing(PromotionRecord::getRecordKey));
        return rows;
    }

    public static String eligibilityKey(AdOrderDetailVO order, LocalDateTime now) {
        return digest(VERSION + ":" + candidates(order, now, true).stream().map(PromotionRecord::getRecordKey).toList());
    }

    public static List<PromotionRecord> appendMock(AdOrderDetailVO order, List<PromotionRecord> previous, LocalDateTime now) {
        Map<String, PromotionRecord> rows = new LinkedHashMap<>();
        previous.forEach(r -> rows.put(r.getRecordKey(), r));
        long remaining = Math.max(0, purchased(order) - previous.stream().mapToLong(PromotionRecord::getImpressions).sum());
        for (PromotionRecord r : candidates(order, now, true)) {
            if (rows.containsKey(r.getRecordKey())) continue;
            long seed = hash(order.getOrderNo() + ":" + r.getRecordKey() + ":" + VERSION);
            long impressions = 800 + seed % 1000;
            if (Integer.valueOf(TRAFFIC).equals(order.getAlgoType())) {
                // 仅模拟展示：固定消费比例，不向真实 consumed_impressions 回写。
                long quantity = order.getItems().stream().filter(i -> key(order, i).equals(r.getRecordKey()))
                        .mapToLong(i -> i.getImpressions() == null ? 0 : i.getImpressions()).sum();
                impressions = Math.min(remaining, BigDecimal.valueOf(quantity).multiply(BigDecimal.valueOf(20 + seed % 61))
                        .divide(BigDecimal.valueOf(100), 0, RoundingMode.DOWN).longValue());
                remaining -= impressions;
                BigDecimal unit = order.getItems().stream().filter(i -> key(order, i).equals(r.getRecordKey()))
                        .map(AdOrderDetailVO.Item::getUnitPrice).filter(Objects::nonNull).findFirst().orElse(BigDecimal.ZERO);
                r.setConsumedAmount(unit.multiply(BigDecimal.valueOf(impressions)).setScale(2, RoundingMode.HALF_UP));
            }
            r.setImpressions(impressions);
            r.setClicks(BigDecimal.valueOf(impressions).multiply(BigDecimal.valueOf(4 + seed % 9))
                    .divide(BigDecimal.valueOf(100), 0, RoundingMode.DOWN).longValue());
            r.setClickRate(rate(r.getClicks(), r.getImpressions()));
            r.setPaths(mockPaths(order.getOrderNo() + ":" + r.getRecordKey(), impressions, r.getClicks()));
            rows.put(r.getRecordKey(), r);
        }
        return rows.values().stream().sorted(Comparator.comparing(PromotionRecord::getDate)
                .thenComparing(PromotionRecord::getRecordKey)).toList();
    }

    public static long purchased(AdOrderDetailVO order) {
        return order.getItems().stream().mapToLong(i -> i.getImpressions() == null ? 0 : i.getImpressions()).sum();
    }

    public static AdOrderPromotionReportVO.Summary summarize(AdOrderDetailVO order, List<PromotionRecord> records) {
        AdOrderPromotionReportVO.Summary s = new AdOrderPromotionReportVO.Summary();
        s.setTotalImpressions(records.stream().mapToLong(PromotionRecord::getImpressions).sum());
        s.setTotalClicks(records.stream().mapToLong(PromotionRecord::getClicks).sum());
        s.setPromotionDays(records.stream().map(PromotionRecord::getDate).distinct().count());
        s.setPromotionSlots(records.stream().filter(r -> r.getSlot() != null && !r.getSlot().isBlank())
                .map(r -> r.getDate() + ":" + r.getSlot()).distinct().count());
        if (!records.isEmpty()) s.setAverageClickRate(records.stream().map(PromotionRecord::getClickRate)
                .reduce(BigDecimal.ZERO, BigDecimal::add).divide(BigDecimal.valueOf(records.size()), 1, RoundingMode.HALF_UP));
        if (Integer.valueOf(TRAFFIC).equals(order.getAlgoType())) {
            s.setPurchasedImpressions(purchased(order));
            s.setConsumedImpressions(s.getTotalImpressions());
            s.setRemainingImpressions(Math.max(0, purchased(order) - s.getTotalImpressions()));
        }
        return s;
    }

    public static BigDecimal rate(long clicks, long impressions) {
        return impressions == 0 ? BigDecimal.ZERO : BigDecimal.valueOf(clicks).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(impressions), 1, RoundingMode.HALF_UP);
    }

    /** 最大余数分配，整数份额必须严格对账。 */
    private static long[] allocate(long total, int[] weights) {
        long[] out = new long[weights.length];
        BigDecimal[] fractions = new BigDecimal[weights.length];
        long used = 0;
        List<Integer> indexes = new ArrayList<>();
        for (int i = 0; i < weights.length; i++) {
            BigDecimal value = BigDecimal.valueOf(total).multiply(BigDecimal.valueOf(weights[i])).divide(BigDecimal.valueOf(100));
            out[i] = value.longValue(); used += out[i];
            fractions[i] = value.subtract(BigDecimal.valueOf(out[i])); indexes.add(i);
        }
        indexes.sort((a, b) -> fractions[b].compareTo(fractions[a]));
        for (int i = 0; used < total; i++, used++) out[indexes.get(i)]++;
        return out;
    }

    private static PathData mockPaths(String key, long impressions, long clicks) {
        long h = hash(key);
        int[] weights = WEIGHTS[(int) (h % WEIGHTS.length)];
        boolean unattributed = h % 3 == 0;
        long ui = unattributed ? impressions * 8 / 100 : 0;
        long uc = Math.min(unattributed ? clicks * 6 / 100 : 0, ui);
        long[] imp = allocate(impressions - ui, weights), clk = allocate(clicks - uc, weights);
        PathData paths = new PathData();
        for (int i = 0; i < weights.length; i++) {
            PathRow r = new PathRow();
            r.setWaterfallId(String.valueOf(1001 + i)); r.setStrategyCode("PB20260812000" + (i + 1));
            r.setStrategyName(STRATEGIES[i]); r.setImpressions(imp[i]); r.setClicks(Math.min(clk[i], imp[i]));
            paths.getRows().add(r);
        }
        paths.setTotalImpressions(impressions); paths.setTotalClicks(clicks);
        paths.setUnattributedImpressions(impressions - paths.getRows().stream().mapToLong(PathRow::getImpressions).sum());
        paths.setUnattributedClicks(clicks - paths.getRows().stream().mapToLong(PathRow::getClicks).sum());
        return paths;
    }

    /** REAL 写入仅接受本订单的投放维度和可对账的数值，不信任调用方汇总。 */
    public static void validateReal(AdOrderDetailVO order, List<PromotionRecord> rows, LocalDateTime now) {
        if (rows == null || rows.size() > 20000) throw new BusinessException("推廣數據明細數量不合法");
        Map<String, PromotionRecord> allowed = new LinkedHashMap<>();
        candidates(order, now, false).forEach(r -> allowed.put(r.getRecordKey(), r));
        Set<String> seen = new HashSet<>();
        long total = 0;
        for (PromotionRecord r : rows) {
            PromotionRecord dim = r == null ? null : allowed.get(r.getRecordKey());
            if (dim == null || !seen.add(r.getRecordKey()) || !Objects.equals(dim.getDate(), r.getDate())
                    || !Objects.equals(dim.getRegionCode(), r.getRegionCode()) || !Objects.equals(dim.getSlot(), r.getSlot())
                    || !Objects.equals(dim.getProductId(), r.getProductId()) || !Objects.equals(dim.getLabelName(), r.getLabelName())
                    || !Objects.equals(dim.getSkinName(), r.getSkinName()) || !Objects.equals(dim.getScenario(), r.getScenario())
                    || !Objects.equals(dim.getPackageName(), r.getPackageName()) || LocalDate.parse(r.getDate()).isAfter(now.toLocalDate()))
                throw new BusinessException("推廣數據維度不屬於本訂單");
            checkCounts(r.getImpressions(), r.getClicks());
            if (r.getImpressions() > 0 && (Integer.valueOf(1).equals(order.getStatus())
                    || (Integer.valueOf(TRAFFIC).equals(order.getAlgoType()) && order.getItems().stream().anyMatch(item ->
                        key(order, item).equals(r.getRecordKey()) && item.getTrafficStartAt() != null && now.isBefore(item.getTrafficStartAt())))))
                throw new BusinessException("未起投訂單不能寫入曝光");
            r.setProductName(dim.getProductName()); r.setRegion(dim.getRegion());
            if (r.getImpressions() > MAX_COUNT - total) throw new BusinessException("推廣數據數值超出範圍");
            total += r.getImpressions();
            r.setClickRate(rate(r.getClicks(), r.getImpressions()));
            if (r.getConsumedAmount() != null && r.getConsumedAmount().signum() < 0) throw new BusinessException("消耗金額不能為負數");
            PathData p = r.getPaths();
            if (p == null || p.getRows() == null || p.getRows().size() > 1000) throw new BusinessException("曝光路徑不合法");
            long pi = p.getUnattributedImpressions(), pc = p.getUnattributedClicks();
            checkCounts(pi, pc);
            Set<String> pathIds = new HashSet<>();
            for (PathRow path : p.getRows()) {
                if (path == null || path.getWaterfallId() == null || path.getWaterfallId().isBlank() || path.getWaterfallId().length() > 64
                        || path.getStrategyCode() == null || path.getStrategyCode().isBlank() || path.getStrategyCode().length() > 64
                        || path.getStrategyName() == null || path.getStrategyName().isBlank() || path.getStrategyName().length() > 256
                        || !pathIds.add(path.getWaterfallId())) throw new BusinessException("曝光路徑重複或缺少有效名稱、編號");
                checkCounts(path.getImpressions(), path.getClicks());
                if (path.getImpressions() > MAX_COUNT - pi || path.getClicks() > MAX_COUNT - pc) throw new BusinessException("曝光路徑數值超出範圍");
                pi += path.getImpressions(); pc += path.getClicks();
            }
            if (pi != r.getImpressions() || pc != r.getClicks() || p.getTotalImpressions() != pi || p.getTotalClicks() != pc)
                throw new BusinessException("曝光路徑與明細數據不一致");
        }
        if (Integer.valueOf(TRAFFIC).equals(order.getAlgoType()) && total > purchased(order)) throw new BusinessException("消耗曝光不能超過購買曝光");
    }

    private static void checkCounts(long impressions, long clicks) {
        if (impressions < 0 || impressions > MAX_COUNT || clicks < 0 || clicks > impressions) throw new BusinessException("曝光或點擊數值不合法");
    }
}
