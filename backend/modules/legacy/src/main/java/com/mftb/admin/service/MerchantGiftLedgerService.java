/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantGiftLedgerItem;
import com.mftb.admin.dto.MerchantGiftLedgerPage;
import com.mftb.admin.dto.MerchantGiftLedgerQuery;
import com.mftb.admin.dto.MerchantGiftLedgerSummary;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizGiftConsume;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.GiftBusiness;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * 商家 PC 赠送账本：单门店、单业务，服务端合并到账与消费后分页。
 * <p>统计卡片取自已过滤的全量合并行（不是当前页求和），因此翻页不改卡片数字，
 * 且与表格严格同口径；天数与曝光分列累计，不跨单位相加。
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class MerchantGiftLedgerService {

    private final BizGiftRecordMapper recordMapper;
    private final BizGiftConsumeMapper consumeMapper;
    private final StoreScopeGuard storeScopeGuard;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;

    /** 展示上下文：账本按单门店查询，集團/門店編碼取一次后填给全部行（名称用行内快照，不回查改名） */
    private record DisplayContext(BizStore store, BizMerchantGroup group) {
    }

    public MerchantGiftLedgerPage page(MerchantGiftLedgerQuery query) {
        if (query.getStoreId() == null) throw new BusinessException(422, "請選擇門店");
        if (query.getBusinessType() == null) throw new BusinessException(422, "請選擇業務分類");
        int businessType = GiftBusiness.normalize(query.getBusinessType());
        storeScopeGuard.assertStoreIdAllowed(query.getStoreId());
        // 品牌筛选可空＝全部（跨品牌合并）；指定时校验归属，不放宽数据范围
        if (StringUtils.hasText(query.getBrand())) MerchantDataScope.assertBrandAllowed(query.getBrand());
        if (query.getStartDate() != null && query.getEndDate() != null && query.getStartDate().isAfter(query.getEndDate())) {
            throw new BusinessException(422, "開始日期不能晚於結束日期");
        }
        String tradeType = normalizeTradeType(query.getTradeType());
        BizStore store = storeMapper.selectById(query.getStoreId());
        BizMerchantGroup group = store != null && store.getGroupId() != null ? groupMapper.selectById(store.getGroupId()) : null;
        DisplayContext ctx = new DisplayContext(store, group);
        List<MerchantGiftLedgerItem> rows = new ArrayList<>();
        if (tradeType == null || "incoming".equals(tradeType)) rows.addAll(incoming(query, businessType, ctx));
        if (tradeType == null || !"incoming".equals(tradeType)) rows.addAll(consumes(query, businessType, tradeType, ctx));
        rows.sort(Comparator.comparing(MerchantGiftLedgerItem::getDate, Comparator.nullsLast(String::compareTo)).reversed()
                .thenComparing(MerchantGiftLedgerItem::getId, Comparator.reverseOrder()));

        long page = PageResult.normalizePage(query.getPage());
        long size = PageResult.normalizeSize(query.getSize());
        int from = (int) Math.min((page - 1) * size, rows.size());
        int to = (int) Math.min(from + size, rows.size());
        MerchantGiftLedgerPage out = new MerchantGiftLedgerPage();
        out.setRecords(rows.subList(from, to));
        out.setTotal((long) rows.size());
        out.setSummary(summarize(rows));
        return out;
    }

    /** 当前筛选口径汇总：正向计入到账、负向取绝对值计入消耗，按单位分列。 */
    private static MerchantGiftLedgerSummary summarize(List<MerchantGiftLedgerItem> rows) {
        MerchantGiftLedgerSummary summary = new MerchantGiftLedgerSummary();
        summary.setCount(rows.size());
        for (MerchantGiftLedgerItem row : rows) {
            boolean exposure = "exposure".equals(row.getUnit());
            int change = row.getChange();
            if (change > 0) {
                if (exposure) summary.setExposureIn(summary.getExposureIn() + change);
                else summary.setDayIn(summary.getDayIn() + change);
            } else if (change < 0) {
                if (exposure) summary.setExposureOut(summary.getExposureOut() - change);
                else summary.setDayOut(summary.getDayOut() - change);
            }
        }
        return summary;
    }

    private List<MerchantGiftLedgerItem> incoming(MerchantGiftLedgerQuery query, int businessType, DisplayContext ctx) {
        LambdaQueryWrapper<BizGiftRecord> wrapper = new LambdaQueryWrapper<BizGiftRecord>()
                .eq(BizGiftRecord::getStoreId, query.getStoreId())
                .eq(BizGiftRecord::getBusinessType, businessType);
        if (StringUtils.hasText(query.getBrand())) wrapper.eq(BizGiftRecord::getBrand, query.getBrand().trim());
        if (StringUtils.hasText(query.getAdType())) wrapper.eq(BizGiftRecord::getAdType, query.getAdType());
        List<MerchantGiftLedgerItem> rows = new ArrayList<>();
        for (BizGiftRecord record : recordMapper.selectList(wrapper)) {
            MerchantGiftLedgerItem item = new MerchantGiftLedgerItem();
            item.setId(record.getId());
            item.setKind("incoming");
            item.setDate(date(record.getGiftDate(), record.getCreatedAt()));
            item.setAdType(record.getAdType());
            item.setUnit(unit(record.getAdType()));
            item.setChange(record.getTotalDays() == null ? 0 : record.getTotalDays());
            item.setRemaining(record.getRemainingDays());
            item.setGiftId(record.getGiftId());
            item.setTradeType("incoming");
            item.setRemark(record.getReason());
            fillDisplayFields(item, ctx, record.getGroupName(), record.getStoreName(), record.getBrand());
            rows.add(item);
        }
        rows.removeIf(item -> !withinRange(item.getDate(), query));
        return rows;
    }

    private List<MerchantGiftLedgerItem> consumes(MerchantGiftLedgerQuery query, int businessType, String tradeType, DisplayContext ctx) {
        LambdaQueryWrapper<BizGiftConsume> wrapper = new LambdaQueryWrapper<BizGiftConsume>()
                .eq(BizGiftConsume::getStoreId, query.getStoreId())
                .eq(BizGiftConsume::getBusinessType, businessType);
        if (StringUtils.hasText(query.getBrand())) wrapper.eq(BizGiftConsume::getBrand, query.getBrand().trim());
        if (StringUtils.hasText(query.getAdType())) wrapper.eq(BizGiftConsume::getAdType, query.getAdType());
        if ("consume".equals(tradeType)) wrapper.eq(BizGiftConsume::getTradeType, "ad_purchase");
        else if ("deduct".equals(tradeType)) wrapper.eq(BizGiftConsume::getTradeType, "manual_deduct");
        else if ("expire".equals(tradeType)) wrapper.eq(BizGiftConsume::getTradeType, "auto_expire");
        else if ("refund".equals(tradeType)) wrapper.in(BizGiftConsume::getTradeType, "ad_refund_restore", "ad_refund");
        List<MerchantGiftLedgerItem> rows = new ArrayList<>();
        for (BizGiftConsume record : consumeMapper.selectList(wrapper)) {
            MerchantGiftLedgerItem item = new MerchantGiftLedgerItem();
            item.setId(record.getId());
            item.setKind("consume");
            item.setDate(date(record.getChangeDate(), record.getCreatedAt()));
            item.setAdType(record.getAdType());
            item.setUnit(unit(record.getAdType()));
            item.setChange(record.getBalanceChange() == null ? 0 : record.getBalanceChange());
            item.setRemaining(record.getRemainingDays());
            item.setGiftId(record.getGiftId());
            item.setOrderNo(record.getOrderNo());
            item.setTradeType(record.getTradeType());
            item.setRemark(record.getRemark());
            fillDisplayFields(item, ctx, record.getGroupName(), record.getStoreName(), record.getBrand());
            rows.add(item);
        }
        rows.removeIf(item -> !withinRange(item.getDate(), query));
        return rows;
    }

    /** 集團編碼/門店編碼来自当前查询门店的主数据（全行同值），名称与品牌用行内快照 */
    private static void fillDisplayFields(MerchantGiftLedgerItem item, DisplayContext ctx, String groupName, String storeName, String brand) {
        item.setGroupCode(ctx.group() == null ? null : ctx.group().getGroupCode());
        item.setGroupName(groupName);
        item.setStoreCode(ctx.store() == null ? null : ctx.store().getStoreCode());
        item.setStoreName(storeName);
        item.setBrand(brand);
    }

    private static boolean withinRange(String date, MerchantGiftLedgerQuery query) {
        if (date == null || date.isBlank()) return query.getStartDate() == null && query.getEndDate() == null;
        LocalDate value = LocalDate.parse(date);
        return (query.getStartDate() == null || !value.isBefore(query.getStartDate()))
                && (query.getEndDate() == null || !value.isAfter(query.getEndDate()));
    }

    private static String normalizeTradeType(String value) {
        if (!StringUtils.hasText(value)) return null;
        return switch (value.trim()) {
            case "incoming", "consume", "deduct", "expire", "refund" -> value.trim();
            default -> throw new BusinessException(422, "贈送流水類型無效");
        };
    }

    private static String unit(String adType) {
        return "traffic_ad".equals(adType) ? "exposure" : "day";
    }

    private static String date(LocalDate date, java.time.LocalDateTime createdAt) {
        if (date != null) return date.toString();
        return createdAt == null ? "" : createdAt.toLocalDate().toString();
    }
}
